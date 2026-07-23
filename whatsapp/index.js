require("dotenv").config();
const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const cron = require("node-cron");

const DB_URL = "https://assam-tea-leaf-default-rtdb.firebaseio.com";
const DB_KEY = "tea_ledger_v1";

// My Phone Number (Format: 91XXXXXXXXXX@c.us)
const TARGET_PHONE = process.env.MY_PHONE_NUMBER ? `${process.env.MY_PHONE_NUMBER}@c.us` : null;

/* ========== HELPERS ========== */
const fmt = (n) => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const todayStr = () => {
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

/* ========== FIREBASE DATA ========== */
async function getLedgerData() {
  const res = await fetch(`${DB_URL}/${DB_KEY}.json`);
  if (!res.ok) throw new Error(`Firebase error: ${res.status}`);
  const data = await res.json();
  if (!data) return null;

  data.entries = data.entries ? (Array.isArray(data.entries) ? data.entries : Object.values(data.entries)) : [];
  data.customers = data.customers ? (Array.isArray(data.customers) ? data.customers : Object.values(data.customers)) : [];
  data.suppliers = data.suppliers ? (Array.isArray(data.suppliers) ? data.suppliers : Object.values(data.suppliers)) : [];

  return data;
}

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

/* ========== REPORT BUILDERS ========== */
function buildFullReport(db) {
  const { custDue, suppDue } = calcDues(db);
  const stock = calcStock(db);
  const collections = calcTodayCollections(db);

  let msg = `☕ *TEA LEDGER*\n`;
  msg += `📅 ${formatDate()}\n\n`;

  msg += `━━━ *CREDITORS (Suppliers)* ━━━\n`;
  let totalPayable = 0;
  db.suppliers
    .slice()
    .sort((a, b) => suppDue(b) - suppDue(a))
    .forEach((s) => {
      const due = suppDue(s);
      totalPayable += due;
      msg += `${pad(s.name)} ${fmt(due)}\n`;
    });
  msg += `📊 *Total Payable: ${fmt(totalPayable)}*\n\n`;

  msg += `━━━ *DEBTORS (Customers)* ━━━\n`;
  let totalOutstanding = 0;
  db.customers
    .slice()
    .sort((a, b) => custDue(b) - custDue(a))
    .forEach((c) => {
      const due = custDue(c);
      totalOutstanding += due;
      msg += `${pad(c.name)} ${fmt(due)}\n`;
    });
  msg += `📊 *Total Outstanding: ${fmt(totalOutstanding)}*\n\n`;

  msg += `━━━ *TODAY'S COLLECTIONS* ━━━\n`;
  msg += `💵 Cash: ${fmt(collections.cash)}\n`;
  msg += `📱 Online: ${fmt(collections.online)}\n`;
  msg += `📊 *Total: ${fmt(collections.total)}*\n\n`;

  const T = todayStr();
  const todaysEntries = db.entries.filter((e) => e.date === T);
  if (todaysEntries.length > 0) {
    msg += `━━━ *TODAY'S ENTRIES* ━━━\n`;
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

  msg += `━━━ *STOCK* ━━━\n`;
  msg += `📦 Available: ${stock} kg\n`;

  return msg;
}

/* ========== WHATSAPP CLIENT ========== */
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: "./.wwebjs_auth" }),
  puppeteer: {
    headless: true,
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

client.on("qr", (qr) => {
  console.log("\n==========================================");
  console.log("📲 SCAN THIS QR CODE WITH YOUR WHATSAPP:");
  console.log("WhatsApp -> Linked Devices -> Link a Device");
  console.log("==========================================\n");
  qrcode.generate(qr, { small: true });
});

client.on("ready", () => {
  console.log("\n✅ WhatsApp Bot is Ready and Connected!");
  console.log("Commands available on WhatsApp:");
  console.log(" Send '!report' or '!ledger' -> Full Summary");
  console.log(" Send '!today' -> Today's Collections");
  console.log(" Send '!stock' -> Current Stock");
});

client.on("message_create", async (msg) => {
  const text = msg.body.trim().toLowerCase();

  if (text === "!report" || text === "!ledger" || text === "!summary") {
    try {
      const db = await getLedgerData();
      if (!db) return msg.reply("❌ No ledger data found in Firebase.");
      const report = buildFullReport(db);
      await client.sendMessage(msg.from, report);
    } catch (err) {
      msg.reply(`❌ Error: ${err.message}`);
    }
  } else if (text === "!today") {
    try {
      const db = await getLedgerData();
      if (!db) return msg.reply("❌ No ledger data found in Firebase.");
      const collections = calcTodayCollections(db);
      const T = todayStr();
      const todaysEntries = db.entries.filter((e) => e.date === T);

      let report = `☕ *TODAY'S SUMMARY*\n📅 ${formatDate()}\n\n`;
      if (todaysEntries.length === 0) {
        report += `_No entries recorded today._\n\n`;
      } else {
        report += `━━━ *TODAY'S ENTRIES* ━━━\n`;
        todaysEntries.forEach((e) => {
          const name =
            e.t === "sale" || e.t === "cpay"
              ? db.customers.find((c) => c.id === e.cId)?.name || "—"
              : db.suppliers.find((s) => s.id === e.sId)?.name || "—";
          if (e.t === "sale") report += `🟢 ${name} — ${e.qty}kg @ ${fmt(e.rate)} = ${fmt(e.amount)} · ${e.mode}\n`;
          else if (e.t === "buy") report += `🔴 ${name} — ${e.qty}kg @ ${fmt(e.rate)} = ${fmt(e.total)}\n`;
          else if (e.t === "cpay") report += `💰 ${name} — ${fmt(e.amount)} received · ${e.mode}\n`;
          else if (e.t === "spay") report += `💸 ${name} — ${fmt(e.amount)} paid\n`;
        });
        report += `\n`;
      }
      report += `━━━ *COLLECTIONS* ━━━\n💵 Cash: ${fmt(collections.cash)}\n📱 Online: ${fmt(collections.online)}\n📊 *Total: ${fmt(collections.total)}*`;
      await client.sendMessage(msg.from, report);
    } catch (err) {
      msg.reply(`❌ Error: ${err.message}`);
    }
  } else if (text === "!stock") {
    try {
      const db = await getLedgerData();
      const stock = calcStock(db);
      await client.sendMessage(msg.from, `📦 *STOCK REPORT*\nAvailable Stock: *${stock} kg*`);
    } catch (err) {
      msg.reply(`❌ Error: ${err.message}`);
    }
  }
});

// Daily 9:00 PM IST Auto-Report
cron.schedule("30 15 * * *", async () => {
  if (!TARGET_PHONE) {
    console.log("⚠️ Set MY_PHONE_NUMBER in whatsapp/.env (e.g. 919876543210) for daily auto-reports.");
    return;
  }
  try {
    console.log("📬 Sending daily WhatsApp report...");
    const db = await getLedgerData();
    if (!db) return;
    const report = buildFullReport(db);
    await client.sendMessage(TARGET_PHONE, report);
    console.log("✅ Daily WhatsApp report sent!");
  } catch (err) {
    console.error("WhatsApp auto-report error:", err);
  }
});

client.initialize();
