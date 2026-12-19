const express = require("express"),
  fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID: uuid, randomBytes } = require("node:crypto");
const media = require("./media"),
  { wallet, packs, equal } = require("./wallet");
const validId = (s) =>
  typeof s === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    s,
  );
const cloud = !!process.env.RENDER_EXTERNAL_URL;
const port = Number(process.env.PORT || 4317),
  origin =
    process.env.ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    "http://127.0.0.1:" + port;
const root = path.resolve(
  process.env.STORE ||
    path.join(process.env.LOCALAPPDATA || "data", "OrbitFrag"),
);
fs.mkdirSync(root, { recursive: true });
const db = new (require("node:sqlite").DatabaseSync)(
  path.join(root, "studio.db"),
);
const one = (s, ...a) => db.prepare(s).get(...a),
  all = (s, ...a) => db.prepare(s).all(...a),
  run = (s, ...a) => db.prepare(s).run(...a);
function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,steam TEXT UNIQUE,admin INTEGER DEFAULT 0,balance INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,uid TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS auth(id TEXT PRIMARY KEY,uid TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,uid TEXT,name TEXT,type TEXT,file TEXT,meta TEXT,time INTEGER); CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,uid TEXT,source TEXT,name TEXT,opt TEXT,status TEXT,time INTEGER,cost INTEGER,info TEXT); INSERT OR IGNORE INTO users(id,name,admin) VALUES('owner','Administrator',1)",
);
const pricing = require("./public/pricing");
db.exec(
  "CREATE TABLE IF NOT EXISTS prices(id INTEGER PRIMARY KEY, rules TEXT, actor TEXT, time INTEGER)",
);
function tariff() {
  const row = one("SELECT * FROM prices ORDER BY id DESC LIMIT 1");
  return {
    version: row?.id || 0,
    rules: { ...pricing.defaults, ...JSON.parse(row?.rules || "{}") },
  };
}
const money = wallet({ db, one, all, run, tx });
const key = path.join(root, "admin.txt");
if (!fs.existsSync(key))
  fs.writeFileSync(key, randomBytes(24).toString("base64url"), { mode: 0o600 });
