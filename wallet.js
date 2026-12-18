const { randomUUID, timingSafeEqual } = require("node:crypto");
const packs = { 50: 15000, 120: 30000, 300: 65000 };
function equal(a, b) {
  const x = Buffer.from(a || ""),
    y = Buffer.from(b || "");
  return x.length === y.length && timingSafeEqual(x, y);
}
function wallet({ db, one, run, all, tx }) {
  db.exec(`CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,uid TEXT,delta INTEGER,note TEXT,actor TEXT,time INTEGER);
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid TEXT,coins INTEGER,amount INTEGER,pid TEXT UNIQUE,time INTEGER,created INTEGER DEFAULT 0,paid INTEGER DEFAULT 0,cancel INTEGER DEFAULT 0,state INTEGER DEFAULT 0,reason INTEGER)`);
  function change(uid, delta, note, actor, id = randomUUID()) {
    if (
      !Number.isSafeInteger(delta) ||
      !delta ||
      !run(
        "UPDATE users SET balance=balance+? WHERE id=? AND balance+? BETWEEN 0 AND 9007199254740991",
        delta,
        uid,
        delta,
      ).changes
    )
      throw Error("Balans yetarli emas yoki hisob topilmadi");
    run(
      "INSERT INTO ledger VALUES(?,?,?,?,?,?)",
      id,
      uid,
      delta,
      note,
      actor,
      Date.now(),
    );
  }
  const enabled = !!(process.env.PAYME_ID && process.env.PAYME_KEY);
  function checkout(uid, n) {
    if (!enabled || !Number.isInteger(n) || !packs[n])
      throw Error("Payme ulanmagan yoki paket mavjud emas");
    const id = randomUUID(),
      amount = packs[n] * 100;
    run(
      "INSERT INTO orders(id,uid,coins,amount) VALUES(?,?,?,?)",
      id,
      uid,
      n,
      amount,
    );
    return {
      url:
        (process.env.PAYME_LIVE === "yes"
          ? "https://checkout.paycom.uz/"
          : "https://test.paycom.uz/") +
        Buffer.from(
          "m=" + process.env.PAYME_ID + ";ac.order_id=" + id + ";a=" + amount,
        ).toString("base64"),
    };
  }
  function callback(req, res) {
    const { method, id, params: p } = req.body || {};
    function fail(code, data) {
      throw {
        code,
        data,
        message: {
          uz: "Tranzaksiya rad etildi",
          ru: "Транзакция отклонена",
          en: "Transaction rejected",
        },
      };
    }
    function info(o) {
      return {
        create_time: o.created,
        perform_time: o.paid,
        cancel_time: o.cancel,
        transaction: o.id,
        state: o.state,
        reason: o.reason,
      };
    }
    try {
      if (
        !enabled ||
        !equal(
          req.headers.authorization,
          "Basic " +
            Buffer.from("Paycom:" + process.env.PAYME_KEY).toString("base64"),
        )
      )
        fail(-32504);
      if (!p || typeof p !== "object") fail(-32602);
      const result = tx(() => {
        if (method === "GetStatement")
          return {
            transactions: all(
              "SELECT * FROM orders WHERE time BETWEEN ? AND ? ORDER BY time",
              p.from,
              p.to,
            ).map((o) => ({
              ...info(o),
              id: o.pid,
              time: o.time,
              amount: o.amount,
              account: { order_id: o.id },
            })),
          };
        if (
          method === "CheckPerformTransaction" ||
          method === "CreateTransaction"
        ) {
          const o = one(
            "SELECT * FROM orders WHERE id=?",
            p.account?.order_id || "",
          );
          if (!o) fail(-31050, "order_id");
          if (o.amount !== p.amount) fail(-31001);
          if (method === "CheckPerformTransaction") {
            if (o.state) fail(-31008);
            return { allow: true };
          }
          if (
            typeof p.id !== "string" ||
            !p.id ||
            !Number.isSafeInteger(p.time)
          )
            fail(-32602);
          if (
            o.state === 1 &&
            o.pid === p.id &&
            Date.now() - o.created < 43200000
          )
            return { create_time: o.created, transaction: o.id, state: 1 };
          if (
            o.state ||
            one("SELECT id FROM orders WHERE pid=?", p.id) ||
            Math.abs(Date.now() - p.time) > 43200000
          )
            fail(-31008);
          const now = Date.now();
          run(
            "UPDATE orders SET time=?,created=?,state=1,pid=? WHERE id=?",
            p.time,
            now,
            p.id,
            o.id,
          );
          return { create_time: now, transaction: o.id, state: 1 };
        }
        if (
          ![
            "CheckTransaction",
            "PerformTransaction",
            "CancelTransaction",
          ].includes(method)
        )
          fail(-32601);
        const o = one("SELECT * FROM orders WHERE pid=?", p.id || "");
        if (!o) fail(-31003);
        if (method === "PerformTransaction" && o.state !== 2) {
          if (o.state !== 1 || Date.now() - o.created > 43200000) fail(-31008);
          change(o.uid, o.coins, "Payme", "Payme", "paid-" + o.id);
          run("UPDATE orders SET state=2,paid=? WHERE id=?", Date.now(), o.id);
        }
        if (method === "CancelTransaction" && o.state > 0) {
          if (!Number.isInteger(p.reason)) fail(-32602);
          if (o.state === 2) {
            try {
              change(
                o.uid,
                -o.coins,
                "Payme qaytarish",
                "Payme",
                "cancel-" + o.id,
              );
            } catch {
              fail(-31007);
            }
          }
          run(
            "UPDATE orders SET state=?,cancel=?,reason=? WHERE id=?",
            -o.state,
            Date.now(),
            p.reason,
            o.id,
          );
        }
        return info(one("SELECT * FROM orders WHERE id=?", o.id));
      });
      res.json({ jsonrpc: "2.0", id, result });
    } catch (e) {
      res.json({
        jsonrpc: "2.0",
        id,
        error:
          typeof e.code === "number"
            ? e
            : {
                code: -32603,
                message: { uz: "Ichki xato", ru: "Ошибка", en: "Error" },
              },
      });
    }
  }
  return { change, checkout, callback, enabled };
}
module.exports = { wallet, packs, equal };
