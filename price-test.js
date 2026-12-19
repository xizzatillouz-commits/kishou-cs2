const { chromium } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const dir = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "kishou-price-test-"),
  );
  process.env.STORE = dir;
  process.env.ORIGIN = "http://127.0.0.1:44216";
  const { app, db } = require("./server");
  const server = app.listen(44216, "127.0.0.1");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(7000);
    p.on("pageerror", (e) => console.error(e));
    await p.goto(process.env.ORIGIN);
    await p.click("[data-cmd=login]");
    await p.click("summary");
    await p.fill(
      "[name=key]",
      fs.readFileSync(path.join(dir, "admin.txt"), "utf8"),
    );
    await p.click("#login button");
    await p.click('nav [href="#admin"]');
    await p.click('[data-cmd="grant:owner"]');
    await p.fill("[name=coins]", "222");
    await p.fill("[name=note]", "Sinov");
    await p.click("#grant button");
    await p.waitForSelector("text=222");
    await p.fill("[name=fps120]", "17");
    await p.uncheck("[name=free_fps120]");
    const save = async () => {
      const res = p.waitForResponse((r) => r.url().endsWith("/api/prices"));
      await p.click("#prices button.primary");
      assert.equal((await res).status(), 200);
      await p.waitForTimeout(300);
    };
    await save();
    assert.equal(await p.inputValue("[name=fps120]"), "17");
    assert.equal(await p.isChecked("[name=free_fps120]"), false);
    await p.click("[data-cmd=free]");
    await save();
    assert.equal(await p.isChecked("[name=free_fps120]"), true);
    assert.equal(await p.inputValue("[name=fps120]"), "17");
    await p.click("[data-cmd=restore]");
    await save();
    assert.equal(await p.isChecked("[name=free_fps120]"), false);
    console.log("Admin UI: grants, 120 FPS price, all free, restore OK");
  } finally {
    await browser.close();
    server.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
})();
