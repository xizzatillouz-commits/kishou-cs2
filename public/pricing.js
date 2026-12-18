const pricing = (() => {
  const labels = {
    demo: "CS2 • 3D yozuv",
    video: "Video montaj",
    fps30: "30 FPS",
    fps60: "60 FPS",
    fps120: "120 FPS",
    "1:1": "Kvadrat 1080 × 1080",
    "16:9": "Keng 1920 × 1080",
    "9:16": "Vertikal 1080 × 1920",
    "4:3": "Klassik 1440 × 1080",
    "4:5": "Portret 1080 × 1350",
    "21:9": "Kino 2520 × 1080",
    "16:10": "16:10 • 1728 × 1080",
    wide: "16:10 ekranga yoyish",
    stretch: "To‘liq ekranga cho‘zish",
    custom: "Maxsus o‘lcham",
    crop: "Markazdan kesish",
    contain: "To‘liq sig‘dirish",
    slow: "Sekinlashtirish",
    fast: "Tezlashtirish",
    mono: "Oq-qora",
    cinema: "Kino rangi",
    cold: "Sovuq rang",
    audio: "Ovoz",
    kill: "Faqat killfeed",
    none: "HUD o‘chirish",
    xray: "X-Ray",
    cross: "Nishonni o‘zgartirish",
    fov: "Viewmodel FOV o‘zgarishi",
    weapons: "Qurol skini",
    knife: "Pichoq",
    gloves: "Qo‘lqop",
  };
  const defaults = Object.fromEntries(
    Object.keys(labels).map((k) => [
      k,
      {
        price: k === "demo" ? 5 : k === "video" ? 1 : 0,
        free: !["demo", "video"].includes(k),
      },
    ]),
  );
  function quote(rules, type, o) {
    const keys = [type, "fps" + o.fps, o.format, o.fit];
    if (o.speed !== 1) keys.push(o.speed < 1 ? "slow" : "fast");
    if (o.display === "wide") keys.push("wide");
    if (o.audio) keys.push("audio");
    if (o.grade !== "original") keys.push(o.grade);
    if (type === "demo") {
      if (o.hud !== "full") keys.push(o.hud);
      if (o.xray) keys.push("xray");
      if (o.cross !== "original") keys.push("cross");
      if (o.fov !== 68) keys.push("fov");
      for (const key of ["weapons", "knife", "gloves"])
        if (o[key] && o[key] !== "off") keys.push(key);
    }
    const lines = keys.map((k) => [
      labels[k],
      rules[k].free ? 0 : rules[k].price,
    ]);
    return { lines, total: lines.reduce((a, x) => a + x[1], 0) };
  }
  const skins = {
    weapons: {
      off: "Asl qurollar",
      red: "Qizil • Glock Candy Apple, AK Redline, AWP Redline",
      gold: "Glock Fade, AK Fuel Injector, AWP Dragon Lore",
    },
    knife: {
      off: "Asl pichoq",
      karambit: "Karambit • Fade",
      butterfly: "Butterfly • Fade",
      m9: "M9 Bayonet • Doppler",
    },
    gloves: {
      off: "Asl qo‘lqop",
      vice: "Sport • Vice",
      pandora: "Sport • Pandora’s Box",
    },
  };
  function plan(o) {
    const finish = (paint) => ({ paint, seed: 1, wear: 0.025 });
    const p = {};
    if (o.weapons !== "off")
      p.weapons = Object.fromEntries(
        Object.entries(
          o.weapons === "red"
            ? { 4: 3, 7: 282, 9: 259, 1: 711, 60: 644, 16: 844 }
            : { 4: 38, 7: 524, 9: 344, 1: 185, 60: 497, 16: 309 },
        ).map(([k, v]) => [k, finish(v)]),
      );
    if (o.knife !== "off")
      p.knife = {
        def: { karambit: 507, butterfly: 515, m9: 508 }[o.knife],
        finish: finish(o.knife === "m9" ? 418 : 38),
      };
    if (o.gloves !== "off")
      p.gloves = {
        def: 5030,
        finish: finish(o.gloves === "vice" ? 10048 : 10037),
      };
    return p;
  }
  function aspect(w, h) {
    if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0)) return "—";
    let a = w,
      b = h;
    while (b) [a, b] = [b, a % b];
    return w / a === 8 && h / a === 5 ? "16:10" : w / a + ":" + h / a;
  }
  function displayFor(mode, fit, w, h) {
    if (mode === "wide" || (mode !== "native" && fit === "stretch" && w === h))
      return "wide";
    return "native";
  }
  return { labels, defaults, quote, skins, plan, aspect, displayFor };
})();
if (typeof module !== "undefined") module.exports = pricing;
