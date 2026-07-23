require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const cron = require("node-cron");

/* ========== CONFIG ========== */
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";
const DB_URL = "https://assam-tea-leaf-default-rtdb.firebaseio.com";
const DB_KEY = "tea_ledger_v1";
const REPORT_HOUR = parseInt(process.env.DAILY_REPORT_HOUR || "21", 10);
const REPORT_MIN = parseInt(process.env.DAILY_REPORT_MINUTE || "0", 10);

if (!BOT_TOKEN) {
  console.error("❌ TELEGRAM_BOT_TOKEN is required. Get it from @BotFather on Telegram.");
  process.exit(1);
}

/* ========== TELEGRAM BOT ========== */
const bot = new TelegramBot(BOT_TOKEN, { polling: true });
console.log("🤖 Tea Ledger Bot is running...");

/* ========== HELPERS ========== */
const fmt = (n) => {
  const val = Math.round(n * 100) / 100;
  return "₹" + val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const todayStr = () => {
  // IST timezone
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const pad = (name, maxLen = 16) => {
  if (name.length >= maxLen) return name;
  return name + " " + ".".repeat(Math.max(0, maxLen - name.length - 1));
};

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

/* ========== FIREBASE REST API ========== */
async function getLedgerData() {
  const res = await fetch(`${DB_URL}/${DB_KEY}.json`);
  if (!res.ok) throw new Error(`Firebase error: ${res.status}`);
  const data = await res.json();
  if (!data) return null;

  // Normalize arrays (Firebase converts arrays to objects)
  data.entries = data.entries
    ? Array.isArray(data.entries) ? data.entries : Object.values(data.entries)
    : [];
  data.customers = data.customers
    ? Array.isArray(data.customers) ? data.customers : Object.values(data.customers)
    : [];
  data.suppliers = data.suppliers
    ? Array.isArray(data.suppliers) ? data.suppliers : Object.values(data.suppliers)
    : [];

  return data;
}

/* ========== CALCULATIONS ========== */
function calcDues(db) {
  const custDue = (c) =>
    (c.obal || 0) +
    db.entries.reduce((s, e) => {
      if (e.t === "sale" && e.cId === c.id) return s + e.amount - e.paid;
      if (e.t === "cpay" && e.cId === c.id) return s - e.amount;
      return s;
    }, 0);

  const suppDue = (s0) =>
    (s0.obal || 0) +
    db.entries.reduce((s, e) => {
      if (e.t === "buy" && e.sId === s0.id) return s + e.total - e.paid;
      if (e.t === "spay" && e.sId === s0.id) return s - e.amount;
      return s;
    }, 0);

  return { custDue, suppDue };
}

function calcStock(db) {
  const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
  const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
  return db.openingStock + buysQty - soldQty;
}

function calcTodayCollections(db) {
  const T = todayStr();
  let cash = 0;
  let online = 0;

  db.entries.forEach((e) => {
    if (e.date !== T) return;
    if (e.t === "sale" && e.mode === "Cash") cash += e.paid;
    if (e.t === "sale" && e.mode === "Online") online += e.paid;
    if (e.t === "cpay" && e.mode === "Cash") cash += e.amount;
    if (e.t === "cpay" && e.mode === "Online") online += e.amount;
  });

  return { cash, online, total: cash + online };
}

/* ========== MESSAGE BUILDERS ========== */
function sendSafe(chatId, text) {
  return bot.sendMessage(chatId, text, { parse_mode: "HTML" }).catch((err) => {
    console.error("HTML send error, falling back to plain text:", err.message);
    // Strip HTML tags for plain text fallback
    const plain = text.replace(/<[^>]+>/g, "");
    return bot.sendMessage(chatId, plain);
  });
}

function buildFullReport(db) {
  const { custDue, suppDue } = calcDues(db);
  const stock = calcStock(db);
  const collections = calcTodayCollections(db);

  let msg = `☕ <b>TEA LEDGER</b>\n`;
  msg += `📅 ${formatDate()}\n\n`;

  // --- Creditors (Suppliers) ---
  msg += `━━━ <b>CREDITORS (Suppliers)</b> ━━━\n`;
  let totalPayable = 0;
  db.suppliers
    .slice()
    .sort((a, b) => suppDue(b) - suppDue(a))
    .forEach((s) => {
      const due = suppDue(s);
      totalPayable += due;
      msg += `${pad(s.name)} ${fmt(due)}\n`;
    });
  msg += `📊 <b>Total Payable: ${fmt(totalPayable)}</b>\n\n`;

  // --- Debtors (Customers) ---
  msg += `━━━ <b>DEBTORS (Customers)</b> ━━━\n`;
  let totalOutstanding = 0;
  db.customers
    .slice()
    .sort((a, b) => custDue(b) - custDue(a))
    .forEach((c) => {
      const due = custDue(c);
      totalOutstanding += due;
      msg += `${pad(c.name)} ${fmt(due)}\n`;
    });
  msg += `📊 <b>Total Outstanding: ${fmt(totalOutstanding)}</b>\n\n`;

  // --- Today's Collections ---
  msg += `━━━ <b>TODAY'S COLLECTIONS</b> ━━━\n`;
  msg += `💵 Cash: ${fmt(collections.cash)}\n`;
  msg += `📱 Online: ${fmt(collections.online)}\n`;
  msg += `📊 <b>Total: ${fmt(collections.total)}</b>\n\n`;

  // --- Today's Entries ---
  const T = todayStr();
  const todaysEntries = db.entries.filter((e) => e.date === T);
  if (todaysEntries.length > 0) {
    msg += `━━━ <b>TODAY'S ENTRIES</b> ━━━\n`;
    todaysEntries.forEach((e) => {
      const name =
        e.t === "sale" || e.t === "cpay"
          ? db.customers.find((c) => c.id === e.cId)?.name || "—"
          : db.suppliers.find((s) => s.id === e.sId)?.name || "—";

      if (e.t === "sale") {
        const credit = e.amount - e.paid;
        msg += `🟢 ${name} — ${e.qty}kg @ ${fmt(e.rate)} · ${e.mode}`;
        if (credit > 0) msg += ` · ${fmt(credit)} credit`;
        msg += `\n`;
      } else if (e.t === "buy") {
        msg += `🔴 ${name} — Bought ${e.qty}kg @ ${fmt(e.rate)}`;
        if (e.total - e.paid > 0) msg += ` · ${fmt(e.total - e.paid)} unpaid`;
        msg += `\n`;
      } else if (e.t === "cpay") {
        msg += `💰 ${name} — Payment received · ${e.mode} · ${fmt(e.amount)}\n`;
      } else if (e.t === "spay") {
        msg += `💸 ${name} — Paid to supplier · ${fmt(e.amount)}\n`;
      }
    });
    msg += `\n`;
  }

  // --- Stock ---
  msg += `━━━ <b>STOCK</b> ━━━\n`;
  msg += `📦 Available: ${stock} kg\n`;

  return msg;
}

function buildTodayReport(db) {
  const T = todayStr();
  const collections = calcTodayCollections(db);
  const todaysEntries = db.entries.filter((e) => e.date === T);

  let msg = `☕ <b>TODAY'S SUMMARY</b>\n`;
  msg += `📅 ${formatDate()}\n\n`;

  if (todaysEntries.length === 0) {
    msg += `<i>No entries recorded today.</i>\n\n`;
  } else {
    msg += `━━━ <b>ENTRIES</b> ━━━\n`;
    todaysEntries.forEach((e) => {
      const name =
        e.t === "sale" || e.t === "cpay"
          ? db.customers.find((c) => c.id === e.cId)?.name || "—"
          : db.suppliers.find((s) => s.id === e.sId)?.name || "—";

      if (e.t === "sale") {
        msg += `🟢 ${name} — ${e.qty}kg @ ${fmt(e.rate)} = ${fmt(e.amount)} · ${e.mode}\n`;
      } else if (e.t === "buy") {
        msg += `🔴 ${name} — ${e.qty}kg @ ${fmt(e.rate)} = ${fmt(e.total)}\n`;
      } else if (e.t === "cpay") {
        msg += `💰 ${name} — ${fmt(e.amount)} received · ${e.mode}\n`;
      } else if (e.t === "spay") {
        msg += `💸 ${name} — ${fmt(e.amount)} paid\n`;
      }
    });
    msg += `\n`;
  }

  msg += `━━━ <b>COLLECTIONS</b> ━━━\n`;
  msg += `💵 Cash: ${fmt(collections.cash)}\n`;
  msg += `📱 Online: ${fmt(collections.online)}\n`;
  msg += `📊 <b>Total: ${fmt(collections.total)}</b>\n`;

  return msg;
}

function buildStockReport(db) {
  const stock = calcStock(db);
  const buys = db.entries.filter((e) => e.t === "buy");
  const sales = db.entries.filter((e) => e.t === "sale");
  const totalBought = buys.reduce((s, e) => s + e.qty, 0);
  const totalSold = sales.reduce((s, e) => s + e.qty, 0);

  let msg = `📦 <b>STOCK REPORT</b>\n`;
  msg += `📅 ${formatDate()}\n\n`;
  msg += `Opening Stock: ${db.openingStock} kg\n`;
  msg += `Total Purchased: +${totalBought} kg\n`;
  msg += `Total Sold: −${totalSold} kg\n`;
  msg += `━━━━━━━━━━━━━━━━━━\n`;
  msg += `<b>Available: ${stock} kg</b>\n`;

  return msg;
}

/* ========== BOT COMMANDS ========== */

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const welcome = `🙏 <b>Namaste! Tea Ledger Bot</b>\n\n` +
    `Your Chat ID: <code>${chatId}</code>\n\n` +
    `<b>Commands:</b>\n` +
    `/report — Full ledger summary\n` +
    `/today — Today's entries & collections\n` +
    `/stock — Current stock level\n\n` +
    `📬 Daily report scheduled at ${REPORT_HOUR > 12 ? REPORT_HOUR - 12 : REPORT_HOUR}:${String(REPORT_MIN).padStart(2, "0")} ${REPORT_HOUR >= 12 ? "PM" : "AM"} IST`;

  sendSafe(chatId, welcome);
});

