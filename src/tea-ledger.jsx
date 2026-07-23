import { useState, useEffect, useRef } from "react";
import { ref, onValue, set } from "firebase/database";
import { rtdb } from "./firebase";

/* ================= TEA LEDGER =================
   A bahi-khata style business ledger for a small
   tea powder trading business.
   Data persists via window.storage (per-user).
================================================ */

const KEY = "tea_ledger_v1";

const seed = () => ({
  pin: "1234",
  openingStock: 20,
  customers: [
    { id: "c1", name: "Manju", obal: 1400 },
    { id: "c2", name: "Ashok", obal: 2800 },
    { id: "c3", name: "Upendra", obal: 16000 },
    { id: "c4", name: "Irani", obal: 3662 },
    { id: "c5", name: "Raju", obal: 3000 },
    { id: "c6", name: "Parvan", obal: 0 },
    { id: "c7", name: "Maurya", obal: 6200 },
    { id: "c8", name: "Chikanna KSM", obal: 0 },
    { id: "c9", name: "Brahma TM", obal: 1400 },
    { id: "c10", name: "Silver Line Bakery", obal: 1350 },
    { id: "c11", name: "Muli", obal: 0 },
    { id: "c12", name: "Venkatesh", obal: 300 },
    { id: "c13", name: "Sweet Land", obal: 0 },
    { id: "c14", name: "Amulya", obal: 0 },
    { id: "c15", name: "Prince", obal: 7800 },
    { id: "c16", name: "Pagala Customer", obal: 1120 },
    { id: "c17", name: "My Cafe (Hospital)", obal: 1120 },
    { id: "c18", name: "Mahesh", obal: 0 },
    { id: "c19", name: "Friends Bakes Rahil", obal: 0 },
    { id: "c20", name: "College Canteen", obal: 810 },
    { id: "c21", name: "Cafix CMR", obal: 0 },
  ],
  suppliers: [
    { id: "s1", name: "VT", obal: 0 },
    { id: "s2", name: "RT", obal: 1000 },
    { id: "s3", name: "ST", obal: 2000 },
  ],
  entries: [],
});

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmt = (n) =>
  "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtD = (iso) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
};

const padReport = (name, maxLen = 16) => {
  if (name.length >= maxLen) return name;
  return name + " " + ".".repeat(Math.max(0, maxLen - name.length - 1));
};

