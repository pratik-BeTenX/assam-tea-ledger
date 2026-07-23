require("dotenv").config();

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const DB_URL = "https://assam-tea-leaf-default-rtdb.firebaseio.com";
const DB_KEY = "tea_ledger_v1";

if (!BOT_TOKEN || !CHAT_ID) {
  console.error("❌ Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
  process.exit(1);
}

const fmt = (n) => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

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

function todayStr() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function run() {
  console.log("Fetching ledger data from Firebase...");
  const res = await fetch(`${DB_URL}/${DB_KEY}.json`);
  if (!res.ok) throw new Error(`Firebase error: ${res.status}`);
  const db = await res.json();
  if (!db) {
    console.error("No data found");
    return;
  }

  db.entries = db.entries ? (Array.isArray(db.entries) ? db.entries : Object.values(db.entries)) : [];
  db.customers = db.customers ? (Array.isArray(db.customers) ? db.customers : Object.values(db.customers)) : [];
  db.suppliers = db.suppliers ? (Array.isArray(db.suppliers) ? db.suppliers : Object.values(db.suppliers)) : [];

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

  const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
  const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
  const stock = db.openingStock + buysQty - soldQty;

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

  let msg = `☕ <b>TEA LEDGER</b>\n`;
  msg += `📅 ${formatDate()}\n\n`;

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

  msg += `━━━ <b>TODAY'S COLLECTIONS</b> ━━━\n`;
  msg += `💵 Cash: ${fmt(cash)}\n`;
  msg += `📱 Online: ${fmt(online)}\n`;
  msg += `📊 <b>Total: ${fmt(cash + online)}</b>\n\n`;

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

  msg += `━━━ <b>STOCK</b> ━━━\n`;
  msg += `📦 Available: ${stock} kg\n`;

  console.log("Sending message to Telegram...");
  const tgRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text: msg,
      parse_mode: "HTML",
    }),
  });

  const tgData = await tgRes.json();
  if (!tgData.ok) {
    console.error("Telegram API error:", tgData);
  } else {
    console.log("✅ Daily report sent successfully to Telegram!");
  }

  // --- WHATSAPP DISPATCH (CallMeBot Free API) ---
  const waPhone = process.env.WHATSAPP_PHONE;
  const waApiKey = process.env.WHATSAPP_API_KEY;

  if (waPhone && waApiKey) {
    console.log("Sending message to WhatsApp...");
    // Format plain text for WhatsApp
    const waText = msg.replace(/<b>/g, "*").replace(/<\/b>/g, "*").replace(/<i>/g, "_").replace(/<\/i>/g, "_");
    const waUrl = `https://api.callmebot.com/whatsapp.php?phone=${waPhone}&text=${encodeURIComponent(waText)}&apikey=${waApiKey}`;
    
    try {
      const waRes = await fetch(waUrl);
      if (waRes.ok) {
        console.log("✅ Daily report sent successfully to WhatsApp!");
      } else {
        console.error("WhatsApp CallMeBot error:", waRes.status);
      }
    } catch (err) {
      console.error("WhatsApp dispatch error:", err.message);
    }
  } else {
    console.log("ℹ️ Skipping WhatsApp dispatch (WHATSAPP_PHONE or WHATSAPP_API_KEY not set).");
  }
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