bot.onText(/\/report/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    bot.sendChatAction(chatId, "typing");
    const db = await getLedgerData();
    if (!db) return sendSafe(chatId, "❌ No ledger data found in Firebase.");
    const report = buildFullReport(db);
    sendSafe(chatId, report);
  } catch (err) {
    console.error("Report error:", err);
    sendSafe(chatId, `❌ Error: ${err.message}`);
  }
});

bot.onText(/\/today/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    bot.sendChatAction(chatId, "typing");
    const db = await getLedgerData();
    if (!db) return sendSafe(chatId, "❌ No ledger data found in Firebase.");
    const report = buildTodayReport(db);
    sendSafe(chatId, report);
  } catch (err) {
    console.error("Today report error:", err);
    sendSafe(chatId, `❌ Error: ${err.message}`);
  }
});

bot.onText(/\/stock/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    bot.sendChatAction(chatId, "typing");
    const db = await getLedgerData();
    if (!db) return sendSafe(chatId, "❌ No ledger data found in Firebase.");
    const report = buildStockReport(db);
    sendSafe(chatId, report);
  } catch (err) {
    console.error("Stock report error:", err);
    sendSafe(chatId, `❌ Error: ${err.message}`);
  }
});

/* ========== DAILY SCHEDULED REPORT ========== */
// IST is UTC+5:30, convert to UTC for cron
const utcHour = (REPORT_HOUR - 5 - (REPORT_MIN < 30 ? 1 : 0) + 24) % 24;
const utcMin = (REPORT_MIN - 30 + 60) % 60;
const cronExpr = `${utcMin} ${utcHour} * * *`;

console.log(`📅 Daily report: ${REPORT_HOUR}:${String(REPORT_MIN).padStart(2, "0")} IST (cron: ${cronExpr} UTC)`);

cron.schedule(cronExpr, async () => {
  if (!CHAT_ID) {
    console.log("⚠️  No TELEGRAM_CHAT_ID set, skipping scheduled report.");
    return;
  }
  try {
    console.log("📬 Sending scheduled daily report...");
    const db = await getLedgerData();
    if (!db) return console.log("No data to report.");
    const report = buildFullReport(db);
    await bot.sendMessage(CHAT_ID, report, { parse_mode: "Markdown" });
    console.log("✅ Daily report sent!");
  } catch (err) {
    console.error("Scheduled report error:", err);
  }
});

/* ========== GRACEFUL SHUTDOWN ========== */
process.on("SIGINT", () => {
  console.log("\n👋 Bot shutting down...");
  bot.stopPolling();
  process.exit(0);
});
process.on("SIGTERM", () => {
  bot.stopPolling();
  process.exit(0);
});
