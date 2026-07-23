// Push real ledger data to Firebase
const DB_URL = "https://assam-tea-leaf-default-rtdb.firebaseio.com";
const DB_KEY = "tea_ledger_v1";

const data = {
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
};

async function push() {
  console.log("Pushing data to Firebase...");
  const res = await fetch(`${DB_URL}/${DB_KEY}.json`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    console.error("Failed:", res.status, await res.text());
    process.exit(1);
  }
  console.log("✅ Data pushed successfully!");
  console.log(`   ${data.customers.length} customers`);
  console.log(`   ${data.suppliers.length} suppliers`);
  console.log(`   Stock: ${data.openingStock} kg`);
  
  // Verify
  const check = await fetch(`${DB_URL}/${DB_KEY}/customers.json`);
  const custs = await check.json();
  const count = Array.isArray(custs) ? custs.length : Object.keys(custs).length;
  console.log(`   Verified: ${count} customers in Firebase`);
}

push();
