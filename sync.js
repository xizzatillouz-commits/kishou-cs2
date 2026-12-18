const fs = require("node:fs"),
  path = require("node:path"),
  valve = require("./valve");
const {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} = require("node:crypto");
function createSync({ db, one, run, all, root, ingest, check, busy }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS feeds(uid TEXT PRIMARY KEY, steam TEXT, mode TEXT, token BLOB, cursor TEXT, checked INTEGER, message TEXT); CREATE TABLE IF NOT EXISTS games(uid TEXT,mid TEXT,steam TEXT,time INTEGER,score TEXT,k INTEGER,d INTEGER,a INTEGER,code TEXT,url TEXT,source TEXT,status TEXT,PRIMARY KEY(uid,mid))",
  );
  const jobs = new Set(),
    pulling = new Set();
  let querying = false;
  function secret() {
    const file = path.join(root, "sync.key");
    if (!fs.existsSync(file))
      fs.writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
    return fs.readFileSync(file);
  }
  function lock(text, uid) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", secret(), iv);
    c.setAAD(Buffer.from(uid));
    const b = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), b]);
  }
  function unlock(token, uid) {
    const b = Buffer.from(token),
      c = createDecipheriv("aes-256-gcm", secret(), b.subarray(0, 12));
    c.setAAD(Buffer.from(uid));
    c.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString();
  }
  const current = (uid) => one("SELECT * FROM feeds WHERE uid=?", uid);
  function status(uid) {
    const feed = one(
      "SELECT steam,mode,checked,message FROM feeds WHERE uid=?",
      uid,
    );
    const games = all(
      "SELECT g.mid,g.time,g.score,g.k,g.d,g.a,g.source,g.status,s.name FROM games g LEFT JOIN sources s ON g.source=s.id WHERE g.uid=? AND g.steam=? ORDER BY g.time DESC LIMIT 40",
      uid,
      feed?.steam || "",
    );
    return {
      feed: feed ?? null,
      games,
      working:
        pulling.has(uid) || [...jobs].some((k) => k.startsWith(uid + ":")),
      web: !!process.env.STEAM_KEY,
    };
  }
  function store(uid, steam, matches) {
    const added = [];
    for (const m of matches) {
      if (m.steam !== steam) continue;
      if (
        run(
          "INSERT OR IGNORE INTO games VALUES(?,?,?,?,?,?,?,?,?,?,NULL,'Kutmoqda')",
          uid,
          m.mid,
          steam,
          m.time,
          m.score,
          m.k,
          m.d,
          m.a,
          m.code,
          m.url,
        ).changes
      )
        added.push(m.mid);
    }
    return added;
  }
  async function fetchGame(uid, mid, prepared) {
    const game = one("SELECT * FROM games WHERE uid=? AND mid=?", uid, mid);
    check(game && current(uid)?.steam === game.steam, "Match topilmadi");
    if (game.source) return { id: game.source };
    const key = uid + ":" + mid;
    check(!jobs.has(key), "Demo hali yuklanmoqda");
    check(jobs.size < 2, "Boshqa demo yuklanmoqda. Biroz kuting.");
    const dir = fs.mkdtempSync(path.join(root, "replay-"));
    jobs.add(key);
    const set = (s) =>
      run("UPDATE games SET status=? WHERE uid=? AND mid=?", s, uid, mid);
    try {
      const dest = path.join(dir, "match.dem");
      if (prepared) await fs.promises.copyFile(prepared, dest);
      else {
        const disk = fs.statfsSync(root);
        check(disk.bavail * disk.bsize > 6e9, "Diskda joy yetarli emas");
        set("Yuklanmoqda 0%");
        const bz = await valve.download(game.url, dir, (p) =>
          set("Yuklanmoqda " + p + "%"),
        );
        set("Arxiv ochilmoqda");
        await valve.unpack(bz, dest);
      }
      set("Tahlil");
      check(current(uid)?.steam === game.steam, "Ulanish bekor qilindi");
      const result = await ingest(uid, dest, "match.dem", game.steam);
      run(
        "UPDATE games SET source=?,status='Tayyor' WHERE uid=? AND mid=?",
        result.id,
        uid,
        mid,
      );
      return result;
    } catch (e) {
      const msg = e.status
        ? e.message
        : /404|410/.test(e.message)
          ? "Demo muddati tugagan"
          : "Demo olinmadi. Qayta urining.";
      set(msg);
      check(false, msg);
    } finally {
      jobs.delete(key);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  async function query(code, steam) {
    check(!busy() && !querying, "CS2 band. Keyinroq urining.");
    querying = true;
    try {
      return await valve.recent(root, code, steam);
    } finally {
      querying = false;
    }
  }
  async function sync(user, setup, prepared) {
    const uid = user.id;
    check(!pulling.has(uid), "Tekshirish davom etmoqda");
    pulling.add(uid);
    try {
      let feed = current(uid),
        added = [],
        matches = [];
      if (setup?.mode === "web") {
        check(
          user.steam && process.env.STEAM_KEY,
          "Steam OpenID va server API kaliti kerak",
        );
        check(
          /^CSGO(-[a-zA-Z0-9]{5}){5}$/.test(setup.code) &&
            typeof setup.auth === "string" &&
            /^[A-Za-z0-9-]{8,64}$/.test(setup.auth),
          "Kodlarni tekshiring",
        );
        feed = {
          steam: user.steam,
          mode: "web",
          token: lock(setup.auth, uid),
          cursor: setup.code,
        };
      }
      if (setup?.mode === "desktop" || (feed?.mode === "desktop" && !setup)) {
        check(user.admin || user.steam, "Steam hisobiga kiring", 403);
        const data = await query();
        check(
          !feed || feed.steam === data.steam,
          "Steam hisobi o‘zgargan. Avval eski ulanishni uzing.",
        );
        check(
          !user.steam || user.steam === data.steam,
          "Steam hisoblari farq qiladi",
        );
        feed = {
          steam: data.steam,
          mode: "desktop",
          token: null,
          cursor: null,
        };
        matches = data.matches;
      } else {
        check(
          feed?.mode === "web" &&
            user.steam === feed.steam &&
            process.env.STEAM_KEY,
          "Avval Steam manbasini ulang",
        );
        if (setup)
          matches.push(...(await query(feed.cursor, feed.steam)).matches);
        for (let i = 0; i < 8; i++) {
          const params = new URLSearchParams({
            key: process.env.STEAM_KEY,
            steamid: feed.steam,
            steamidkey: unlock(feed.token, uid),
            knowncode: feed.cursor,
          });
          const reply = await fetch(
            "https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1/?" +
              params,
            { redirect: "error", signal: AbortSignal.timeout(15000) },
          );
          if (reply.status === 202) break;
          check(reply.ok, "Steam kodlarini va API kalitini tekshiring");
          const code = (await reply.json()).result?.nextcode;
          if (!code || code === "n/a" || code === feed.cursor) break;
          check(
            /^CSGO(-[a-zA-Z0-9]{5}){5}$/.test(code),
            "Steam noto‘g‘ri javob qaytardi",
          );
          const data = await query(code, feed.steam);
          matches.push(...data.matches);
          feed.cursor = code;
        }
      }
      run(
        "INSERT OR REPLACE INTO feeds VALUES(?,?,?,?,?,?,?)",
        uid,
        feed.steam,
        feed.mode,
        feed.token,
        feed.cursor,
        Date.now(),
        "Yangilandi",
      );
      added = store(uid, feed.steam, matches);
      const latest = one(
        "SELECT mid FROM games WHERE uid=? AND steam=? ORDER BY time DESC LIMIT 1",
        uid,
        feed.steam,
      );
      // Reuse an existing, already parsed replay only for the same verified Steam account.
      if (user.steam === feed.steam)
        for (const mid of added) {
          const source = one(
            "SELECT s.* FROM games g JOIN sources s ON s.id=g.source WHERE g.mid=? AND g.steam=? AND g.uid<>? LIMIT 1",
            mid,
            feed.steam,
            uid,
          );
          if (source && fs.existsSync(source.file)) {
            const id = require("node:crypto").randomUUID();
            run(
              "INSERT INTO sources VALUES(?,?,?,?,?,?,?)",
              id,
              uid,
              source.name,
              source.type,
              source.file,
              source.meta,
              source.time,
            );
            run(
              "UPDATE games SET source=?,status='Tayyor' WHERE uid=? AND mid=?",
              id,
              uid,
              mid,
            );
          }
        }
      if (prepared && latest && latest.mid === prepared.mid)
        await fetchGame(uid, latest.mid, prepared.file);
      else if (latest && added.includes(latest.mid))
        fetchGame(uid, latest.mid).catch(() => {});
      return { added: added.length, ...status(uid) };
    } catch (e) {
      const message =
        e.status ||
        e.message.startsWith("CS2 ochiq") ||
        e.message.startsWith("Steam desktop")
          ? e.message
          : "Steam javob bermadi. Steam ochiq va CS2 yopiq bo‘lsin.";
      run(
        "UPDATE feeds SET message=?,checked=? WHERE uid=?",
        message,
        Date.now(),
        uid,
      );
      check(false, message, e.status || 400);
    } finally {
      pulling.delete(uid);
    }
  }
  function install(app, limit) {
    app.get("/api/sync", (req, res) => res.json(status(req.user.id)));
    app.post(
      "/api/sync",
      limit({ limit: 12, windowMs: 60000 }),
      async (req, res) => {
        if (req.body.mode === "stop") {
          check(!pulling.has(req.user.id), "Tekshirish tugashini kuting");
          run("DELETE FROM feeds WHERE uid=?", req.user.id);
          return res.json(status(req.user.id));
        }
        if (req.body.mid)
          return res.json(await fetchGame(req.user.id, req.body.mid));
        res.json(await sync(req.user, req.body.mode ? req.body : null));
      },
    );
  }
  function start() {
    run(
      "UPDATE games SET status='Kutmoqda' WHERE source IS NULL AND (status LIKE 'Yuklanmoqda%' OR status='Tahlil' OR status='Arxiv ochilmoqda')",
    );
    const tick = async () => {
      for (const u of all(
        "SELECT users.* FROM users JOIN feeds ON uid=users.id WHERE checked<?",
        Date.now() - 600000,
      )) {
        if (!busy() && !pulling.has(u.id)) await sync(u).catch(() => {});
      }
    };
    setInterval(tick, 60000).unref();
  }
  return { status, install, sync, fetchGame, start, query, store };
}
module.exports = createSync;
