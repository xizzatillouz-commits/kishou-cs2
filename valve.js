const path = require("node:path"),
  fs = require("node:fs"),
  { promisify } = require("node:util"),
  { execFile, spawn } = require("node:child_process");
const exec = promisify(execFile),
  { pipeline } = require("node:stream/promises");
const proto = require("csgo-protobuf"),
  { decodeMatchShareCode, encodeMatch } = require("csgo-sharecode");
const base = 76561197960265728n;
const game = path.resolve(
  process.env.CSDM_HOME || "data/csdm",
  "resources/static/boiler-writter/boiler-writter.exe",
);
function parse(buffer, expected) {
  const list = proto.fromBinary(
    proto.CMsgGCCStrike15_v2_MatchListSchema,
    buffer,
  );
  const steam = String(base + BigInt(list.accountid || 0));
  if (!expected && !list.accountid) throw Error("Steam ID olinmadi");
  const id = expected || steam;
  const matches = [];
  for (const m of list.matches) {
    const r = m.roundstatsall.at(-1),
      i = r?.reservation?.accountIds.indexOf(Number(BigInt(id) - base));
    if (!(i >= 0) || !r?.map || !m.watchablematchinfo || !r.reservationid)
      continue;
    const code = encodeMatch({
      matchId: m.matchid,
      reservationId: r.reservationid,
      tvPort: m.watchablematchinfo.tvPort,
    });
    matches.push({
      steam: id,
      code,
      mid: String(m.matchid),
      time: m.matchtime * 1000,
      url: r.map,
      score: r.teamScores.join(" : "),
      k: r.kills[i],
      d: r.deaths[i],
      a: r.assists[i],
    });
  }
  return { steam, matches };
}
async function recent(root, code, expected) {
  const { stdout } = await exec("tasklist.exe", ["/fo", "csv", "/nh"], {
    windowsHide: true,
  });
  if (/"cs2\.exe"/i.test(stdout))
    throw Error("CS2 ochiq. O‘yin tugagach qayta tekshiriladi.");
  if (!/"steam\.exe"/i.test(stdout)) throw Error("Steam desktop ochilmagan");
  const dir = fs.mkdtempSync(path.join(root, "boiler-")),
    out = path.join(dir, "matches.info");
  try {
    const args = [out];
    if (code) {
      const { matchId, reservationId, tvPort } = decodeMatchShareCode(code);
      args.push(String(matchId), String(reservationId), String(tvPort));
    }
    await exec(game, args, { windowsHide: true, timeout: 45000 });
    return parse(fs.readFileSync(out), expected);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function download(url, dir, progress = () => {}) {
  if (!/^https?:\/\/replay\d+\.valve\.net\/730\/\d+_\d+\.dem\.bz2$/.test(url))
    throw Error("Valve manzili noto‘g‘ri");
  const curl = (args) =>
    exec(
      "curl.exe",
      [
        "-q",
        "-fsS",
        "--connect-timeout",
        "12",
        "--max-time",
        "100",
        "--retry",
        "2",
        ...args,
        url,
      ],
      { windowsHide: true, timeout: 330000 },
    );
  const { stdout } = await curl(["-I"]);
  const size = Number(stdout.match(/^content-length:\s*(\d+)/im)?.[1]);
  if (!size || size > 1.5e9) throw Error("Demo hajmi noma’lum");
  const chunk = 4 * 1024 ** 2,
    n = Math.ceil(size / chunk);
  let next = 0,
    done = 0,
    error;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (!error && next < n) {
        const i = next++,
          a = i * chunk,
          b = Math.min(size, a + chunk) - 1,
          file = path.join(dir, "part" + i);
        try {
          await curl(["-r", a + "-" + b, "-o", file]);
          if (fs.statSync(file).size !== b - a + 1)
            throw Error("Demo qismi to‘liq emas");
          progress(Math.floor((++done / n) * 100));
        } catch (e) {
          error = e;
        }
      }
    }),
  );
  if (error) throw error;
  const bz = path.join(dir, "game.dem.bz2");
  for (let i = 0; i < n; i++)
    fs.appendFileSync(bz, fs.readFileSync(path.join(dir, "part" + i)));
  return bz;
}
async function unpack(bz, file) {
  const cmd = spawn(
    path.resolve("node_modules/7zip-bin/win/x64/7za.exe"),
    ["x", "-so", "-tbzip2", bz],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
  );
  let size = 0;
  const exit = new Promise((ok, fail) => {
    cmd.once("error", fail);
    cmd.once("close", (c) => (c ? fail(Error("BZip2 xatosi")) : ok()));
  });
  cmd.stdout.on("data", (b) => {
    size += b.length;
    if (size > 2 * 1024 ** 3) cmd.kill();
  });
  await Promise.all([
    exit,
    pipeline(cmd.stdout, fs.createWriteStream(file, { flags: "wx" })),
  ]);
}
module.exports = { parse, download, unpack, recent };
