const parser = require("@laihoe/demoparser2");
const path = process.argv[2];
const map = parser.parseHeader(path).map_name;
const events = (name) =>
  parser.parseEvent(path, name).sort((a, b) => a.tick - b.tick);
const ends = events("round_end"),
  starts = events("round_start"),
  kills = events("player_death");
const players = new Map();
function player(id, name) {
  if (!id || id === "0") return;
  if (!players.has(id)) players.set(id, { id, name, k: 0, d: 0, h: 0, a: 0 });
  return players.get(id);
}
let moments = [],
  rounds = [];
for (let [i, e] of ends.entries()) {
  const start =
    starts.findLast((s) => s.tick < e.tick)?.tick ?? (ends[i - 1]?.tick || 0);
  const round = i + 1;
  rounds.push({ start, end: e.tick, round, winner: e.winner });
  let groups = new Map();
  for (let k of kills.filter((k) => k.tick >= start && k.tick <= e.tick)) {
    const victim = player(k.user_steamid, k.user_name);
    if (victim) victim.d++;
    const p = player(k.attacker_steamid, k.attacker_name);
    if (!p || p === victim) continue;
    p.k++;
    if (k.headshot) p.h++;
    const a = player(k.assister_steamid, k.assister_name);
    if (a) a.a++;
    let m = groups.get(p.id);
    if (!m) {
      m = { id: p.id, name: p.name, round, events: [] };
      groups.set(p.id, m);
    }
    m.events.push({
      tick: k.tick,
      weapon: k.weapon,
      hs: k.headshot,
      victim: k.user_name,
      wall: !!k.penetrated,
      smoke: k.thrusmoke,
      ns: k.noscope,
    });
  }
  for (let m of groups.values()) {
    m.start = Math.max(start, m.events[0].tick - 256);
    m.end = Math.min(e.tick + 128, m.events.at(-1).tick + 160);
    m.hs = m.events.filter((x) => x.hs).length;
    moments.push(m);
  }
}
if (!rounds.length || !moments.length) throw Error("Empty demo");
moments.sort(
  (a, b) =>
    b.events.length - a.events.length || b.hs - a.hs || a.round - b.round,
);
console.log(
  JSON.stringify({
    map,
    rounds,
    moments,
    players: [...players.values()].sort((a, b) => b.k - a.k),
  }),
);