const app = express();
if (cloud) app.set("trust proxy", 1);
app.get("/health", (req, res) =>
  res.json({ service: "Kishou CS2", version: 1, ...app.locals.storage?.() }),
);
app.use(
  require("helmet")({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": null,
        "img-src": ["'self'", "data:"],
      },
    },
  }),
  express.json({ limit: "32kb" }),
);
app.use((req, res, next) => {
  if (
    !app.locals.persist ||
    (req.method !== "POST" && !["/steam", "/verify"].includes(req.path))
  )
    return next();
  const end = res.end;
  res.end = function (...args) {
    app.locals
      .persist()
      .then(() => end.apply(res, args))
      .catch(() => {
        app.locals.stop();
        if (res.headersSent) return res.destroy();
        res.statusCode = 503;
        for (const h of ["location", "content-length", "set-cookie", "etag"])
          res.removeHeader(h);
        res.setHeader("Content-Type", "application/json");
        end.call(
          res,
          JSON.stringify({
            error: "Ma’lumot saqlanmadi. Qayta urinib ko‘ring.",
          }),
        );
      });
    return res;
  };
  next();
});
app.post("/payme", money.callback);
function check(ok, msg = "Noto‘g‘ri so‘rov", status = 400) {
  if (!ok) throw Object.assign(Error(msg), { status });
}
app.use((req, res, next) => {
  check(req.headers.host === new URL(origin).host, "Manzil noto‘g‘ri", 403);
  if (req.method === "POST")
    check(req.headers.origin === origin, "Manba tasdiqlanmadi", 403);
  req.sid = req.headers.cookie?.match(/(?:^|; )kishou=([a-f0-9-]+)/)?.[1] || "";
  req.user = one(
    "SELECT users.* FROM users JOIN sessions ON users.id=sessions.uid WHERE sessions.id=? AND expires>?",
    req.sid,
    Date.now(),
  );
  res.set("Cache-Control", "no-store");
  next();
});
function login(res, id) {
  const sid = uuid();
  run("DELETE FROM sessions WHERE expires<?", Date.now());
  run("INSERT INTO sessions VALUES(?,?,?)", sid, id, Date.now() + 604800000);
  res.cookie("kishou", sid, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    maxAge: 604800000,
  });
}
const limit = require("express-rate-limit").rateLimit;
app.post("/login", limit({ windowMs: 60000, limit: 10 }), (req, res) => {
  check(
    typeof req.body.key === "string" &&
      equal(
        req.body.key,
        process.env.ADMIN_PASSWORD || fs.readFileSync(key, "utf8").trim(),
      ),
    "Admin kaliti xato",
    403,
  );
  login(res, "owner");
  res.json({});
});
app.post("/logout", (req, res) => {
  run("DELETE FROM sessions WHERE id=?", req.sid);
  res.clearCookie("kishou");
  res.json({});
});
const endpoint = "https://steamcommunity.com/openid/login";
app.get("/steam", limit({ windowMs: 60000, limit: 20 }), (req, res) => {
  const id = uuid();
  run("DELETE FROM auth WHERE expires<?", Date.now());
  run(
    "INSERT INTO auth VALUES(?,?,?)",
    id,
    req.user?.id || null,
    Date.now() + 600000,
  );
  res.cookie("verify", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
  });
  const choice = "http://specs.openid.net/auth/2.0/identifier_select";
  res.redirect(
    endpoint +
      "?" +
      new URLSearchParams({
        "openid.ns": "http://specs.openid.net/auth/2.0",
        "openid.mode": "checkid_setup",
        "openid.return_to": origin + "/verify?state=" + id,
        "openid.realm": origin + "/",
        "openid.identity": choice,
        "openid.claimed_id": choice,
      }),
  );
});
app.get("/verify", limit({ windowMs: 60000, limit: 30 }), async (req, res) => {
  const q = req.query,
    state = q.state;
  const a = one(
    "DELETE FROM auth WHERE id=? AND expires>? RETURNING *",
    state || "",
    Date.now(),
  );
  check(
    a &&
      req.headers.cookie?.split("; ").includes("verify=" + state) &&
      a.uid === (req.user?.id || null),
    "Kirish vaqti tugadi",
  );
  const claim = q["openid.claimed_id"],
    steam = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(
      claim,
    )?.[1];
  check(
    steam &&
      claim === q["openid.identity"] &&
      q["openid.op_endpoint"] === endpoint &&
      q["openid.mode"] === "id_res" &&
      q["openid.return_to"] === origin + "/verify?state=" + state &&
      [
        "op_endpoint",
        "claimed_id",
        "identity",
        "return_to",
        "response_nonce",
      ].every((f) => q["openid.signed"]?.split(",").includes(f)),
    "Steam javobi noto‘g‘ri",
  );
  const body = new URLSearchParams(
    Object.entries(q).filter(([k]) => k.startsWith("openid.")),
  );
  body.set("openid.mode", "check_authentication");
  const r = await fetch(endpoint, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(15000),
  });
  check(
    r.ok && /^is_valid:true\r?$/m.test(await r.text()),
    "Steam tasdiqlamadi",
  );
  const user = one("SELECT * FROM users WHERE steam=?", steam);
  if (a.uid) {
    const feed = sync.status(a.uid).feed;
    check(
      !feed || feed.steam === steam,
      "Bu Steam hisobi lokal manbadan farq qiladi",
    );
    check(!req.user.steam && !user, "Hisob avval ulangan");
    run("UPDATE users SET steam=? WHERE id=?", steam, a.uid);
  } else {
    check(!user?.admin, "Admin kaliti bilan kiring");
    if (!user)
      tx(() => {
        run(
          "INSERT INTO users(id,name,steam) VALUES(?,?,?)",
          steam,
          "Steam " + steam.slice(-6),
          steam,
        );
        money.change(steam, 10, "Boshlang‘ich bonus", "Kishou CS2");
      });
    login(res, user?.id || steam);
  }
  const linked = one("SELECT * FROM users WHERE steam=?", steam);
  const desktop = one(
    "SELECT steam FROM feeds WHERE uid='owner' AND mode='desktop'",
  );
  if (
    linked &&
    !linked.admin &&
    desktop?.steam === steam &&
    !sync.status(linked.id).feed
  )
    if (!cloud) await sync.sync(linked, { mode: "desktop" }).catch(() => {});
  res.redirect("/#matches");
});