function generateTextReport(db) {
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

  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const d = new Date();
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  const dayName = dayNames[d.getDay()];
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const dateStr = `${day}-${month}-${year} · ${dayName} ${hours}:${mins} ${ampm}`;

  let msg = `☕ *TEA LEDGER*\n`;
  msg += `📅 ${dateStr}\n\n`;

  msg += `━━━ *CREDITORS (Suppliers)* ━━━\n`;
  let totalPayable = 0;
  db.suppliers
    .slice()
    .sort((a, b) => suppDue(b) - suppDue(a))
    .forEach((s) => {
      const due = suppDue(s);
      totalPayable += due;
      msg += `${padReport(s.name)} ${fmt(due)}\n`;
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
      msg += `${padReport(c.name)} ${fmt(due)}\n`;
    });
  msg += `📊 *Total Outstanding: ${fmt(totalOutstanding)}*\n\n`;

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

  msg += `━━━ *TODAY'S COLLECTIONS* ━━━\n`;
  msg += `💵 Cash: ${fmt(cash)}\n`;
  msg += `📱 Online: ${fmt(online)}\n`;
  msg += `📊 *Total: ${fmt(cash + online)}*\n\n`;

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

  const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
  const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
  const stock = db.openingStock + buysQty - soldQty;

  msg += `━━━ *STOCK* ━━━\n`;
  msg += `📦 Available: ${stock} kg`;

  return msg;
}
export default function TeaLedger() {
  const [db, setDb] = useState(null);
  const [tab, setTab] = useState("today");
  const [owner, setOwner] = useState(false);
  const [toast, setToast] = useState("");
  const [openParty, setOpenParty] = useState(null); // {kind:'c'|'s', id}
  const saveTimer = useRef(null);

  /* ---------- load & live sync ---------- */
  useEffect(() => {
    let unsub = () => {};
    try {
      const ledgerRef = ref(rtdb, KEY);
      unsub = onValue(ledgerRef, (snapshot) => {
        const val = snapshot.val();
        if (val) {
          // Firebase converts arrays to objects and drops empty arrays
          // Normalize them back to proper JS arrays
          val.entries = val.entries ? (Array.isArray(val.entries) ? val.entries : Object.values(val.entries)) : [];
          val.customers = val.customers ? (Array.isArray(val.customers) ? val.customers : Object.values(val.customers)) : [];
          val.suppliers = val.suppliers ? (Array.isArray(val.suppliers) ? val.suppliers : Object.values(val.suppliers)) : [];
          setDb(val);
        } else {
          // Initialize database with seed data if empty
          const initData = seed();
          set(ledgerRef, initData);
          setDb(initData);
        }
      }, (err) => {
        console.warn("Firebase sync error, falling back to local:", err);
        fallbackLocal();
      });
    } catch {
      fallbackLocal();
    }

    async function fallbackLocal() {
      try {
        const r = await window.storage?.get(KEY);
        setDb(r && r.value ? JSON.parse(r.value) : seed());
      } catch {
        setDb(seed());
      }
    }

    return () => unsub();
  }, []);

  const mutate = (fn) => {
    setDb((prev) => {
      const next = fn(structuredClone(prev));
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(async () => {
        try {
          const ledgerRef = ref(rtdb, KEY);
          await set(ledgerRef, next);
        } catch (e) {
          console.error("Save error:", e);
          try {
            await window.storage?.set(KEY, JSON.stringify(next));
          } catch {
            setToast("Could not save — check connection");
          }
        }
      }, 300);
      return next;
    });
  };

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2200);
  };

  if (!db)
    return (
      <div style={{ fontFamily: "system-ui", padding: 40, textAlign: "center", color: "#6b6257" }}>
        Opening the ledger…
      </div>
    );

  /* ---------- derived figures ---------- */
  const T = todayStr();
  const sales = db.entries.filter((e) => e.t === "sale");
  const buys = db.entries.filter((e) => e.t === "buy");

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

  const stock =
    db.openingStock + buys.reduce((s, e) => s + e.qty, 0) - sales.reduce((s, e) => s + e.qty, 0);

  const outstanding = db.customers.reduce((s, c) => s + custDue(c), 0);
  const payable = db.suppliers.reduce((s, x) => s + suppDue(x), 0);

  const moneyToday = (mode) =>
    db.entries.reduce((s, e) => {
      if (e.date !== T) return s;
      if (e.t === "sale" && e.mode === mode) return s + e.paid;
      if (e.t === "cpay" && e.mode === mode) return s + e.amount;
      return s;
    }, 0);

  const salesToday = sales.filter((e) => e.date === T).reduce((s, e) => s + e.amount, 0);
  const totBuyQty = buys.reduce((s, e) => s + e.qty, 0);
  const avgCost = totBuyQty > 0 ? buys.reduce((s, e) => s + e.total, 0) / totBuyQty : 0;
  const marginToday = sales
    .filter((e) => e.date === T)
    .reduce((s, e) => s + (e.amount - e.qty * avgCost), 0);

  const ctx = { db, mutate, flash, owner, custDue, suppDue, avgCost, setOpenParty };

  return (
    <div className="tl-root">
      <style>{css}</style>

      {/* header */}
      <header className="tl-head">
        <div>
          <div className="tl-brand">TEA LEDGER</div>
          <div className="tl-date">
            {new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long" })}
          </div>
        </div>
        <OwnerToggle db={db} owner={owner} setOwner={setOwner} flash={flash} />
      </header>

      <main className="tl-main">
        {openParty ? (
          <PartyLedger ctx={ctx} party={openParty} onBack={() => setOpenParty(null)} />
        ) : (
          <>
            {tab === "today" && (
              <Today
                ctx={ctx}
                figures={{ salesToday, cash: moneyToday("Cash"), online: moneyToday("Online"), outstanding, payable, stock, marginToday }}
              />
            )}
            {tab === "sale" && <SaleForm ctx={ctx} stock={stock} />}
            {tab === "parties" && <Parties ctx={ctx} />}
            {tab === "stock" && <StockTab ctx={ctx} stock={stock} />}
            {tab === "reports" && <Reports ctx={ctx} figures={{ outstanding, payable, avgCost }} />}
          </>
        )}
      </main>

      {toast && <div className="tl-toast">{toast}</div>}

      {/* bottom tabs */}
      <nav className="tl-tabs">
        {[
          ["today", "Today"],
          ["sale", "＋ Sale"],
          ["parties", "Parties"],
          ["stock", "Stock"],
          ["reports", "Reports"],
        ].map(([k, label]) => (
          <button
            key={k}
            className={"tl-tab" + (tab === k && !openParty ? " on" : "") + (k === "sale" ? " sale" : "")}
            onClick={() => {
              setOpenParty(null);
              setTab(k);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ---------------- owner mode ---------------- */
function OwnerToggle({ db, owner, setOwner, flash }) {
  const [ask, setAsk] = useState(false);
  const [pin, setPin] = useState("");
  if (owner)
    return (
      <button className="tl-lock on" onClick={() => setOwner(false)}>
        Owner ✓
      </button>
    );
  return (
    <div style={{ position: "relative" }}>
      <button className="tl-lock" onClick={() => setAsk(!ask)}>
        Staff mode
      </button>
      {ask && (
        <div className="tl-pinbox">
          <input
            type="password"
            inputMode="numeric"
            placeholder="Owner PIN"
            value={pin}
            autoFocus
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (pin === db.pin) {
                  setOwner(true);
                  setAsk(false);
                  setPin("");
                } else flash("Wrong PIN");
              }
            }}
          />
          <div className="tl-hint">Default PIN 1234 — change it in Reports</div>
        </div>
      )}
    </div>
  );
}

/* ---------------- today ---------------- */
function Today({ ctx, figures }) {
  const { owner, db, custDue } = ctx;
  const f = figures;
  const lowStock = f.stock < 5;
  const bigDues = db.customers.filter((c) => custDue(c) > 5000);
  const todaysEntries = db.entries.filter((e) => e.date === todayStr()).slice().reverse();

  return (
    <div>
      <div className="tl-hero">
        <div className="tl-hero-label">Today's sales</div>
        <div className="tl-hero-num">{fmt(f.salesToday)}</div>
        <div className="tl-hero-split">
          <span>Cash {fmt(f.cash)}</span>
          <span>Online {fmt(f.online)}</span>
        </div>
      </div>

      <div className="tl-cards">
        <Card label="Customers owe" value={fmt(f.outstanding)} tone="amber" />
        <Card label="We owe suppliers" value={fmt(f.payable)} tone="plain" />
        <Card label="Stock" value={`${f.stock} kg`} tone={lowStock ? "red" : "green"} />
        <Card
          label="Today's gross margin"
          value={owner ? fmt(f.marginToday) : "🔒 owner"}
          tone="plain"
          note={owner ? "sale − avg purchase cost; expenses not counted" : "unlock with PIN"}
        />
      </div>

      {(lowStock || bigDues.length > 0) && (
        <div className="tl-alerts">
          {lowStock && <div className="tl-alert red">Stock below 5 kg — time to purchase</div>}
          {bigDues.map((c) => (
            <div key={c.id} className="tl-alert amber">
              {c.name} owes {fmt(custDue(c))}
            </div>
          ))}
        </div>
      )}

      <h3 className="tl-h3">Today's entries</h3>
      {todaysEntries.length === 0 ? (
        <div className="tl-empty">No entries yet. Add the first sale from the ＋ Sale tab.</div>
      ) : (
        <div className="tl-ledger">
          {todaysEntries.map((e) => (
            <EntryRow key={e.id} e={e} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

function Card({ label, value, tone, note }) {
  return (
    <div className={"tl-card " + tone}>
      <div className="tl-card-label">{label}</div>
      <div className="tl-card-val">{value}</div>
      {note && <div className="tl-card-note">{note}</div>}
    </div>
  );
}

function EntryRow({ e, ctx }) {
  const { db, mutate, owner, flash } = ctx;
  const name =
    e.t === "sale" || e.t === "cpay"
      ? db.customers.find((c) => c.id === e.cId)?.name || "—"
      : db.suppliers.find((s) => s.id === e.sId)?.name || "—";
  const desc =
    e.t === "sale"
      ? `Sold ${e.qty} kg @ ${fmt(e.rate)} · ${e.mode}${e.amount - e.paid > 0 ? ` · ${fmt(e.amount - e.paid)} credit` : ""}`
      : e.t === "buy"
      ? `Bought ${e.qty} kg @ ${fmt(e.rate)}${e.total - e.paid > 0 ? ` · ${fmt(e.total - e.paid)} unpaid` : " · paid"}`
      : e.t === "cpay"
      ? `Payment received · ${e.mode}`
      : `Paid to supplier`;
  const amt = e.t === "sale" ? e.amount : e.t === "buy" ? e.total : e.amount;
  return (
    <div className="tl-row">
      <div className="tl-row-main">
        <div className="tl-row-name">{name}</div>
        <div className="tl-row-desc">{desc}</div>
      </div>
      <div className={"tl-row-amt " + (e.t === "buy" || e.t === "spay" ? "out" : "in")}>
        {e.t === "buy" || e.t === "spay" ? "−" : "+"}
        {fmt(amt)}
      </div>
      {owner && (
        <button
          className="tl-del"
          onClick={() => {
            mutate((d) => {
              d.entries = d.entries.filter((x) => x.id !== e.id);
              return d;
            });
            flash("Entry deleted");
          }}
        >
          ✕
        </button>
      )}
    </div>
  );
}

/* ---------------- sale entry ---------------- */
function SaleForm({ ctx, stock }) {
  const { db, mutate, flash } = ctx;
  const [cId, setCId] = useState("");
  const [newName, setNewName] = useState("");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [mode, setMode] = useState("Cash");
  const [paidPart, setPaidPart] = useState("");

  const amount = (parseFloat(qty) || 0) * (parseFloat(rate) || 0);

  const submit = () => {
    let customer = cId;
    if (cId === "__new") {
      const n = newName.trim();
      if (!n) return flash("Enter the new customer's name");
      customer = uid();
      mutate((d) => {
        d.customers.push({ id: customer, name: n, obal: 0 });
        return d;
      });
    }
    if (!customer) return flash("Choose a customer");
    const q = parseFloat(qty), r = parseFloat(rate);
    if (!q || q <= 0 || !r || r <= 0) return flash("Enter quantity and price per kg");
    const amt = q * r;
    const paid = mode === "Credit" ? Math.min(parseFloat(paidPart) || 0, amt) : amt;
    mutate((d) => {
      d.entries.push({
        id: uid(), t: "sale", date: todayStr(), cId: customer,
        qty: q, rate: r, amount: amt, paid,
        mode: mode === "Credit" && paid > 0 ? "Cash" : mode === "Credit" ? "Credit" : mode,
      });
      return d;
    });
    setQty(""); setRate(""); setPaidPart(""); setNewName(""); setCId("");
    flash(`Sale saved — ${fmt(amt)}`);
  };

  return (
    <div className="tl-form">
      <h3 className="tl-h3">New sale</h3>
      <div className="tl-stockline">
        In stock: <b>{stock} kg</b>
      </div>

      <label className="tl-lab">Customer</label>
      <select className="tl-in" value={cId} onChange={(e) => setCId(e.target.value)}>
        <option value="">— choose —</option>
        {db.customers.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
        <option value="__new">＋ New customer…</option>
      </select>
      {cId === "__new" && (
        <input className="tl-in" placeholder="Customer name" value={newName} onChange={(e) => setNewName(e.target.value)} />
      )}

      <div className="tl-two">
        <div>
          <label className="tl-lab">Quantity (kg)</label>
          <input className="tl-in" type="number" inputMode="decimal" min="0" step="0.25" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label className="tl-lab">Price / kg</label>
          <input className="tl-in" type="number" inputMode="decimal" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
        </div>
      </div>

      <div className="tl-amount">Amount: <b>{fmt(amount)}</b></div>

      <label className="tl-lab">Payment</label>
      <div className="tl-seg">
        {["Cash", "Online", "Credit"].map((m) => (
          <button key={m} className={"tl-seg-btn" + (mode === m ? " on" : "")} onClick={() => setMode(m)}>
            {m}
          </button>
        ))}
      </div>
      {mode === "Credit" && (
        <>
          <label className="tl-lab">Paid now (cash, if any)</label>
          <input className="tl-in" type="number" inputMode="decimal" min="0" placeholder="0" value={paidPart} onChange={(e) => setPaidPart(e.target.value)} />
          <div className="tl-hint">Balance {fmt(Math.max(amount - (parseFloat(paidPart) || 0), 0))} goes to the customer's due.</div>
        </>
      )}

      <button className="tl-primary" onClick={submit}>Save sale</button>
    </div>
  );
}

/* ---------------- parties ---------------- */
function Parties({ ctx }) {
  const { db, custDue, suppDue, setOpenParty, mutate, flash, owner } = ctx;
  const [kind, setKind] = useState("c");
  const [adding, setAdding] = useState(false);
  const [nm, setNm] = useState("");
  const [ob, setOb] = useState("");

  const list = kind === "c" ? db.customers : db.suppliers;
  const due = kind === "c" ? custDue : suppDue;
  const total = list.reduce((s, p) => s + due(p), 0);

  return (
    <div>
      <div className="tl-seg" style={{ marginBottom: 12 }}>
        <button className={"tl-seg-btn" + (kind === "c" ? " on" : "")} onClick={() => setKind("c")}>Customers</button>
        <button className={"tl-seg-btn" + (kind === "s" ? " on" : "")} onClick={() => setKind("s")}>Suppliers</button>
      </div>

      <div className="tl-totline">
        {kind === "c" ? "Total outstanding" : "Total payable"}: <b>{fmt(total)}</b>
      </div>

      <div className="tl-ledger">
        {list
          .slice()
          .sort((a, b) => due(b) - due(a))
          .map((p) => (
            <button key={p.id} className="tl-row link" onClick={() => setOpenParty({ kind, id: p.id })}>
              <div className="tl-row-name">{p.name}</div>
              <div className={"tl-row-amt " + (due(p) > 0 ? "amber" : "green")}>{fmt(due(p))}</div>
            </button>
          ))}
      </div>

      {adding ? (
        <div className="tl-form" style={{ marginTop: 12 }}>
          <input className="tl-in" placeholder={kind === "c" ? "Customer name" : "Supplier name"} value={nm} onChange={(e) => setNm(e.target.value)} />
          <input className="tl-in" type="number" inputMode="decimal" placeholder="Opening balance (optional)" value={ob} onChange={(e) => setOb(e.target.value)} />
          <button
            className="tl-primary"
            onClick={() => {
              if (!nm.trim()) return flash("Enter a name");
              mutate((d) => {
                d[kind === "c" ? "customers" : "suppliers"].push({ id: uid(), name: nm.trim(), obal: parseFloat(ob) || 0 });
                return d;
              });
              setNm(""); setOb(""); setAdding(false);
              flash("Added");
            }}
          >
            Add
          </button>
        </div>
      ) : (
        <button className="tl-secondary" onClick={() => setAdding(true)}>
          ＋ Add {kind === "c" ? "customer" : "supplier"}
        </button>
      )}
    </div>
  );
}

/* ---------------- party ledger ---------------- */
function PartyLedger({ ctx, party, onBack }) {
  const { db, custDue, suppDue, mutate, flash, owner } = ctx;
  const isC = party.kind === "c";
  const p = (isC ? db.customers : db.suppliers).find((x) => x.id === party.id);
  const [amt, setAmt] = useState("");
  const [mode, setMode] = useState("Cash");
  if (!p) return null;
  const due = isC ? custDue(p) : suppDue(p);
  const rows = db.entries
    .filter((e) => (isC ? e.cId === p.id : e.sId === p.id))
    .slice()
    .reverse();

  const receive = () => {
    const a = parseFloat(amt);
    if (!a || a <= 0) return flash("Enter an amount");
    mutate((d) => {
      d.entries.push(
        isC
          ? { id: uid(), t: "cpay", date: todayStr(), cId: p.id, amount: a, mode }
          : { id: uid(), t: "spay", date: todayStr(), sId: p.id, amount: a }
      );
      return d;
    });
    setAmt("");
    flash(isC ? "Payment recorded" : "Supplier payment recorded");
  };

  return (
    <div>
      <button className="tl-back" onClick={onBack}>← Back</button>
      <div className="tl-party-head">
        <div className="tl-party-name">{p.name}</div>
        <div className={"tl-party-due " + (due > 0 ? "amber" : "green")}>
          {isC ? "Owes" : "We owe"} {fmt(due)}
        </div>
      </div>

      <div className="tl-form">
        <label className="tl-lab">{isC ? "Receive payment" : "Pay supplier"}</label>
        <div className="tl-two">
          <input className="tl-in" type="number" inputMode="decimal" min="0" placeholder="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} />
          {isC ? (
            <select className="tl-in" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option>Cash</option>
              <option>Online</option>
            </select>
          ) : (
            <div />
          )}
        </div>
        <button className="tl-primary" onClick={receive}>Save payment</button>
      </div>

      <h3 className="tl-h3">History</h3>
      {(p.obal || 0) !== 0 && (
        <div className="tl-row">
          <div className="tl-row-main"><div className="tl-row-desc">Opening balance</div></div>
          <div className="tl-row-amt amber">{fmt(p.obal)}</div>
        </div>
      )}
      {rows.length === 0 && (p.obal || 0) === 0 ? (
        <div className="tl-empty">No transactions yet.</div>
      ) : (
        <div className="tl-ledger">
          {rows.map((e) => (
            <div key={e.id} className="tl-row">
              <div className="tl-row-main">
                <div className="tl-row-name">{fmtD(e.date)}</div>
                <div className="tl-row-desc">
                  {e.t === "sale" && `Tea ${e.qty} kg @ ${fmt(e.rate)} · paid ${fmt(e.paid)}`}
                  {e.t === "cpay" && `Payment received · ${e.mode}`}
                  {e.t === "buy" && `Purchased ${e.qty} kg @ ${fmt(e.rate)} · paid ${fmt(e.paid)}`}
                  {e.t === "spay" && `Payment made`}
                </div>
              </div>
              <div className={"tl-row-amt " + ((e.t === "sale" && e.amount > e.paid) || (e.t === "buy" && e.total > e.paid) ? "amber" : "green")}>
                {e.t === "sale" ? fmt(e.amount - e.paid) + " due" : e.t === "buy" ? fmt(e.total - e.paid) + " due" : "−" + fmt(e.amount)}
              </div>
              {owner && (
                <button
                  className="tl-del"
                  onClick={() => {
                    mutate((d) => {
                      d.entries = d.entries.filter((x) => x.id !== e.id);
                      return d;
                    });
                    flash("Entry deleted");
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- stock & purchase ---------------- */
function StockTab({ ctx, stock }) {
  const { db, mutate, flash, owner } = ctx;
  const [sId, setSId] = useState("");
  const [newS, setNewS] = useState("");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [paid, setPaid] = useState(true);
  const buysQty = db.entries.filter((e) => e.t === "buy").reduce((s, e) => s + e.qty, 0);
  const soldQty = db.entries.filter((e) => e.t === "sale").reduce((s, e) => s + e.qty, 0);
  const total = (parseFloat(qty) || 0) * (parseFloat(rate) || 0);

  const submit = () => {
    let supplier = sId;
    if (sId === "__new") {
      const n = newS.trim();
      if (!n) return flash("Enter the new supplier's name");
      supplier = uid();
      mutate((d) => { d.suppliers.push({ id: supplier, name: n, obal: 0 }); return d; });
    }
    if (!supplier) return flash("Choose a supplier");
    const q = parseFloat(qty), r = parseFloat(rate);
    if (!q || q <= 0 || !r || r <= 0) return flash("Enter quantity and rate");
    const tot = q * r;
    mutate((d) => {
      d.entries.push({ id: uid(), t: "buy", date: todayStr(), sId: supplier, qty: q, rate: r, total: tot, paid: paid ? tot : 0 });
      return d;
    });
    setQty(""); setRate(""); setSId(""); setNewS("");
    flash(`Purchase saved — +${q} kg`);
  };

  return (
    <div>
      <h3 className="tl-h3">Stock (tea powder)</h3>
      <div className="tl-stockgrid">
        <div><span>Opening</span><b>{db.openingStock} kg</b></div>
        <div><span>Purchased</span><b>+{buysQty} kg</b></div>
        <div><span>Sold</span><b>−{soldQty} kg</b></div>
        <div className="cur"><span>Current</span><b>{stock} kg</b></div>
      </div>
      {owner && (
        <div className="tl-hint" style={{ marginBottom: 14 }}>
          Owner: adjust opening stock —{" "}
          <input
            className="tl-in tiny"
            type="number"
            value={db.openingStock}
            onChange={(e) => mutate((d) => { d.openingStock = parseFloat(e.target.value) || 0; return d; })}
          />{" "}
          kg
        </div>
      )}

      <div className="tl-form">
        <h3 className="tl-h3">New purchase</h3>
        <label className="tl-lab">Supplier</label>
        <select className="tl-in" value={sId} onChange={(e) => setSId(e.target.value)}>
          <option value="">— choose —</option>
          {db.suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
          <option value="__new">＋ New supplier…</option>
        </select>
        {sId === "__new" && (
          <input className="tl-in" placeholder="Supplier name" value={newS} onChange={(e) => setNewS(e.target.value)} />
        )}
        <div className="tl-two">
          <div>
            <label className="tl-lab">Quantity (kg)</label>
            <input className="tl-in" type="number" inputMode="decimal" min="0" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div>
            <label className="tl-lab">Rate / kg</label>
            <input className="tl-in" type="number" inputMode="decimal" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
        </div>
        <div className="tl-amount">Total: <b>{fmt(total)}</b></div>
        <label className="tl-lab">Paid?</label>
        <div className="tl-seg">
          <button className={"tl-seg-btn" + (paid ? " on" : "")} onClick={() => setPaid(true)}>Paid</button>
          <button className={"tl-seg-btn" + (!paid ? " on" : "")} onClick={() => setPaid(false)}>On credit</button>
        </div>
        <button className="tl-primary" onClick={submit}>Save purchase</button>
      </div>
    </div>
  );
}

/* ---------------- reports ---------------- */
function Reports({ ctx, figures }) {
  const { db, owner, mutate, flash } = ctx;
  const [newPin, setNewPin] = useState("");
  const [showPreview, setShowPreview] = useState(false);

  // last 7 days
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const tot = db.entries.filter((e) => e.t === "sale" && e.date === iso).reduce((s, e) => s + e.amount, 0);
    days.push({ iso, label: d.toLocaleDateString("en-IN", { weekday: "short" }), tot });
  }
  const max = Math.max(...days.map((d) => d.tot), 1);
  const month = todayStr().slice(0, 7);
  const monthSales = db.entries.filter((e) => e.t === "sale" && e.date.startsWith(month));
  const monthTotal = monthSales.reduce((s, e) => s + e.amount, 0);
  const monthQty = monthSales.reduce((s, e) => s + e.qty, 0);
  const monthMargin = monthSales.reduce((s, e) => s + (e.amount - e.qty * figures.avgCost), 0);

  const copyTextReport = () => {
    const text = generateTextReport(db);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => flash("Report text copied to clipboard!"),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  };

  const fallbackCopy = (text) => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
      flash("Report text copied to clipboard!");
    } catch {
      flash("Failed to copy report text");
    }
    document.body.removeChild(textarea);
  };

  const downloadTextReport = () => {
    const text = generateTextReport(db);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tea-ledger-report-${todayStr()}.txt`;
    a.click();
    flash("Text report downloaded!");
  };

  const backup = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tea-ledger-backup-${todayStr()}.json`;
    a.click();
    flash("JSON backup downloaded!");
  };

  return (
    <div>
      <h3 className="tl-h3">Last 7 days — sales</h3>
      <div className="tl-bars">
        {days.map((d) => (
          <div key={d.iso} className="tl-bar-col">
            <div className="tl-bar-val">{d.tot > 0 ? "₹" + Math.round(d.tot / 100) / 10 + "k" : ""}</div>
            <div className="tl-bar" style={{ height: Math.max((d.tot / max) * 90, 3) + "px" }} />
            <div className="tl-bar-lab">{d.label}</div>
          </div>
        ))}
      </div>

      <h3 className="tl-h3">This month</h3>
      <div className="tl-cards">
        <Card label="Sales" value={fmt(monthTotal)} tone="plain" />
        <Card label="Tea sold" value={`${monthQty} kg`} tone="plain" />
        <Card label="Customers owe" value={fmt(figures.outstanding)} tone="amber" />
        <Card
          label="Gross margin"
          value={owner ? fmt(monthMargin) : "🔒 owner"}
          tone="plain"
          note={owner ? `avg cost ${fmt(figures.avgCost)}/kg · expenses not counted` : undefined}
        />
      </div>

      <h3 className="tl-h3" style={{ marginTop: 24 }}>Export & Share Ledger</h3>
      <div className="tl-form">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <button className="tl-primary" style={{ marginTop: 0 }} onClick={copyTextReport}>
            📋 Copy Text Report
          </button>
          <button className="tl-secondary" style={{ marginTop: 0 }} onClick={downloadTextReport}>
            📄 Save Text (.txt)
          </button>
        </div>
        <button className="tl-secondary" style={{ marginTop: 8, width: "100%" }} onClick={backup}>
          💾 Download Backup (JSON)
        </button>

        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            style={{
              background: "none",
              border: "none",
              color: "var(--amber)",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              padding: 0
            }}
            onClick={() => setShowPreview(!showPreview)}
          >
            {showPreview ? "▲ Hide report preview" : "▼ Show report preview"}
          </button>
          {showPreview && (
            <textarea
              readOnly
              className="tl-in"
              rows={16}
              style={{
                marginTop: 8,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                fontSize: 12,
                whiteSpace: "pre",
                background: "#FFFBF2",
                lineHeight: 1.4
              }}
              value={generateTextReport(db)}
            />
          )}
        </div>
      </div>

      {owner && (
        <div className="tl-form" style={{ marginTop: 16 }}>
          <h3 className="tl-h3">Owner tools</h3>
          <label className="tl-lab" style={{ marginTop: 4 }}>Change owner PIN</label>
          <div className="tl-two">
            <input className="tl-in" type="password" inputMode="numeric" placeholder="New PIN" value={newPin} onChange={(e) => setNewPin(e.target.value)} />
            <button
              className="tl-primary"
              style={{ marginTop: 0 }}
              onClick={() => {
                if (newPin.trim().length < 4) return flash("PIN needs at least 4 digits");
                mutate((d) => { d.pin = newPin.trim(); return d; });
                setNewPin("");
                flash("PIN changed");
              }}
            >
              Update
            </button>
          </div>
          <div className="tl-hint" style={{ marginTop: 10 }}>
            Note: the PIN hides profit and delete buttons from staff on this screen, but it is not bank-grade security. Keep backups.
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- styles ---------------- */
const css = `
.tl-root{
  --red:#7E1F2B; --red-dk:#5E1620; --ink:#2A2420; --paper:#FBF8F1;
  --line:#E6DCC8; --amber:#A05E0B; --green:#1E6B45; --mut:#8A8072;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  background:var(--paper); color:var(--ink);
  max-width:520px; margin:0 auto; min-height:100dvh; width:100%;
  display:flex; flex-direction:column;
  overflow-x:hidden; box-sizing:border-box;
}
.tl-head{
  background:var(--red); color:#F6E9DA; padding:14px 16px 12px;
  display:flex; justify-content:space-between; align-items:center;
  border-bottom:3px double #C9A45C;
}
.tl-brand{ font-family: Georgia, 'Times New Roman', serif; font-weight:700; letter-spacing:3px; font-size:17px; }
.tl-date{ font-size:11.5px; opacity:.85; margin-top:2px; }
.tl-lock{ background:transparent; border:1px solid #C9A45C; color:#F6E9DA; border-radius:20px; padding:5px 12px; font-size:12px; cursor:pointer; }
.tl-lock.on{ background:#C9A45C; color:var(--red-dk); font-weight:700; }
.tl-pinbox{ position:absolute; right:0; top:36px; background:#fff; border:1px solid var(--line); border-radius:8px; padding:10px; box-shadow:0 6px 20px rgba(0,0,0,.15); z-index:20; width:170px; }
.tl-pinbox input{ width:100%; padding:8px; border:1px solid var(--line); border-radius:6px; font-size:14px; }
.tl-main{ flex:1; padding:16px 14px 90px; overflow-x:hidden; }
.tl-hero{
  background:#fff; border:1px solid var(--line); border-top:4px solid var(--red);
  border-radius:10px; padding:16px; text-align:center; margin-bottom:12px;
}
.tl-hero-label{ font-size:11px; letter-spacing:2px; text-transform:uppercase; color:var(--mut); }
.tl-hero-num{ font-family:Georgia, serif; font-size:38px; font-weight:700; color:var(--red-dk); font-variant-numeric:tabular-nums; margin:4px 0 6px; }
.tl-hero-split{ display:flex; justify-content:center; gap:18px; font-size:13px; color:var(--ink); }
.tl-hero-split span{ background:var(--paper); border:1px solid var(--line); padding:3px 10px; border-radius:14px; }
.tl-cards{ display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px; }
.tl-card{ background:#fff; border:1px solid var(--line); border-radius:10px; padding:10px 12px; }
.tl-card-label{ font-size:11px; color:var(--mut); }
.tl-card-val{ font-size:18px; font-weight:700; font-variant-numeric:tabular-nums; margin-top:2px; }
.tl-card-note{ font-size:10px; color:var(--mut); margin-top:3px; }
.tl-card.amber .tl-card-val{ color:var(--amber); }
.tl-card.green .tl-card-val{ color:var(--green); }
.tl-card.red .tl-card-val{ color:var(--red); }
.tl-alerts{ margin-bottom:12px; display:flex; flex-direction:column; gap:6px; }
.tl-alert{ font-size:12.5px; padding:8px 12px; border-radius:8px; border:1px solid; }
.tl-alert.red{ background:#FBEBEC; border-color:#E4B7BB; color:var(--red-dk); }
.tl-alert.amber{ background:#FBF3E4; border-color:#E7D2A8; color:var(--amber); }
.tl-h3{ font-family:Georgia, serif; font-size:15px; margin:14px 0 8px; color:var(--red-dk); }
.tl-ledger{ background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
.tl-row{ display:flex; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid var(--line); width:100%; text-align:left; background:#fff; box-sizing:border-box; overflow:hidden; }
.tl-row:last-child{ border-bottom:none; }
.tl-row.link{ cursor:pointer; border-left:3px solid transparent; }
.tl-row.link:hover, .tl-row.link:focus-visible{ border-left-color:var(--red); background:var(--paper); outline:none; }
.tl-row-main{ flex:1; min-width:0; }
.tl-row-name{ font-weight:600; font-size:14px; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.tl-row-desc{ font-size:12px; color:var(--mut); margin-top:1px; }
.tl-row-amt{ font-weight:700; font-variant-numeric:tabular-nums; font-size:14px; white-space:nowrap; flex-shrink:0; }
.tl-row-amt.in{ color:var(--green); } .tl-row-amt.out{ color:var(--red); }
.tl-row-amt.amber{ color:var(--amber); } .tl-row-amt.green{ color:var(--green); }
.tl-del{ border:none; background:#FBEBEC; color:var(--red); border-radius:6px; width:26px; height:26px; cursor:pointer; flex-shrink:0; }
.tl-empty{ background:#fff; border:1px dashed var(--line); border-radius:10px; padding:20px; text-align:center; color:var(--mut); font-size:13px; }
.tl-form{ background:#fff; border:1px solid var(--line); border-radius:10px; padding:14px; }
.tl-lab{ display:block; font-size:11px; letter-spacing:1px; text-transform:uppercase; color:var(--mut); margin:10px 0 4px; }
.tl-in{ width:100%; padding:11px 12px; border:1px solid var(--line); border-radius:8px; font-size:15px; background:var(--paper); box-sizing:border-box; }
.tl-in:focus{ outline:2px solid var(--red); outline-offset:1px; }
.tl-in.tiny{ width:80px; padding:5px 8px; display:inline-block; }
.tl-two{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.tl-amount{ margin:12px 0 2px; font-size:15px; }
.tl-amount b{ font-family:Georgia, serif; font-size:20px; color:var(--red-dk); }
.tl-seg{ display:flex; border:1px solid var(--line); border-radius:8px; overflow:hidden; }
.tl-seg-btn{ flex:1; padding:10px 0; background:#fff; border:none; font-size:13.5px; cursor:pointer; color:var(--ink); border-right:1px solid var(--line); }
.tl-seg-btn:last-child{ border-right:none; }
.tl-seg-btn.on{ background:var(--red); color:#F6E9DA; font-weight:700; }
.tl-primary{ width:100%; margin-top:14px; padding:13px; background:var(--red); color:#F6E9DA; border:none; border-radius:8px; font-size:15px; font-weight:700; cursor:pointer; letter-spacing:.5px; }
.tl-primary:hover{ background:var(--red-dk); }
.tl-secondary{ width:100%; margin-top:12px; padding:11px; background:#fff; color:var(--red); border:1.5px dashed var(--red); border-radius:8px; font-size:14px; font-weight:600; cursor:pointer; }
.tl-hint{ font-size:11.5px; color:var(--mut); margin-top:6px; }
.tl-stockline{ font-size:13px; color:var(--mut); margin-bottom:4px; }
.tl-totline{ font-size:13.5px; margin-bottom:8px; color:var(--ink); }
.tl-back{ background:none; border:none; color:var(--red); font-size:14px; cursor:pointer; padding:0; margin-bottom:10px; font-weight:600; }
.tl-party-head{ display:flex; justify-content:space-between; align-items:baseline; margin-bottom:12px; }
.tl-party-name{ font-family:Georgia, serif; font-size:22px; font-weight:700; color:var(--red-dk); }
.tl-party-due{ font-weight:700; font-variant-numeric:tabular-nums; }
.tl-party-due.amber{ color:var(--amber); } .tl-party-due.green{ color:var(--green); }
.tl-stockgrid{ display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:10px; }
.tl-stockgrid > div{ background:#fff; border:1px solid var(--line); border-radius:10px; padding:10px 6px; text-align:center; }
.tl-stockgrid span{ display:block; font-size:10.5px; color:var(--mut); }
.tl-stockgrid b{ font-size:15px; font-variant-numeric:tabular-nums; }
.tl-stockgrid .cur{ border-color:var(--red); border-width:2px; }
.tl-stockgrid .cur b{ color:var(--red-dk); }
.tl-bars{ display:flex; align-items:flex-end; gap:8px; background:#fff; border:1px solid var(--line); border-radius:10px; padding:14px 12px 10px; height:150px; }
.tl-bar-col{ flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; }
.tl-bar{ width:100%; max-width:34px; background:var(--red); border-radius:4px 4px 0 0; }
.tl-bar-lab{ font-size:10.5px; color:var(--mut); margin-top:5px; }
.tl-bar-val{ font-size:9.5px; color:var(--mut); margin-bottom:3px; font-variant-numeric:tabular-nums; }
.tl-toast{ position:fixed; bottom:76px; left:50%; transform:translateX(-50%); background:var(--ink); color:#fff; padding:9px 18px; border-radius:20px; font-size:13px; z-index:50; box-shadow:0 4px 14px rgba(0,0,0,.3); }
.tl-tabs{ position:fixed; bottom:0; left:0; right:0; max-width:520px; margin:0 auto; display:flex; background:#fff; border-top:2px solid var(--red); z-index:40; }
.tl-tab{ flex:1; padding:12px 0 14px; border:none; background:#fff; font-size:12.5px; color:var(--mut); cursor:pointer; font-weight:600; }
.tl-tab.on{ color:var(--red-dk); border-top:3px solid var(--red); margin-top:-2px; background:var(--paper); }
.tl-tab.sale{ color:var(--red); font-weight:800; }
@media (prefers-reduced-motion: reduce){ *{ transition:none !important; } }
`;
