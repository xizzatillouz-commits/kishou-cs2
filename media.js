const fs = require("node:fs"),
  path = require("node:path"),
  { execFile, execFileSync } = require("node:child_process");
const run = require("node:util").promisify(execFile);
const home = path.resolve(process.env.CSDM_HOME || "data/csdm");
const exe = path.join(home, "cs-demo-manager.exe");
const exists = () => fs.existsSync(exe);
async function csdm(...args) {
  if (!exists()) throw Error("CS Demo Manager topilmadi");
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  for (const k of Object.keys(env))
    if (/PAYME|STEAM_KEY|ADMIN_PASSWORD/.test(k)) delete env[k];
  return run(
    exe,
    [path.join(home, "resources/app.asar/cli.js"), ...args.map(String)],
    { env, windowsHide: true, timeout: 1800000, maxBuffer: 8e6 },
  );
}
async function analyze(file) {
  return JSON.parse(
    (
      await run(process.execPath, [path.resolve("analyze.js"), file], {
        windowsHide: true,
        timeout: 110000,
        maxBuffer: 5e6,
      })
    ).stdout,
  );
}
function dimensions(opt) {
  if (opt.format !== "custom") return formats[opt.format];
  if (
    ![opt.width, opt.height].every(
      (n) => Number.isInteger(n) && n >= 144 && n <= 4096 && n % 2 === 0,
    ) ||
    opt.width * opt.height > 8294400
  )
    throw Error("O‘lcham noto‘g‘ri");
  return [opt.width, opt.height];
}
const formats = {
  "16:10": [1728, 1080],
  "16:9": [1920, 1080],
  "1:1": [1080, 1080],
  "9:16": [1080, 1920],
  "4:3": [1440, 1080],
  "4:5": [1080, 1350],
  "21:9": [2520, 1080],
};
async function probe(file) {
  const { stdout } = await run(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,matroska,webm",
      "-show_entries",
      "format=duration:stream=codec_type,width,height,avg_frame_rate,display_aspect_ratio,sample_aspect_ratio",
      "-of",
      "json",
      file,
    ],
    { timeout: 20000, windowsHide: true },
  );
  const info = JSON.parse(stdout),
    v = info.streams.find((x) => x.codec_type === "video");
  if (!v?.width || !(+info.format.duration > 0)) throw Error("Yaroqsiz video");
  return {
    ...v,
    duration: +info.format.duration,
    audio: info.streams.some((x) => x.codec_type === "audio"),
  };
}
async function encode(input, out, opt) {
  const [w, h] = dimensions(opt),
    info = await probe(input);
  const fit =
    opt.fit === "stretch"
      ? "scale=" + w + ":" + h + ":flags=lanczos"
      : opt.fit === "contain"
        ? "scale=" +
          w +
          ":" +
          h +
          ":force_original_aspect_ratio=decrease,pad=" +
          w +
          ":" +
          h +
          ":(ow-iw)/2:(oh-ih)/2"
        : "scale=" +
          w +
          ":" +
          h +
          ":force_original_aspect_ratio=increase,crop=" +
          w +
          ":" +
          h;
  let vf = [
    fit,
    opt.display === "wide" ? "setdar=16/10:max=65535" : "setsar=1",
    "setpts=(PTS-STARTPTS)/" + opt.speed,
    "fps=" + opt.fps,
  ];
  if (opt.grade === "cinema")
    vf.push(
      "eq=contrast=1.1:saturation=1.18:brightness=-0.02",
      "vignette=PI/5",
    );
  if (opt.grade === "mono") vf.push("hue=s=0");
  if (opt.grade === "cold") vf.push("colorbalance=rs=-.1:bs=.14");
  const args = [
    "-v",
    "error",
    "-nostdin",
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    "mov,matroska,webm",
    "-ss",
    String(opt.offset || 0),
    "-t",
    String(opt.length),
    "-i",
    input,
    "-map",
    "0:v:0",
    "-vf",
    vf.join(","),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
  ];
  if (info.audio && opt.audio)
    args.push(
      "-map",
      "0:a:0",
      "-af",
      "atempo=" + opt.speed,
      "-c:a",
      "aac",
      "-b:a",
      "192k",
    );
  else args.push("-an");
  await run("ffmpeg", [...args, "-y", out], {
    timeout: 900000,
    windowsHide: true,
  });
  const check = await probe(out);
  if (
    check.width !== w ||
    check.height !== h ||
    check.duration <
      (Math.min(opt.length, info.duration - (opt.offset || 0)) / opt.speed) *
        0.85
  )
    throw Error("Eksport to‘liq emas");
  return check;
}
const skinExe = path.resolve("skin/target/release/kishou-skin.exe");
const hasSkin = () => fs.existsSync(skinExe);
function captureDimensions(o) {
  const [width, height] = dimensions(o);
  if (width < 800 || height < 600)
    throw Error("CS2 uchun eng kichik o‘lcham 800 × 600");
  return [width, height];
}
async function record(file, dir, o, update) {
  const [width, height] = captureDimensions(o);
  if (process.platform === "win32") {
    let list = execFileSync("tasklist", ["/FO", "CSV", "/NH"], {
      windowsHide: true,
      encoding: "utf8",
    });
    if (/"cs2.exe"/i.test(list)) throw Error("Avval CS2 ni yoping");
    if (!/"steam.exe"/i.test(list)) throw Error("Steam ochilmagan");
  }
  const plan = require("./public/pricing").plan(o);
  if (Object.keys(plan).length) {
    update("Skin • demo nusxasi");
    const target = path.join(dir, "kishou.dem");
    try {
      await run(
        skinExe,
        [
          file,
          target,
          o.player,
          String(o.start),
          String(o.end),
          JSON.stringify(plan),
        ],
        { windowsHide: true, timeout: 300000 },
      );
    } catch {
      throw Error("Skin mos kelmadi. Asl skin bilan qayta urinib ko‘ring.");
    }
    file = target;
  }
  update("Demo tahlili");
  await csdm("analyze", file);
  update(`CS2 • ${width} × ${height}`);
  const cfg = [
    "cl_drawhud " + (o.hud === "none" ? 0 : 1),
    "crosshair " + (o.cross === "off" ? 0 : 1),
    "viewmodel_fov " + o.fov,
  ];
  if (o.cross === "green")
    cfg.push(
      "cl_crosshaircolor 1",
      "cl_crosshairstyle 4",
      "cl_crosshairsize 2",
    );
  await csdm(
    "video",
    file,
    o.start,
    o.end,
    "--focus-player",
    o.player,
    "--output",
    dir,
    "--output-file-name",
    "take",
    "--width",
    width,
    "--height",
    height,
    "--framerate",
    o.fps,
    "--recording-system",
    "CS",
    "--recording-output",
    "video",
    "--encoder-software",
    "FFmpeg",
    "--ffmpeg-video-container",
    "mp4",
    "--ffmpeg-video-codec",
    "libx264",
    "--close-game-after-recording",
    "--no-player-voices",
    o.audio ? "--record-audio" : "--no-record-audio",
    o.xray ? "--show-x-ray" : "--no-show-x-ray",
    o.hud === "kill"
      ? "--show-only-death-notices"
      : "--no-show-only-death-notices",
    "--cfg",
    cfg.join("\n"),
  );
  const found = fs
    .readdirSync(dir, { recursive: true })
    .find((f) => f.endsWith(".mp4"));
  if (!found) throw Error("3D yozuv topilmadi");
  const recording = path.join(dir, found);
  const raw = await probe(recording);
  if (raw.width !== width || raw.height !== height)
    throw Error(
      `CS2 ${raw.width}×${raw.height} da ochildi. ${width}×${height} o‘rniga boshqa o‘lcham tanlang.`,
    );
  return recording;
}
module.exports = {
  captureDimensions,
  dimensions,
  hasSkin,
  csdm,
  exists,
  analyze,
  formats,
  probe,
  encode,
  record,
};
