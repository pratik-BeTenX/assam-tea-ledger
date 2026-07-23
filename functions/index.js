const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

admin.initializeApp();
const rtdb = admin.database();

const BOT_TOKEN = "8847027074:AAF4O3SC3qzVkN1jMxK37gg-LzaX9NC9u_A";
const DEFAULT_CHAT_ID = "6785729754";
const DB_KEY = "tea_ledger_v1";

const fmt = (n) => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const pad = (name, maxLen = 16) => (name.length >= maxLen ? name : name + " " + ".".repeat(Math.max(0, maxLen - name.length - 1)));
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function formatDate() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  const dayName = dayNames[d.getDay()];
  const hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${day}-${month}-${year} · ${dayName} ${h12}:${mins} ${ampm}`;
}

function todayStr() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function getLedgerData() {
  const snapshot = await rtdb.ref(DB_KEY).once("value");
  const data = snapshot.val();
  if (!data) return null;

  data.entries = data.entries ? (Array.isArray(data.entries) ? data.entries : Object.values(data.entries)) : [];
  data.customers = data.customers ? (Array.isArray(data.customers) ? data.customers : Object.values(data.customers)) : [];
  data.suppliers = data.suppliers ? (Array.isArray(data.suppliers) ? data.suppliers : Object.values(data.suppliers)) : [];
  return data;
}

function buildFullReport(db) {
  const custDue = (c) => (c.obal || 0) + db.entries.reduce((s, e) => (e.t === "sale" && e.cId === c.id ? s + e.amount - e.paid : e.t === "cpay" && e.cId === c.id ? s - e.amount : s), 0);
  const suppDue = (s0) => (s0.obal || 0) + db.entries.reduce((s, e) => (e.t === "buy" && e.sId === s0.id ? s + e.total - e.paid : e.t === "spay" && e.sId === s0.id ? s - e.amount : s), 0);

  const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
  const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
  const stock = db.openingStock + buysQty - soldQty;

  const T = todayStr();
  let cash = 0, online = 0;
  db.entries.forEach((e) => {
    if (e.date !== T) return;
    if (e.t === "sale" && e.mode === "Cash") cash += e.paid;
    if (e.t === "sale" && e.mode === "Online") online += e.paid;
    if (e.t === "cpay" && e.mode === "Cash") cash += e.amount;
    if (e.t === "cpay" && e.mode === "Online") online += e.amount;
  });

  let msg = `☕ <b>TEA LEDGER</b>\n📅 ${formatDate()}\n\n`;
  msg += `━━━ <b>CREDITORS (Suppliers)</b> ━━━\n`;
  let totalPayable = 0;
  db.suppliers.slice().sort((a, b) => suppDue(b) - suppDue(a)).forEach((s) => {
    const due = suppDue(s); totalPayable += due;
    msg += `${pad(s.name)} ${fmt(due)}\n`;
  });
  msg += `📊 <b>Total Payable: ${fmt(totalPayable)}</b>\n\n`;

  msg += `━━━ <b>DEBTORS (Customers)</b> ━━━\n`;
  let totalOutstanding = 0;
  db.customers.slice().sort((a, b) => custDue(b) - custDue(a)).forEach((c) => {
    const due = custDue(c); totalOutstanding += due;
    msg += `${pad(c.name)} ${fmt(due)}\n`;
  });
  msg += `📊 <b>Total Outstanding: ${fmt(totalOutstanding)}</b>\n\n`;

  msg += `━━━ <b>TODAY'S COLLECTIONS</b> ━━━\n💵 Cash: ${fmt(cash)}\n📱 Online: ${fmt(online)}\n📊 <b>Total: ${fmt(cash + online)}</b>\n\n`;

  const todaysEntries = db.entries.filter((e) => e.date === T);
  if (todaysEntries.length > 0) {
    msg += `━━━ <b>TODAY'S ENTRIES</b> ━━━\n`;
    todaysEntries.forEach((e) => {
      const name = e.t === "sale" || e.t === "cpay" ? db.customers.find((c) => c.id === e.cId)?.name || "—" : db.suppliers.find((s) => s.id === e.sId)?.name || "—";
      if (e.t === "sale") msg += `🟢 ${name} — ${e.qty}kg @ ${fmt(e.rate)} · ${e.mode}${e.amount - e.paid > 0 ? ` · ${fmt(e.amount - e.paid)} credit` : ""}\n`;
      else if (e.t === "buy") msg += `🔴 ${name} — Bought ${e.qty}kg @ ${fmt(e.rate)}${e.total - e.paid > 0 ? ` · ${fmt(e.total - e.paid)} unpaid` : ""}\n`;
      else if (e.t === "cpay") msg += `💰 ${name} — Payment received · ${e.mode} · ${fmt(e.amount)}\n`;
      else if (e.t === "spay") msg += `💸 ${name} — Paid to supplier · ${fmt(e.amount)}\n`;
    });
    msg += `\n`;
  }

  msg += `━━━ <b>STOCK</b> ━━━\n📦 Available: ${stock} kg\n`;
  return msg;
}

async function sendTelegramMessage(chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
  });
  return res.json();
}

// 1. Firebase Cloud Function for Daily 9 PM Report or Manual Trigger
exports.sendDailyReport = onRequest({ cors: true }, async (req, res) => {
  try {
    const db = await getLedgerData();
    if (!db) return res.status(404).send("No data found");
    const report = buildFullReport(db);
    const chatId = req.query.chatId || DEFAULT_CHAT_ID;
    await sendTelegramMessage(chatId, report);
    res.status(200).send("✅ Telegram report sent successfully via Firebase Cloud Function!");
  } catch (err) {
    console.error("Function error:", err);
    res.status(500).send(`Error: ${err.message}`);
  }
});

// 2. Firebase Cloud Function Webhook for Live Interactive Telegram Bot Commands
exports.telegramWebhook = onRequest({ cors: true }, async (req, res) => {
  try {
    const body = req.body;
    if (body && body.message) {
      const chatId = body.message.chat.id;
      const text = (body.message.text || "").trim().toLowerCase();

      if (text === "/report" || text === "/start") {
        const db = await getLedgerData();
        const report = buildFullReport(db);
        await sendTelegramMessage(chatId, report);
      } else if (text === "/stock") {
        const db = await getLedgerData();
        const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
        const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
        const stock = db.openingStock + buysQty - soldQty;
        await sendTelegramMessage(chatId, `📦 <b>STOCK REPORT</b>\nAvailable Stock: <b>${stock} kg</b>`);
      }
    }
    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook error:", err);
    res.status(500).send("Error");
  }
});
