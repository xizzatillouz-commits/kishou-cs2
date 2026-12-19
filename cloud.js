const fs = require("node:fs");
const path = require("node:path");
const { gzipSync, gunzipSync } = require("node:zlib");

// Single Render instance. A conditional write prevents old deployments
// from replacing a newer workspace during a rolling restart.
async function start() {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, STORE } = process.env;
  if (!url || !key || !STORE) throw Error("Supabase configuration missing");
  delete process.env.SUPABASE_SECRET_KEY;
  const endpoint = url + "/rest/v1/kishou_state?id=eq.1";
  const headers = {
    apikey: key,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  async function request(query, opts) {
    const response = await fetch(endpoint + query, {
      headers,
      signal: AbortSignal.timeout(14000),
      ...opts,
    });
    if (!response.ok) throw Error("Supabase status " + response.status);
    const rows = await response.json();
    if (rows.length !== 1) throw Error("Supabase state conflict");
    return rows[0];
  }
  const initial = await request("&select=version,payload");
  let version = initial.version;
  fs.mkdirSync(STORE, { recursive: true });
  process.env.STORE = fs.mkdtempSync(path.join(STORE, "instance-"));
  const file = path.join(process.env.STORE, "studio.db");
  if (initial.payload) {
    if (fs.existsSync(file + "-wal")) throw Error("Cloud STORE must be fresh");
    fs.writeFileSync(file, gunzipSync(Buffer.from(initial.payload, "base64")), {
      mode: 0o600,
    });
  }
  const { app, db, refund } = require("./server");
  for (const job of db
    .prepare("SELECT * FROM jobs WHERE status NOT IN ('Tayyor','Xato')")
    .all())
    refund(job, "Server qayta ishga tushdi");
  db.exec("DELETE FROM jobs; DELETE FROM sources;");
  const changes = () => db.prepare("SELECT total_changes() AS n").get().n;
  let saved = -1,
    pending = Promise.resolve(),
    failed = false;
  function save() {
    pending = pending.then(async () => {
      const n = changes();
      if (n === saved) return;
      if (db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy)
        throw Error("SQLite busy");
      const payload = gzipSync(fs.readFileSync(file)).toString("base64");
      const row = await request("&select=version&version=eq." + version, {
        method: "PATCH",
        body: JSON.stringify({
          version: version + 1,
          payload,
          updated_at: new Date().toISOString(),
        }),
      });
      version = row.version;
      saved = n;
    });
    return pending;
  }
  await save();
  app.locals.persist = save;
  app.locals.storage = () => ({ storage: "supabase", revision: version });
  const server = app.listen(Number(process.env.PORT || 10000), "0.0.0.0");
  app.locals.stop = () => {
    if (failed) return;
    failed = true;
    server.close();
    setTimeout(() => process.exit(1), 500).unref();
  };
}
start().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
