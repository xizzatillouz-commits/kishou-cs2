const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { randomUUID } = require("node:crypto");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kishou-test-"));
const origin = "http://127.0.0.1:44319";
Object.assign(process.env, {
  STORE: dir,
  PORT: "44319",
  ORIGIN: origin,
  PAYME_ID: "sandbox",
  PAYME_KEY: "dummy",
  PAYME_LIVE: "no",
});
const { app, db } = require("./server"),
  media = require("./media"),
  pricing = require("./public/pricing");
const server = app.listen(44319, "127.0.0.1");
let owner = "",
  member = "kishou=" + randomUUID();
db.exec("INSERT INTO users(id,name) VALUES('u','User')");
db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
  member.split("=")[1],
  "u",
  Date.now() + 600000,
);
test.after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
});
async function call(p, body, cookie = owner, status = 200) {
  const r = await fetch(origin + p, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin,
      cookie,
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  const json = await r.json();
  assert.equal(r.status, status, JSON.stringify(json).slice(0, 150));
  if (p === "/login" && status === 200)
    owner = r.headers.get("set-cookie").split(";")[0];
  return json;
}
const balance = () =>
  db.prepare("select balance from users where id='u'").get().balance;
test("Authentication, admin roles and duplicate grants", async () => {
  await call("/api/admin", undefined, "", 401);
  await call("/api/admin", undefined, member, 403);
  await call("/login", { key: "invalid" }, "", 403);
  await call("/login", {
    key: fs.readFileSync(path.join(dir, "admin.txt"), "utf8"),
  });
  const grant = { uid: "u", coins: 120, note: "Sinov", request: randomUUID() };
  await call("/api/grant", grant, member, 403);
  await call("/api/grant", grant);
  await call("/api/grant", grant);
  await call("/api/grant", { ...grant, coins: -1 }, owner, 400);
  assert.equal(balance(), 120);
});
test("Payme duplicate perform, invalid amount, cancellation and statement", async () => {
  const { url } = await call("/api/checkout", { coins: 50 }, member);
  assert.ok(url.startsWith("https://test.paycom.uz/"));
  const order = db.prepare("SELECT * FROM orders").get();
  const params = {
    id: "123456789012345678901234",
    amount: 1500000,
    time: Date.now(),
    account: { order_id: order.id },
  };
  async function pay(method, p = params, auth = "Paycom:dummy") {
    const r = await fetch(origin + "/payme", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Basic " + Buffer.from(auth).toString("base64"),
      },
      body: JSON.stringify({ id: 1, method, params: p }),
    });
    return r.json();
  }
  assert.equal(
    (await pay("CreateTransaction", params, "wrong")).error.code,
    -32504,
  );
  assert.equal(
    (await pay("CreateTransaction", { ...params, amount: 5 })).error.code,
    -31001,
  );
  assert.ok((await pay("CheckPerformTransaction")).result.allow);
  for (const op of [
    "CreateTransaction",
    "PerformTransaction",
    "CancelTransaction",
  ]) {
    const p = { ...params, reason: 3 };
    const a = await pay(op, p),
      b = await pay(op, p);
    assert.deepEqual(a.result, b.result);
    assert.equal(balance(), op === "PerformTransaction" ? 170 : 120);
  }
  assert.equal((await pay("CheckTransaction")).result.state, -2);
  assert.equal(
    (await pay("GetStatement", { from: 0, to: Date.now() })).result.transactions
      .length,
    1,
  );
});
test("Every feature can be priced or free, stale prices rejected", async () => {
  const rules = structuredClone(pricing.defaults);
  for (const rule of Object.values(rules)) {
    rule.price = 3;
    rule.free = false;
  }
  const options = {
    format: "1:1",
    fps: 120,
    speed: 0.5,
    grade: "cinema",
    audio: true,
    fit: "crop",
    hud: "kill",
    cross: "green",
    fov: 54,
    xray: true,
    weapons: "red",
    knife: "m9",
    gloves: "vice",
  };
  assert.equal(pricing.quote(rules, "demo", options).total, 42);
  await call("/api/prices", { version: 0, rules }, member, 403);
  await call("/api/prices", { version: 0, rules });
  await call("/api/prices", { version: 0, rules }, owner, 409);
  for (const rule of Object.values(rules)) rule.free = true;
  assert.equal(pricing.quote(rules, "demo", options).total, 0);
  await call("/api/prices", { version: 1, rules });
});
test("120 FPS free render, protected video, failed render refund", async () => {
  const source = randomUUID(),
    file = path.join(dir, "in.mp4");
  require("node:child_process").execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=320x240:r=120:d=1",
      file,
    ],
    { windowsHide: true },
  );
  const fd = new FormData();
  fd.append("file", new Blob([fs.readFileSync(file)]), "test.mp4");
  const s = await call("/api/upload", fd, member);
  const b = {
    source: s.id,
    request: randomUUID(),
    start: 0,
    end: 1,
    format: "1:1",
    fps: 120,
    speed: 1,
    fit: "crop",
    grade: "original",
    version: 2,
    total: 0,
  };
  await call("/api/render", { ...b, version: 1 }, member, 409);
  await call("/api/render", { ...b, fps: 121 }, member, 400);
  await call("/api/render", { ...b, total: -50 }, member, 409);
  await call("/api/render", b, member);
  await call("/api/render", b, member);
  async function wait(id) {
    for (let i = 0; i < 240; i++) {
      const j = db.prepare("SELECT * FROM jobs WHERE id=?").get(id);
      if (["Tayyor", "Xato"].includes(j.status)) return j;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error("timeout");
  }
  const j = await wait(b.request);
  assert.equal(j.status, "Tayyor");
  assert.equal(JSON.parse(j.info).avg_frame_rate, "120/1");
  assert.equal(balance(), 120);
  await call("/api/media/" + b.request, undefined, owner, 404);
  for (const [format, width, height] of [
    ["1:1", 1080, 1080],
    ["16:10", 1728, 1080],
    ["custom", 1440, 900],
  ]) {
    const request = randomUUID();
    const job = {
      ...b,
      format,
      width,
      height,
      request,
      fit: "stretch",
      display: "wide",
    };
    await call("/api/render", job, member);
    const info = JSON.parse((await wait(request)).info);
    assert.equal(info.width, width);
    assert.equal(info.height, height);
    assert.equal(info.display_aspect_ratio, "8:5");
  }
  await call(
    "/api/render",
    { ...b, format: "custom", width: 301, height: 1080 },
    member,
    400,
  );
  await call("/api/prices", { version: 2, rules: pricing.defaults });
  fs.unlinkSync(
    db.prepare("select file from sources where id=?").get(s.id).file,
  );
  b.request = randomUUID();
  b.version = 3;
  b.total = 1;
  await call("/api/render", b, member);
  assert.equal((await wait(b.request)).status, "Xato");
  assert.equal(balance(), 120);
});
test("Steam Desktop ownership, duplicate prevention and account mismatch", async () => {
  const v = require("./valve"),
    old = v.recent;
  const steam = "76561197960265729",
    m = {
      steam,
      mid: "200",
      time: 100,
      score: "10 : 13",
      k: 21,
      d: 16,
      a: 6,
      code: "code",
      url: "https://invalid.example/test",
    };
  try {
    v.recent = async () => ({ steam, matches: [m] });
    await call("/api/sync", { mode: "desktop" }, member, 403);
    const { sync } = require("./server");
    sync.store("owner", steam, [m]);
    await call("/api/sync", { mode: "desktop" });
    const fresh = await call("/api/sync", {});
    assert.equal(fresh.games.length, 1);
    assert.equal(fresh.added, 0);
    assert.equal((await call("/api/sync", undefined, member)).games.length, 0);
    v.recent = async () => ({ steam: "76561197960265730", matches: [] });
    await call("/api/sync", {}, owner, 400);
    await call("/api/sync", { mode: "stop" });
    assert.equal((await call("/api/sync")).feed, null);
  } finally {
    v.recent = old;
  }
});
test("CS2 dimensions and automatic display ratio", () => {
  for (const [w, h, ratio] of [
    [1280, 800, "16:10"],
    [1680, 1050, "16:10"],
    [1728, 1080, "16:10"],
    [1920, 1080, "16:9"],
    [1280, 720, "16:9"],
    [1280, 960, "4:3"],
    [1440, 1080, "4:3"],
    [1080, 1080, "1:1"],
  ]) {
    const size = media.captureDimensions({
      format: "custom",
      width: w,
      height: h,
    });
    assert.deepEqual(size, [w, h]);
    assert.equal(pricing.aspect(...size), ratio);
    assert.equal(
      pricing.displayFor("auto", "stretch", w, h),
      w === h ? "wide" : "native",
    );
    assert.equal(pricing.displayFor("native", "stretch", w, h), "native");
  }
  for (const format of ["16:10", "16:9", "4:3", "1:1"])
    assert.equal(
      pricing.aspect(...media.captureDimensions({ format })),
      format,
    );
  assert.throws(() =>
    media.captureDimensions({ format: "custom", width: 700, height: 500 }),
  );
});
