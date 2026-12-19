const $ = (s) => document.querySelector(s),
  main = $("main"),
  dialog = $("dialog");
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const icon = (name) => `<i data-lucide="${name}"></i>`;
const btn = (cmd, label, i, cls = "") =>
  `<button type="button" class="${cls}" data-cmd="${cmd}">${i ? icon(i) : ""}${label}</button>`;
const box = (i) => `<div class="icon">${icon(i)}</div>`;
const date = (t) =>
  new Date(t).toLocaleString("uz-UZ", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const num = (n) => n.toLocaleString("ru");
const sec = (title, right = "") =>
  `<div class="between section"><h2>${title}</h2>${right}</div>`;
const empty = (title, i = "folder-open") =>
  `<div class="empty">${icon(i)}${title}</div>`;
const field = (n, title, v = "", type = "text", more = "") =>
  `<label>${title}<input name="${n}" type="${type}" value="${esc(v)}" ${more}></label>`;
const select = (n, title, items, val) =>
  `<label>${title}<select name="${n}">${Object.entries(items)
    .map(
      ([k, v]) =>
        `<option value="${esc(k)}" ${String(val) === k ? "selected" : ""}>${esc(v)}</option>`,
    )
    .join("")}</select></label>`;
const table = (heads, rows) =>
  `<div class="table"><table><thead><tr>${heads.map((h) => "<th>" + h + "</th>").join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((x) => "<td>" + x + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`;
let state, user, list, source, page, adminData, timeout, poll;
function icons() {
  lucide.createIcons();
}
function toast(msg) {
  clearTimeout(timeout);
  $("#toast").textContent = msg;
  timeout = setTimeout(() => ($("#toast").textContent = ""), 5000);
}
async function api(url, data) {
  const r = await fetch(
    url,
    data === undefined
      ? {}
      : data instanceof FormData
        ? { method: "POST", body: data }
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
  );
  const j = await r
    .json()
    .catch(() => ({ error: "So‘rovlar ko‘p. Keyinroq urining." }));
  if (!r.ok) throw Error(j.error || "Xatolik");
  return j;
}
function modal(title, body) {
  dialog.innerHTML = `<div class="between"><h2>${title}</h2>${btn("close", "", "x", "ghost").replace("<button", '<button aria-label="Yopish"')}</div><div class="stack">${body}</div><p id="warning" class="error"></p>`;
  dialog.showModal();
  icons();
}
dialog.onclose = () => {
  if (!dialog.open) dialog.innerHTML = "";
};
const steam =
  '<a class="button" href="/steam">' +
  icon("link-2") +
  "Steam orqali kirish</a>";
function sign() {
  modal(
    "Hisobga kirish",
    steam +
      '<details><summary>Administrator</summary><form id="login" class="stack">' +
      field(
        "key",
        "Admin kaliti",
        "",
        "password",
        'required autocomplete="current-password"',
      ) +
      '<button class="primary">Kirish</button></form></details>',
  );
}
function header() {
  const links = [
    ["home", "layout-dashboard", "Studiya"],
    ["matches", "layers", "Matchlar"],
    ["clips", "film", "Kliplar"],
    ["wallet", "wallet", "Hamyon"],
  ];
  if (user?.admin) links.push(["admin", "shield", "Admin"]);
  $("header").innerHTML =
    `<div class="wrap"><a class="brand" href="#home"><img src="/mark.svg" alt="" width="32" height="32"> KISHOU <span>CS2</span></a><nav aria-label="Asosiy">${links.map(([key, i, label]) => `<a href="#${key}" class="${page === key ? "active" : ""}">${icon(i)}${label}</a>`).join("")}</nav><div class="row">${user ? btn("wallet", num(user.balance), "coins", "coin") + btn("profile", "", "user-round", "avatar").replace("<button", '<button aria-label="Profil"') : btn("login", "Kirish", "log-in")}</div></div>`;
}
function rows(sources) {
  return sources.length
    ? sources
        .map(
          (s) =>
            `<button class="item" data-cmd="open:${s.id}">${box(s.type === "demo" ? "map" : "file-video")}<div><strong>${esc(s.name)}</strong><p>${date(s.time)}</p></div><span class="badge push">${s.type === "demo" ? "CS2 • DEM" : "Video"}</span>${icon("chevron-right")}</button>`,
        )
        .join("")
    : empty("Hali fayl yuklanmagan");
}
function jobs(items) {
  return items.length
    ? items
        .map((j) => {
          const o = JSON.parse(j.opt),
            ready = j.status === "Tayyor";
          return `<div class="item">${box(ready ? "clapperboard" : j.status === "Xato" ? "circle-alert" : "timer")}<div><strong>${esc(j.name)}</strong><p>${esc(o.aspect || o.format)}${o.display === "wide" && (o.aspect || o.format) !== "16:10" ? " → 16:10" : ""} • ${o.fps} FPS • ${date(j.time)}</p>${j.status === "Xato" ? '<p class="error">' + esc(j.info) + "</p>" : ""}</div><span class="push badge ${ready ? "good" : ""}">${esc(j.status)}</span>${ready ? btn("play:" + j.id, "", "play").replace("<button", '<button aria-label="Ko‘rish"') : ""}</div>`;
        })
        .join("")
    : empty("Hozircha klip yo‘q", "film");
}
function home() {
  const tools = [
    [
      "import",
      "gamepad-2",
      "Steam matchlari",
      state.cloud ? "Windows orqali import" : "Avtomatik import",
    ],
    ["upload", "scissors", "Video montaj", "Kesish, rang va tezlik"],
    ["formats", "ratio", "Eksport formatlari", "1:1, 9:16, 16:9 va boshqalar"],
  ];
  return `<section class="hero" data-enter><div><div class="kicker">Kishou CS2　/　有馬</div><h1>Demo studiyasi<span class="orange">.</span></h1><p>${state.cloud ? "Demoni tahlil qiling yoki video yuklab klip yarating. Fayllar vaqtinchalik (200 MB gacha). 3D POV va Steam Desktop Windows’da ishlaydi." : "Matchdagi eng yaxshi lahzalarni tanlang va 3D POV klipga aylantiring."}</p><div class="actions">${btn("upload", "Demo yuklash", "upload", "primary")}${state.steamSync?.feed ? '<a class="button ghost" href="#matches">' + icon("gamepad-2") + "Steam • " + state.steamSync.games.length + " match</a>" : user?.steam ? btn("import", "Match importi", "link-2", "ghost") : '<a class="button ghost" href="/steam">' + icon("link-2") + "Steam ulash</a>"}</div>${state.cloud ? '<a class="desktop" href="https://github.com/xizzatillouz-commits/kishou-cs2#readme">Windows versiyasi ↗</a>' : ""}</div></section>
 ${sec("Tezkor amallar")}<div class="tools">${tools.map(([cmd, i, t, d]) => `<button class="tool" data-cmd="${cmd}">${box(i)}<div><strong>${t}</strong><p>${d}</p></div>${icon("arrow-up-right")}</button>`).join("")}</div>
 ${sec("So‘nggi fayllar", '<a class="row link" href="#matches">Barchasi ' + icon("arrow-right") + "</a>")}<div class="stack">${rows(list.sources.slice(0, 3))}</div>${list.jobs.length ? sec("So‘nggi kliplar") + '<div class="stack">' + jobs(list.jobs.slice(0, 3)) + "</div>" : ""}`;
}
function ledger(entries) {
  return table(
    ["Sana", "Hisob", "Sabab", "Moneta"],
    entries.map((x) => [
      date(x.time),
      esc(x.uid),
      esc(x.note),
      '<b class="' +
        (x.delta > 0 ? "good" : "orange") +
        '">' +
        (x.delta > 0 ? "+" : "") +
        num(x.delta) +
        "</b>",
    ]),
  );
}
function wallet() {
  return (
    sec(
      "Hamyon",
      '<span class="row coin">' +
        icon("coins") +
        num(user.balance) +
        " moneta</span>",
    ) +
    `<div class="grid">${Object.entries(state.packs)
      .map(
        ([n, p]) =>
          `<div class="stack panel"><small>Moneta</small><div class="price coin">${n}</div><p>${num(p)} so‘m</p>${state.pay ? btn("pay:" + n, state.live ? "Payme orqali to‘lash" : "Payme sinovi", "credit-card", "primary") : "<p>Payme ulanmagan</p>"}</div>`,
      )
      .join("")}</div>` +
    sec("Hisob tarixi") +
    ledger(list.ledger)
  );
}
function prices() {
  return (
    sec("Funksiya narxlari") +
    `<form id="prices" class="panel stack"><div class="between"><p>Narxlar monetada. Bepul rejim oldingi narxni saqlaydi.</p><div class="actions">${btn("free", "Hammasi bepul", "gift")}${btn("restore", "Narxlarni yoqish", "coins")}</div></div><div class="rategrid">${Object.entries(
      pricing.labels,
    )
      .map(([key, label]) => {
        const r = state.tariff.rules[key];
        return `<div class="rate"><label>${label}<input type="number" name="${key}" min="0" max="1000000000" step="1" required value="${r.price}"></label><label class="row"><input type="checkbox" name="free_${key}" ${r.free ? "checked" : ""}>Bepul</label></div>`;
      })
      .join("")}</div><button class="primary">Narxlarni saqlash</button></form>`
  );
}
function admin() {
  const d = adminData;
  return (
    sec("Boshqaruv paneli") +
    '<div class="grid">' +
    [
      ["Hisoblar", d.users.length],
      ["Oxirgi renderlar", d.jobs.length],
      ["Oxirgi buyurtmalar", d.orders.length],
    ]
      .map(
        ([t, n]) =>
          '<div class="panel"><p>' +
          t +
          '</p><div class="metric">' +
          n +
          "</div></div>",
      )
      .join("") +
    "</div>" +
    sec("Foydalanuvchilar") +
    field("search", "Ism yoki Steam ID bo‘yicha izlash") +
    '<div id="users"></div>' +
    prices() +
    sec("Moneta operatsiyalari") +
    ledger(d.ledger) +
    sec("To‘lovlar") +
    table(
      ["Hisob", "Paket", "So‘m", "Holat"],
      d.orders.map((o) => [
        esc(o.uid),
        o.coins,
        num(o.amount / 100),
        { 0: "Kutilmoqda", 1: "Yaratildi", 2: "To‘landi" }[o.state] ||
          "Bekor qilindi",
      ]),
    ) +
    sec("Render navbati") +
    table(
      ["Sana", "Hisob", "Match", "Holat"],
      d.jobs.map((j) => [date(j.time), esc(j.uid), esc(j.name), esc(j.status)]),
    )
  );
}
function users(q = "") {
  $("#users").innerHTML = table(
    ["Ism", "ID", "Steam", "Balans", "Amal"],
    adminData.users
      .filter((u) =>
        (u.name + " " + u.id + " " + u.steam)
          .toLowerCase()
          .includes(q.toLowerCase()),
      )
      .map((u) => [
        esc(u.name),
        esc(u.id),
        esc(u.steam || "—"),
        num(u.balance),
        btn("grant:" + u.id, "Moneta", "plus"),
      ]),
  );
}
async function show() {
  clearTimeout(poll);
  page = location.hash.slice(1) || "home";
  state = await api("/api/me");
  user = state.user;
  list = user ? await api("/api/list") : { jobs: [], sources: [] };
  header();
  if (!user && page === "main") page = "home";
  if (!user && page !== "home") {
    main.innerHTML = empty("Hisobga kiring");
    sign();
    return;
  }
  if (page === "matches")
    main.innerHTML =
      sec(
        "Matchlar va videolar",
        btn("upload", "Yuklash", "upload", "primary"),
      ) +
      '<div class="stack">' +
      steamPanel() +
      rows(list.sources) +
      "</div>";
  else if (page === "clips")
    main.innerHTML =
      sec("Kliplar", btn("refresh", "Yangilash", "refresh-cw")) +
      '<div class="stack">' +
      jobs(list.jobs) +
      "</div>";
  else if (page === "wallet") main.innerHTML = wallet();
  else if (page === "admin" && user.admin) {
    adminData = await api("/api/admin");
    main.innerHTML = admin();
    users();
    $("[name=search]").oninput = (e) => {
      users(e.target.value);
      icons();
    };
    $("#prices").oninput = (e) => {
      if (e.target.type === "number")
        $("#prices").elements["free_" + e.target.name].checked =
          Number(e.target.value) === 0;
    };
  } else if (page.startsWith("edit/")) {
    source = await api("/api/source/" + page.slice(5));
    editor();
  } else main.innerHTML = home();
  icons();
  if (
    (page === "matches" && state.steamSync?.working) ||
    (["home", "clips"].includes(page) &&
      list.jobs.some((j) => !["Tayyor", "Xato"].includes(j.status)))
  )
    poll = setTimeout(() => {
      if (!dialog.open) show();
      else
        poll = setTimeout(() => {
          if (!dialog.open) show();
        }, 5000);
    }, 4000);
}
function editor() {
  const d = source.meta,
    demo = source.type === "demo",
    m = d.moments?.[0];
  main.innerHTML =
    sec(
      esc(source.name),
      '<a href="#matches" class="link">Matchlarga qaytish</a>',
    ) +
    `<div class="editor"><div class="stack">${
      demo
        ? `<div class="panel stack"><div class="between"><h3>Eng yaxshi lahzalar</h3><small>${d.rounds.length} raund</small></div><div class="row filters">${select("filter", "O‘yinchi", { "": "Barchasi", ...Object.fromEntries(d.players.map((p) => [p.id, p.name])) }, d.players.find((p) => p.id === (user.steam || state.steamSync?.feed?.steam))?.id)}${select("round", "Raund", { "": "Barchasi", ...Object.fromEntries(d.rounds.map((r) => [r.round, r.round + " • " + r.winner])) }, "")}${select("kills", "Kill", { 0: "Barchasi", 2: "2K+", 3: "3K+", 4: "4K+", 5: "Ace" })}</div><div class="stack scroll" id="moments"></div></div><div class="panel"><h3>Match statistikasi</h3>${table(
            ["O‘yinchi", "K", "D", "A", "HS %", "K/D"],
            d.players.map((p) => [
              esc(p.name),
              p.k,
              p.d,
              p.a,
              Math.round((100 * p.h) / (p.k || 1)),
              (p.k / (p.d || 1)).toFixed(2),
            ]),
          )}</div>`
        : `<video controls src="/api/media/${source.id}"></video><p>${d.width} × ${d.height} • ${d.duration.toFixed(2)} s</p>`
    }</div>
 <form id="render" class="panel stack"><input type="hidden" name="request" value="${crypto.randomUUID()}"><h3>${demo ? "3D POV sozlamalari" : "Video sozlamalari"}</h3>
 ${demo ? select("player", "Kamera", Object.fromEntries(d.players.map((p) => [p.id, p.name])), m.id) : ""}
 <div class="pair">${field("start", demo ? "Boshlanish (tick)" : "Boshlanish (s)", demo ? m.start : 0, "number", 'required min="0" step="any"')}${field("end", demo ? "Tugash (tick)" : "Tugash (s)", demo ? m.end : Math.min(d.duration, 60), "number", 'required step="any"')}</div><p id="duration"></p>
 ${
   demo
     ? `<div class="pair">${select("hud", "HUD", { kill: "Faqat killfeed", full: "To‘liq", none: "O‘chirilgan" })}${select("cross", "Nishon", { original: "Asl", green: "Yashil", off: "O‘chirilgan" })}${select("fov", "Viewmodel FOV", { 54: 54, 60: 60, 68: 68 }, 68)}<label class="row"><input type="checkbox" name="xray"> X-Ray</label></div>${
         state.skin
           ? '<details><summary>Skin changer • demo nusxasi</summary><div class="stack">' +
             Object.entries(pricing.skins)
               .map(([key, items]) =>
                 select(
                   key,
                   {
                     weapons: "Qurol to‘plami",
                     knife: "Pichoq",
                     gloves: "Qo‘lqop",
                   }[key],
                   items,
                   "off",
                 ),
               )
               .join("") +
             "<p>Faqat klipdagi mos buyumlar o‘zgaradi. Inventar o‘zgarmaydi.</p></div></details>"
           : ""
       }`
     : ""
 }
 ${select("format", demo ? "CS2 o‘lchami" : "Eksport formati", { ...Object.fromEntries(Object.entries(state.formats).map(([k, a]) => [k, k + "   •   " + a.join(" × ")])), custom: "Maxsus o‘lcham" }, localStorage.format || "1:1")}
 <div id="dimensions" class="pair">${field("width", "Eni (px)", 1080, "number", 'step="2" min="144" max="4096" required')}${field("height", "Bo‘yi (px)", 1080, "number", 'step="2" min="144" max="4096" required')}</div>
 <output class="ratio-note" id="ratio" aria-live="polite"></output>
 ${select("fit", "Kadr", { stretch: "To‘liq ekranga cho‘zish", crop: "Markazdan kesish", contain: "To‘liq sig‘dirish" })}
 <div class="pair">${select("fps", "FPS", { 30: 30, 60: 60, 120: 120 }, 60)}${select("speed", "Tezlik", { 0.5: "0.5×", 1: "1×", 1.5: "1.5×", 2: "2×" }, 1)}</div>
 ${select("display", "Ekranda ko‘rinishi", { auto: "Avto • kvadrat fayl 16:10 ekranda", wide: "To‘liq ekran • 16:10", native: "Faylning o‘z nisbati" })}
 ${select("grade", "Rang", { original: "Asl", cinema: "Kino", cold: "Sovuq", mono: "Oq-qora" })}
 <label class="row"><input type="checkbox" name="audio" checked>Ovoz</label>
 ${demo && state.cloud ? '<a class="button primary" href="https://github.com/xizzatillouz-commits/kishou-cs2#readme">3D yozuv uchun Windows versiyasi ↗</a>' : demo ? "<p>Steam ochiq, CS2 yopiq bo‘lsin. Render paytida o‘yin ishga tushadi.</p>" : ""}
 <details><summary>Narx tafsilotlari</summary><div id="bill"></div></details><button class="primary" id="export"></button></form></div>`;
  if (demo && state.cloud) $("#export").hidden = $("#export").disabled = true;
  if (demo) {
    for (const n of ["filter", "round", "kills"])
      $("[name=" + n + "]").onchange = () => moments(true);
    moments(true);
  }
  if (demo) {
    $("#render").elements.width.min = 800;
    $("#render").elements.height.min = 600;
  }
  $("#render").oninput = duration;
  duration();
}
function config() {
  const data = Object.fromEntries(new FormData($("#render")));
  for (const k of ["fps", "speed", "start", "end", "fov", "width", "height"])
    if (k in data) data[k] = Number(data[k]);
  const [w, h] = state.formats[data.format] || [data.width, data.height];
  data.display = pricing.displayFor(data.display, data.fit, w, h);
  const q = pricing.quote(state.tariff.rules, source.type, data);
  return {
    ...data,
    source: source.id,
    total: q.total,
    version: state.tariff.version,
    lines: q.lines,
  };
}
function duration() {
  const custom = $("#render").elements.format.value === "custom";
  $("#dimensions").style.display = custom ? "grid" : "none";
  for (const field of $("#dimensions").querySelectorAll("input"))
    field.disabled = !custom;
  const cfg = config();
  const dims = state.formats[cfg.format] || [cfg.width, cfg.height];
  const ratio = pricing.aspect(...dims);
  $("#ratio").textContent =
    (source.type === "demo" ? "CS2" : "Video") +
    " • " +
    dims.join(" × ") +
    " • " +
    ratio +
    (cfg.display === "wide" && ratio !== "16:10" ? " → 16:10 stretched" : "");
  const video = main.querySelector("video");
  if (video) {
    const el = $("#render").elements;
    const [w, h] = state.formats[el.format.value] || [
      el.width.value,
      el.height.value,
    ];
    video.style.aspectRatio =
      config().display === "wide" ? "16/10" : w + "/" + h;
    video.style.objectFit = {
      stretch: "fill",
      contain: "contain",
      crop: "cover",
    }[el.fit.value];
  }
  const { total, lines } = config();
  $("#bill").innerHTML = lines
    .map(
      ([n, p]) =>
        '<p class="between">' + n + "<b>" + (p ? num(p) : "Bepul") + "</b></p>",
    )
    .join("");
  $("#export").textContent =
    "Eksport • " + (total ? num(total) + " moneta" : "Bepul");
  const f = $("#render").elements;
  $("#duration").textContent =
    "Klip davomiyligi • " +
    (
      (f.end.value - f.start.value) /
      (source.type === "demo" ? 64 : 1) /
      f.speed.value
    ).toFixed(2) +
    " s";
}
function moments(first) {
  let selected = -1;
  $("#moments").innerHTML =
    source.meta.moments
      .map((m, i) => {
        const v = (n) => $("[name=" + n + "]").value;
        if (
          (v("filter") && v("filter") !== m.id) ||
          (v("round") && Number(v("round")) !== m.round) ||
          m.events.length < +v("kills")
        )
          return "";
        if (selected < 0) selected = i;
        return `<button class="item" data-cmd="moment:${i}"><b class="orange">R${m.round}</b><div><strong>${esc(m.name)}</strong><p>${esc([...new Set(m.events.map((x) => x.weapon))].join(" • "))} • ${m.hs} HS • ${((m.end - m.start) / 64).toFixed(1)} s</p></div><span class="badge push">${m.events.length}K</span></button>`;
      })
      .join("") || empty("Mos lahza topilmadi");
  if (first && selected >= 0) choose(selected);
  icons();
}
function choose(i) {
  const m = source.meta.moments[i],
    f = $("#render").elements;
  f.player.value = m.id;
  f.start.value = m.start;
  f.end.value = m.end;
  document
    .querySelectorAll("#moments button")
    .forEach((b) =>
      b.classList.toggle("chosen", b.dataset.cmd === "moment:" + i),
    );
  duration();
}
document.querySelector(".skip").onclick = (e) => {
  e.preventDefault();
  main.tabIndex = -1;
  main.focus();
};
function go(hash) {
  if (location.hash === "#" + hash) return show();
  location.hash = hash;
}
function error(e) {
  if (dialog.open) $("#warning").textContent = e.message;
  else toast(e.message);
}
async function command(cmd) {
  const [key, arg] = cmd.split(":");
  if (key === "close") return dialog.close();
  if (key === "login") return sign();
  if (key === "formats")
    return modal(
      "Eksport formatlari",
      Object.entries(state.formats)
        .map(([k, v]) =>
          btn(
            "format:" + k,
            k + " • " + v.join(" × "),
            k === (localStorage.format || "1:1") ? "check" : "ratio",
          ),
        )
        .join(""),
    );
  if (key === "format") {
    localStorage.format = cmd.slice(7);
    dialog.close();
    toast("Asosiy format saqlandi");
    return;
  }
  if (!user) return sign();
  if (key === "profile")
    return modal(
      esc(user.name),
      "<p>" +
        esc(user.steam || state.steamSync?.feed?.steam || "Steam ulanmagan") +
        "</p>" +
        (state.steamSync?.feed
          ? btn("import", "Steam sozlamalari", "settings-2")
          : !user.steam
            ? steam
            : "") +
        btn("logout", "Chiqish", "log-out"),
    );
  if (key === "logout") {
    await api("/logout", {});
    dialog.close();
    return go("home");
  }
  if (key === "upload") return $("#file").click();
  if (key === "wallet") return go("wallet");
  if (key === "free" || key === "restore") {
    for (const k of Object.keys(pricing.labels))
      $("#prices").elements["free_" + k].checked =
        key === "free" || !Number($("#prices").elements[k].value);
    return;
  }
  if (key === "refresh") return show();
  if (key === "import") return importDialog();
  if (["desktop", "stop", "sync", "game"].includes(key)) {
    const body =
      key === "game" ? { mid: arg } : key === "sync" ? {} : { mode: key };
    if (key === "game") {
      toast("Demo yuklanmoqda. Matchlar oynasida jarayonni kuzating.");
      poll = setTimeout(() => show(), 1600);
    } else toast("Steam tekshirilmoqda…");
    const r = await api("/api/sync", body);
    dialog.close();
    toast(
      key === "stop"
        ? "Avtomatik import to‘xtatildi"
        : r.id
          ? "Demo tayyor"
          : (r.added || 0) + " ta yangi match",
    );
    return go(r.id ? "edit/" + r.id : "matches");
  }
  if (key === "local") {
    const s = await api("/api/import", { local: true });
    dialog.close();
    return go("edit/" + s.id);
  }
  if (key === "open") return go("edit/" + arg);
  if (key === "moment") return choose(arg);
  if (key === "play")
    return modal(
      "Klipni ko‘rish",
      `<video class="playback" controls autoplay playsinline src="/api/media/${arg}"></video><a class="button primary" href="/api/media/${arg}?download=1">${icon("download")} MP4 yuklab olish</a>`,
    );
  if (key === "grant") {
    const u = adminData.users.find((u) => u.id === arg);
    return modal(
      "Moneta qo‘shish",
      `<p>${esc(u.name)} • ${esc(u.id)} • ${num(u.balance)}</p><form id="grant" class="stack"><input type="hidden" name="uid" value="${esc(arg)}"><input type="hidden" name="request" value="${crypto.randomUUID()}">${field("coins", "Moneta soni", "", "number", 'min="1" step="1" required')}${field("note", "Sabab", "", "text", 'minlength="2" maxlength="100" required')}<button class="primary">Tasdiqlash</button></form>`,
    );
  }
  if (key === "pay")
    location.assign((await api("/api/checkout", { coins: Number(arg) })).url);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-cmd]");
  if (!b) return;
  b.disabled = true;
  try {
    await command(b.dataset.cmd);
  } catch (e) {
    error(e);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    b = f.querySelector("button"),
    data = Object.fromEntries(new FormData(f));
  b.disabled = true;
  try {
    let dest = "home";
    if (f.id === "login") await api("/login", data);
    if (f.id === "websync") {
      await api("/api/sync", { mode: "web", ...data });
      dest = "matches";
    }
    if (f.id === "import") {
      const s = await api("/api/import", data);
      dest = "edit/" + s.id;
    }
    if (f.id === "grant") {
      await api("/api/grant", { ...data, coins: +data.coins });
      dest = "admin";
      toast("Balans yangilandi");
    }
    if (f.id === "prices") {
      const rules = Object.fromEntries(
        Object.keys(pricing.labels).map((k) => [
          k,
          { price: Number(data[k]), free: !!data["free_" + k] },
        ]),
      );
      await api("/api/prices", { rules, version: state.tariff.version });
      dest = "admin";
      toast("Narxlar saqlandi");
    }
    if (f.id === "render") {
      await api("/api/render", config());
      dest = "clips";
    }
    dialog.close();
    await go(dest);
  } catch (e) {
    error(e);
  } finally {
    b.disabled = false;
  }
});
$("#file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append("file", file);
  e.target.value = "";
  modal(
    "Fayl tekshirilmoqda",
    "<p>" + esc(file.name) + "</p><progress></progress>",
  );
  try {
    const s = await api("/api/upload", fd);
    dialog.close();
    go("edit/" + s.id);
  } catch (e) {
    error(e);
  }
};
window.onhashchange = () => {
  dialog.close();
  show().catch(error);
};
show().catch(error);
function steamPanel() {
  const { feed, games, working } = state.steamSync || {};
  if (!feed)
    return (
      '<div class="panel stack"><h3>Steam matchlari</h3>' +
      btn("import", "Match manbasini ulash", "link-2") +
      "</div>"
    );
  return (
    `<div class="panel stack"><div class="between"><div><h3>Steam • ${games.length} match</h3><p>${feed.mode === "desktop" ? "Steam Desktop" : "Steam Web API"} · ${esc(feed.steam)}</p></div><div class="actions">${btn("sync", "Tekshirish", "refresh-cw")}${btn("import", "Sozlash", "settings-2")}</div></div><p>${esc(feed.message)} · ${date(feed.checked)} · Har 10 daqiqada</p>
 ${games.map((g) => `<div class="item game">${box("gamepad-2")}<div><strong>${esc(g.name?.replace("de_", "").toUpperCase() || "CS2")} · ${esc(g.score)}</strong><p>${date(g.time)} · ${g.k} K / ${g.d} D / ${g.a} A</p></div><div class="push">${g.source ? btn("open:" + g.source, "Montaj", "scissors", "primary") : working && /^(Yuklanmoqda|Tahlil|Arxiv)/.test(g.status) ? "<p>" + esc(g.status) + "</p>" : btn("game:" + g.mid, "Demo olish", "download")}</div>${!g.source && /muddati|olinmadi|yetarli/.test(g.status) ? '<p class="error">' + esc(g.status) + "</p>" : ""}</div>`).join("")}
 </div>` + sec("Mening fayllarim")
  );
}
function importDialog() {
  if (state.cloud)
    return modal(
      "Steam matchlari",
      '<p>Avtomatik import va 3D yozuv Windows ilovasida ishlaydi. Saytda .dem yoki video faylini yuklashingiz mumkin. Fayllar vaqtinchalik, tayyor klipni yuklab oling.</p><a class="button primary" href="https://github.com/xizzatillouz-commits/kishou-cs2#readme">Windows versiyasi ↗</a>',
    );
  const { feed, web } = state.steamSync || {};
  modal(
    "Steam matchlari",
    `<p>${feed ? "Avtomatik import faol. Eng so‘nggi demo avtomatik olinadi. Oldingi o‘yinlarni Matchlar orqali tanlang." : "Steam desktop ochiq, CS2 yopiq bo‘lsin."}</p>
 ${feed ? btn("stop", "Avtomatik importni uzish", "unlink") : user.admin || user.steam ? btn("desktop", "Steam Desktop ulash", "gamepad-2", "primary") : ""}
 <form id="import" class="stack">${field("code", "Bitta match kodi yoki havolasi", "", "text", 'placeholder="CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx" required')}<button>Demo olish</button></form>
 <details><summary>Steam orqali veb-sinxronlash</summary><div class="stack">
 <p>Steam orqali kiring. Match tarixiga ruxsat kodi va tugallangan bitta match kodi kerak. Steam Guard kodini kiritmang.</p>
 <a target="_blank" rel="noopener noreferrer" class="link" href="https://help.steampowered.com/en/wizard/HelpWithGameIssue/?appid=730&issueid=128">Steam’da Game Authentication Code olish</a>
 ${!user.steam ? steam : ""}${!web ? "<p>Serverda STEAM_KEY sozlanmagan. Lokal Steam Desktop uchun u shart emas.</p>" : user.steam ? `<form id="websync" class="stack">${field("auth", "Game Authentication Code", "", "password", 'autocomplete="off" required')}${field("code", "Match Sharing Code", "", "text", "required")}<button class="primary">Avtomatik sinxronlash</button></form>` : ""}</div></details>
 ${user.admin ? btn("local", "Oxirgi lokal demoni olish", "hard-drive") : ""}`,
  );
}