app.get("/api/me", (req, res) =>
  res.json({
    cloud,
    user: req.user || null,
    steamSync: req.user ? sync.status(req.user.id) : null,
    packs,
    pay: money.enabled,
    live: process.env.PAYME_LIVE === "yes",
    tariff: tariff(),
    skin: media.hasSkin(),
    pov: media.exists(),
    formats: media.formats,
  }),
);
app.use("/api", (req, res, next) => {
  check(req.user, "Avval hisobga kiring", 401);
  next();
});
const admin = (req, res, next) => {
  check(req.user.admin, "Ruxsat yo‘q", 403);
  next();
};
app.get("/api/admin", admin, (req, res) =>
  res.json({
    users: all("SELECT * FROM users"),
    jobs: all("SELECT * FROM jobs ORDER BY time DESC LIMIT 100"),
    ledger: all("SELECT * FROM ledger ORDER BY time DESC LIMIT 200"),
    orders: all("SELECT * FROM orders ORDER BY rowid DESC LIMIT 100"),
  }),
);
app.post("/api/prices", admin, (req, res) => {
  const { version, rules } = req.body;
  check(
    version === tariff().version,
    "Narxlar o‘zgargan. Sahifani yangilang.",
    409,
  );
  const clean = {};
  for (const k of Object.keys(pricing.labels)) {
    const r = rules?.[k];
    check(
      Number.isSafeInteger(r?.price) &&
        r.price >= 0 &&
        r.price <= 1000000000 &&
        typeof r.free === "boolean",
      "Narx noto‘g‘ri",
    );
    clean[k] = { price: r.price, free: r.free || r.price === 0 };
  }
  run(
    "INSERT INTO prices(rules,actor,time) VALUES(?,?,?)",
    JSON.stringify(clean),
    req.user.id,
    Date.now(),
  );
  res.json(tariff());
});
app.post("/api/grant", admin, (req, res) => {
  const { uid, coins, note, request } = req.body;
  check(
    Number.isSafeInteger(coins) &&
      coins > 0 &&
      typeof note === "string" &&
      note.trim().length >= 2 &&
      note.length <= 100 &&
      validId(request),
  );
  tx(() => {
    if (!one("SELECT id FROM ledger WHERE id=?", request))
      money.change(uid, coins, note, req.user.id, request);
  });
  res.json({});
});
app.post("/api/checkout", (req, res) =>
  res.json(money.checkout(req.user.id, req.body.coins)),
);
app.get("/api/list", (req, res) =>
  res.json({
    sources: all(
      "SELECT id,name,type,time FROM sources WHERE uid=? ORDER BY time DESC",
      req.user.id,
    ),
    jobs: all("SELECT * FROM jobs WHERE uid=? ORDER BY time DESC", req.user.id),
    ledger: all(
      "SELECT * FROM ledger WHERE uid=? ORDER BY time DESC LIMIT 100",
      req.user.id,
    ),
  }),
);
app.get("/api/source/:id", (req, res) => {
  const s = one(
    "SELECT id,name,type,meta FROM sources WHERE uid=? AND id=?",
    req.user.id,
    req.params.id,
  );
  check(s);
  res.json({ ...s, meta: JSON.parse(s.meta) });
});
const upload = require("multer")({
  dest: root,
  limits: {
    fileSize: cloud ? 200 * 1024 ** 2 : 2 * 1024 ** 3,
    files: 1,
    fields: 0,
  },
}).single("file");
async function ingest(uid, file, name, expected) {
  const id = uuid(),
    ext = path.extname(name).toLowerCase(),
    type = ext === ".dem" ? "demo" : "video";
  check(
    [".dem", ".mp4", ".mkv", ".mov", ".webm"].includes(ext),
    "Fayl formati mos emas",
  );
  const target = path.join(root, id + ext);
  if (type === "demo") {
    const fd = fs.openSync(file, "r"),
      buf = Buffer.alloc(8);
    try {
      fs.readSync(fd, buf);
      check(buf.toString() === "PBDEMS2\0", "CS2 demo emas");
    } finally {
      fs.closeSync(fd);
    }
  }
  const meta =
    type === "demo" ? await media.analyze(file) : await media.probe(file);
  if (expected)
    check(
      meta.players?.some((p) => p.id === expected),
      "Steam ID demoga mos kelmadi",
    );
  fs.renameSync(file, target);
  run(
    "INSERT INTO sources VALUES(?,?,?,?,?,?,?)",
    id,
    uid,
    type === "demo" ? meta.map : name,
    type,
    target,
    JSON.stringify(meta),
    Date.now(),
  );
  return { id };
}
app.post(
  "/api/upload",
  limit({ limit: 10, windowMs: 60000 }),
  upload,
  async (req, res) => {
    check(req.file);
    try {
      res.json(await ingest(req.user.id, req.file.path, req.file.originalname));
    } finally {
      fs.rmSync(req.file.path, { force: true });
    }
  },
);
app.post(
  "/api/import",
  limit({ limit: 5, windowMs: 60000 }),
  async (req, res) => {
    const uid = req.user.id;
    const dir = fs.mkdtempSync(path.join(root, "import-"));
    try {
      check(!cloud, "Match importi Windows versiyasida ishlaydi", 409);
      if (req.body.latest) {
        check(req.user.admin);
        return res.json(await sync.sync(req.user, { mode: "desktop" }));
      } else if (req.body.local) {
        check(req.user.admin);
        const folder =
          process.env.REPLAYS ||
          "D:/SteamLibrary/steamapps/common/Counter-Strike Global Offensive/game/csgo/replays";
        const last = fs
          .readdirSync(folder)
          .filter((f) => f.endsWith(".dem"))
          .map((f) => path.join(folder, f))
          .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
        check(last, "Demo topilmadi");
        await fs.promises.copyFile(last, path.join(dir, "local.dem"));
      } else {
        const code = String(req.body.code || "")
          .trim()
          .match(/CSGO(-[A-Za-z0-9]{5}){5}/)?.[0];
        check(code, "Match kodi noto‘g‘ri");
        const valve = require("./valve");
        const raw = await sync.query(
          code,
          req.user.steam || sync.status(uid).feed?.steam,
        );
        const m = raw.matches.find((x) => x.code === code);
        check(m, "Match topilmadi yoki hisobingiz ushbu o‘yinda qatnashmagan");
        const bz = await valve.download(m.url, dir);
        await valve.unpack(bz, path.join(dir, "download.dem"));
      }
      const name = fs.readdirSync(dir).find((f) => f.endsWith(".dem"));
      check(name, "Demo yuklanmadi");
      res.json(await ingest(uid, path.join(dir, name), name));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
app.get("/api/media/:id", (req, res) => {
  const uid = req.user.id,
    id = req.params.id;
  const src = one(
    "SELECT file FROM sources WHERE id=? AND uid=? AND type='video'",
    id,
    uid,
  );
  const job = one(
    "SELECT id FROM jobs WHERE id=? AND uid=? AND status='Tayyor'",
    id,
    uid,
  );
  check(src || job, "Video yo‘q", 404);
  const file = src?.file || path.join(root, id + ".mp4");
  if (req.query.download && job)
    return res.download(file, "Kishou CS2-" + id.slice(0, 8) + ".mp4");
  res.sendFile(file);
});
let busy = false;
const sync = require("./sync")({
  db,
  one,
  run,
  all,
  root,
  ingest,
  check,
  busy: () => busy,
});
if (cloud)
  app.post(["/api/import", "/api/sync"], (req, res, next) =>
    next(
      Object.assign(Error("Bu funksiya Windows versiyasida ishlaydi"), {
        status: 409,
      }),
    ),
  );
sync.install(app, limit);
function refund(job, err) {
  tx(() => {
    run("UPDATE jobs SET status='Xato',info=? WHERE id=?", err, job.id);
    if (job.cost)
      money.change(
        job.uid,
        job.cost,
        "Render qaytarildi",
        "Kishou CS2",
        "refund-" + job.id,
      );
  });
}
if (require.main === module)
  for (const j of all(
    "SELECT * FROM jobs WHERE status NOT IN ('Tayyor','Xato','Navbatda')",
  ))
    refund(j, "Server qayta ishga tushdi");
async function nextJob() {
  if (busy) return;
  const job = one(
    "SELECT * FROM jobs WHERE status='Navbatda' ORDER BY time LIMIT 1",
  );
  if (!job) return;
  busy = true;
  const update = (status) =>
    run("UPDATE jobs SET status=? WHERE id=?", status, job.id);
  const dir = path.join(root, job.id);
  try {
    const src = one("SELECT * FROM sources WHERE id=?", job.source),
      o = JSON.parse(job.opt);
    fs.mkdirSync(dir);
    let file = src.file;
    if (src.type === "demo") file = await media.record(file, dir, o, update);
    update("Eksport");
    const info = await media.encode(file, path.join(root, job.id + ".mp4"), o);
    if (src.type === "demo") info.capture = media.captureDimensions(o);
    run(
      "UPDATE jobs SET status='Tayyor',info=? WHERE id=?",
      JSON.stringify(info),
      job.id,
    );
    fs.rmSync(dir, { force: true, recursive: true });
  } catch (e) {
    console.error(e.stdout || e.message);
    if (one("SELECT status FROM jobs WHERE id=?", job.id).status !== "Tayyor")
      refund(
        job,
        e.message.startsWith("Command failed")
          ? "Video yozilmadi. Steam, CS2 va demo versiyasini tekshiring."
          : e.message.slice(0, 100),
      );
  } finally {
    busy = false;
    if (app.locals.persist) await app.locals.persist().catch(app.locals.stop);
    setImmediate(nextJob);
  }
}
app.post("/api/render", (req, res) => {
  const uid = req.user.id,
    b = req.body,
    s = one("SELECT * FROM sources WHERE id=? AND uid=?", b.source, uid);
  check(
    s &&
      (Object.hasOwn(media.formats, b.format) || b.format === "custom") &&
      [30, 60, 120].includes(b.fps) &&
      [0.5, 1, 1.5, 2].includes(b.speed) &&
      ["mono", "cinema", "original", "cold"].includes(b.grade),
  );
  const demo = s.type === "demo",
    meta = JSON.parse(s.meta);
  const o = {
    format: b.format,
    display: b.display === "wide" ? "wide" : "native",
    fps: b.fps,
    speed: b.speed,
    grade: b.grade,
    fit: ["contain", "crop"].includes(b.fit) ? b.fit : "stretch",
    audio: !!b.audio,
  };
  if (o.format === "custom") {
    o.width = b.width;
    o.height = b.height;
    try {
      media.dimensions(o);
    } catch {
      check(
        false,
        "En va bo‘y 144–4096 oralig‘ida juft son bo‘lsin. Jami 8 294 400 pikseldan oshmasin.",
      );
    }
  }
  const [width, height] = media.dimensions(o);
  o.display = pricing.displayFor(b.display, o.fit, width, height);
  o.aspect = pricing.aspect(width, height);
  check(
    Number.isFinite(b.start) &&
      Number.isFinite(b.end) &&
      b.start >= 0 &&
      b.end > b.start,
  );
  o.length = (b.end - b.start) / (demo ? 64 : 1);
  check(
    o.length >= 0.5 && o.length <= (demo ? 120 : 600),
    "Davomiylik chegarasidan tashqarida",
  );
  let name = s.name;
  if (demo) {
    check(
      width >= 800 && height >= 600,
      "CS2 uchun eng kichik o‘lcham 800 × 600",
    );
    check(media.exists(), "CS Demo Manager o‘rnatilmagan");
    check(
      Number.isInteger(b.start) &&
        Number.isInteger(b.end) &&
        b.end <= meta.rounds.at(-1).end + 128 &&
        meta.players.some((p) => p.id === b.player) &&
        [54, 60, 68].includes(b.fov) &&
        ["full", "kill", "none"].includes(b.hud) &&
        ["original", "green", "off"].includes(b.cross),
    );
    check(
      fs.statfsSync(root).bavail * fs.statfsSync(root).bsize >
        o.length * o.fps * width * height * 4 + 2e9,
      "Diskda joy kam. Klipni qisqartiring.",
    );
    Object.assign(o, {
      start: b.start,
      end: b.end,
      player: b.player,
      fov: b.fov,
      hud: b.hud,
      cross: b.cross,
      xray: !!b.xray,
    });
    for (const [key, opts] of Object.entries(pricing.skins)) {
      o[key] = b[key] || "off";
      check(
        Object.hasOwn(opts, o[key]) && (o[key] === "off" || media.hasSkin()),
        "Skin moduli tayyor emas",
      );
    }
    name += " • " + meta.players.find((p) => p.id === o.player).name;
  } else {
    check(b.end <= meta.duration + 0.01);
    o.offset = b.start;
  }
  const id = b.request,
    t = tariff(),
    cost = pricing.quote(t.rules, s.type, o).total;
  check(
    t.version === b.version && cost === b.total,
    "Narx yangilandi. Sahifani qayta oching.",
    409,
  );
  check(validId(b.request), "So‘rov raqami kerak");
  const prev = one("SELECT id FROM jobs WHERE id=? AND uid=?", b.request, uid);
  if (prev) return res.json(prev);
  tx(() => {
    check(
      one(
        "SELECT count(*) n FROM jobs WHERE uid=? AND status NOT IN ('Xato','Tayyor')",
        uid,
      ).n < 3,
      "Avval navbatni kuting",
    );
    if (cost) money.change(uid, -cost, "Video • " + name, "Kishou CS2", id);
    run(
      "INSERT INTO jobs VALUES(?,?,?,?,?,'Navbatda',?,?,NULL)",
      id,
      uid,
      s.id,
      name,
      JSON.stringify(o),
      Date.now(),
      cost,
    );
  });
  res.json({ id });
  setImmediate(nextJob);
});
app.get("/icons.js", (req, res) =>
  res.sendFile(
    require
      .resolve("lucide")
      .replace(/cjs[\\/]lucide\.js$/, "umd/lucide.min.js"),
  ),
);
app.get("/font.woff2", (req, res) =>
  res.sendFile(
    path.resolve(
      "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
    ),
  ),
);
app.get("/title.woff2", (req, res) =>
  res.sendFile(
    path.resolve(
      "node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2",
    ),
  ),
);
app.use(express.static("public"));
app.use((e, req, res, next) => {
  if (!e.status) console.error(e.message);
  res.status(e.status || 400).json({
    error:
      e.status || e.message.startsWith("Balans")
        ? e.message
        : "Amal bajarilmadi. Fayl yoki xizmatni tekshiring.",
  });
});
if (require.main === module)
  app.listen(port, cloud ? "0.0.0.0" : "127.0.0.1", () => {
    console.log(origin);
    sync.start();
    nextJob();
  });
module.exports = { app, db, root, sync, refund };
