import Database from "@tauri-apps/plugin-sql";

// ============ SHOP INFO - Card se ============
export const SHOP = {
  name: "IMPORTED Mobile Center",
  owner: "Roohul Amin",
  phone: "0302-8338389",
  address: "Shop No. B10 Basement, Haji Abdul Sattar Plaza, Mardan Road, Shewa Adda Chowk, Swabi",
};

// ✅ WUSOOL REASON - NAYA - Customer ne paisa kis cheez ka diya?
export const WUSOOL_REASONS = [
  { value: "phone", label: "📱 Phone - Qist / Udhar" },
  { value: "accessories", label: "🎧 Accessories" },
  { value: "purana_udhar", label: "📒 Udhar - Khata" },
  { value: "cash_udhar", label: "💸 Cash Udhar Diya" }, // ✅ NAYA
  { value: "other", label: "📝 Other" },
] as const;
export type WusoolReason = (typeof WUSOOL_REASONS)[number]["value"];

export function wusoolReasonLabel(reason?: string): string {
  const found = WUSOOL_REASONS.find((r) => r.value === (reason || "").trim());
  if (found) return found.label;
  if (!reason?.trim()) return "📒 Reason nahi likha tha";
  return reason;
}

export const CASH_UDHAR_REASONS = [
  { value: "phone", label: "📱 Phone lena hai" },
  { value: "business", label: "🏪 Business / Dukan ke liye" },
  { value: "ghar", label: "🏠 Ghar kharcha / Rashan" },
  { value: "medical", label: "🏥 Bimari / Hospital" },
  { value: "shadi", label: "💍 Shadi / Function" },
  { value: "other", label: "📝 Other" },
] as const;
export type CashUdharReason = (typeof CASH_UDHAR_REASONS)[number]["value"];

export function cashUdharReasonLabel(reason?: string): string {
  const found = CASH_UDHAR_REASONS.find((r) => r.value === (reason || "").trim());
  if (found) return found.label;
  if (!reason?.trim()) return "📝 Reason nahi likha tha";
  return reason;
}

export interface Product {
  id: number;
  name: string;
  price: number;
  cost: number;
  barcode: string;
  imei: string; // IMEI 1 - SIM 1
  imei2?: string; // ✅ IMEI 2 - SIM 2 / Dual SIM
  stock: number;
  category?: string; // iPhone / Samsung / Vivo / Oppo
  company?: string;
  condition?: string; // New / Used / Kit / PTA / Non-PTA
  warranty_days?: number;
  base_unit?: string; // pcs hi rahega Mobile me
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  cnic: string;
  address: string;
  guarantor_name: string;
  guarantor_phone: string;
  total_udhar: number;
}

export interface Sale {
  id: number;
  total: number;
  cash: number;
  change_amt: number;
  customer_id: number | null;
  type: string;
  created_at: string;
  profit?: number;
  imei?: string;
  imei2?: string;
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id?: number;
  product_name: string;
  qty: number;
  price: number;
  cost?: number;
  unit_label?: string;
  unit_factor?: number;
  imei?: string;
  imei2?: string;
}

export interface KhataEntry {
  id: number;
  customer_id: number;
  amount: number;
  note: string;
  type: string; // udhar / qist / paid / advance
  reason?: string; // ✅ NAYA - phone / accessories / purana_udhar / other
  created_at: string;
}

// ✅ QIST TYPE - NAYA
export interface Installment {
  id: number;
  customer_id: number;
  customer_name: string;
  phone_model: string;
  imei: string;
  imei2?: string;
  total_price: number;
  advance: number;
  remaining: number;
  qist_amount: number;
  total_qists: number;
  paid_qists: number;
  next_due_date: string;
  status: string; // active / clear / late
  created_at: string;
}

// ✅ MERA QARZ TYPE - NAYA
export interface MyDebt {
  id: number;
  person_name: string;
  phone: string;
  type: string; // supplier / dost
  reason: string;
  total_amount: number;
  paid_amount: number;
  remaining: number;
  due_date: string;
  status: string; // pending / clear
  created_at: string;
}

export function nowLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function escapeLike(q: string) {
  return q.replace(/[\\%_]/g, (c) => "\\" + c);
}

export function generateCustomBarcode(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, "0");
  return `IMC-${ts}${rand}`.slice(0, 14);
}

export function normalizeBarcode(b: string): string {
  return (b || "").trim().toUpperCase().replace(/[\s-]/g, "");
}

export async function ensureBarcode(productId: number, barcode: string): Promise<string> {
  return withWrite(async () => {
    const db = await getDb();
    const code = normalizeBarcode(barcode);
    if (!code) return "";
    await db.execute("UPDATE products SET barcode = $1 WHERE id = $2", [code, productId]);
    return code;
  });
}

let dbPromise: Promise<Database> | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();
export function withWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run: Promise<T> = writeQueue.then(() => fn(), () => fn());
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

export async function getDb(): Promise<Database> {
  if (!dbPromise) dbPromise = initDb();
  return dbPromise;
}

async function initDb(): Promise<Database> {
  const db = await Database.load("sqlite:imported-mobile-center.db");
  await db.execute(`PRAGMA journal_mode = WAL`);
  await db.execute(`PRAGMA synchronous = NORMAL`);
  await db.execute(`PRAGMA busy_timeout = 5000`);
  await db.execute(`PRAGMA cache_size = -64000`);
  await db.execute(`PRAGMA foreign_keys = ON`);
  await db.execute(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT, price REAL, cost REAL, barcode TEXT, imei TEXT DEFAULT '', imei2 TEXT DEFAULT '', stock REAL,
    category TEXT DEFAULT 'iPhone', company TEXT DEFAULT '',
    condition TEXT DEFAULT 'Used', warranty_days INTEGER DEFAULT 0,
    base_unit TEXT DEFAULT 'pcs'
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT, phone TEXT, cnic TEXT DEFAULT '', address TEXT DEFAULT '',
    guarantor_name TEXT DEFAULT '', guarantor_phone TEXT DEFAULT '',
    total_udhar REAL DEFAULT 0
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    total REAL, cash REAL, change_amt REAL,
    customer_id INTEGER, type TEXT DEFAULT 'cash',
    profit REAL DEFAULT 0, imei TEXT DEFAULT '', imei2 TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER, product_id INTEGER, product_name TEXT, qty REAL, price REAL, cost REAL DEFAULT 0,
    unit_label TEXT DEFAULT 'pcs', unit_factor REAL DEFAULT 1, imei TEXT DEFAULT '', imei2 TEXT DEFAULT ''
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS khata (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER, amount REAL, note TEXT,
    type TEXT, reason TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  // ✅ QIST TABLE - NAYA
  await db.execute(`CREATE TABLE IF NOT EXISTS installments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER, customer_name TEXT, phone_model TEXT, imei TEXT, imei2 TEXT DEFAULT '',
    total_price REAL, advance REAL, remaining REAL,
    qist_amount REAL, total_qists INTEGER, paid_qists INTEGER DEFAULT 0,
    next_due_date TEXT, status TEXT DEFAULT 'active',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  // ✅ MERA QARZ TABLE - NAYA
  await db.execute(`CREATE TABLE IF NOT EXISTS my_debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_name TEXT, phone TEXT, type TEXT DEFAULT 'supplier',
    reason TEXT, total_amount REAL, paid_amount REAL DEFAULT 0,
    remaining REAL, due_date TEXT, status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER, amount REAL, note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  await db.execute(`CREATE TABLE IF NOT EXISTS product_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER,
    product_name TEXT DEFAULT '',
    type TEXT NOT NULL,
    qty REAL NOT NULL,
    stock_after REAL NOT NULL,
    price REAL DEFAULT 0,
    cost REAL DEFAULT 0,
    party_name TEXT DEFAULT '',
    bill_no TEXT DEFAULT '',
    source TEXT DEFAULT '',
    note TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  async function addColumnIfMissing(table: string, column: string, def: string) {
    try {
      const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${table})`);
      const exists = cols.some((c) => c.name === column);
      if (!exists) await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
    } catch { /* ignore */ }
  }

  await addColumnIfMissing("sales", "created_at", "TEXT DEFAULT CURRENT_TIMESTAMP");
  await addColumnIfMissing("sales", "cash", "REAL DEFAULT 0");
  await addColumnIfMissing("sales", "change_amt", "REAL DEFAULT 0");
  await addColumnIfMissing("sales", "customer_id", "INTEGER");
  await addColumnIfMissing("sales", "type", "TEXT DEFAULT 'cash'");
  await addColumnIfMissing("sales", "total", "REAL DEFAULT 0");
  await addColumnIfMissing("sales", "profit", "REAL DEFAULT 0");
  await addColumnIfMissing("sales", "imei", "TEXT DEFAULT ''");
  await addColumnIfMissing("sales", "imei2", "TEXT DEFAULT ''");
  await addColumnIfMissing("customers", "total_udhar", "REAL DEFAULT 0");
  await addColumnIfMissing("customers", "phone", "TEXT");
  await addColumnIfMissing("customers", "cnic", "TEXT DEFAULT ''");
  await addColumnIfMissing("customers", "address", "TEXT DEFAULT ''");
  await addColumnIfMissing("customers", "guarantor_name", "TEXT DEFAULT ''");
  await addColumnIfMissing("customers", "guarantor_phone", "TEXT DEFAULT ''");
  await addColumnIfMissing("khata", "created_at", "TEXT DEFAULT CURRENT_TIMESTAMP");
  await addColumnIfMissing("khata", "note", "TEXT DEFAULT ''");
  await addColumnIfMissing("khata", "type", "TEXT DEFAULT 'udhar'");
  await addColumnIfMissing("khata", "reason", "TEXT DEFAULT ''");
  await addColumnIfMissing("products", "category", "TEXT DEFAULT 'iPhone'");
  await addColumnIfMissing("products", "company", "TEXT DEFAULT ''");
  await addColumnIfMissing("products", "base_unit", "TEXT DEFAULT 'pcs'");
  await addColumnIfMissing("products", "imei", "TEXT DEFAULT ''");
  await addColumnIfMissing("products", "imei2", "TEXT DEFAULT ''");
  await addColumnIfMissing("products", "condition", "TEXT DEFAULT 'Used'");
  await addColumnIfMissing("products", "warranty_days", "INTEGER DEFAULT 0");
  await addColumnIfMissing("sale_items", "product_id", "INTEGER");
  await addColumnIfMissing("sale_items", "cost", "REAL DEFAULT 0");
  await addColumnIfMissing("sale_items", "unit_label", "TEXT DEFAULT 'pcs'");
  await addColumnIfMissing("sale_items", "unit_factor", "REAL DEFAULT 1");
  await addColumnIfMissing("sale_items", "imei", "TEXT DEFAULT ''");
  await addColumnIfMissing("sale_items", "imei2", "TEXT DEFAULT ''");
  await addColumnIfMissing("installments", "imei2", "TEXT DEFAULT ''");

  // ✅ Purane General wale ek dafa me iPhone ho jayenge — data safe rahega
  await db.execute(`UPDATE products SET category='iPhone' WHERE category='General' OR category='' OR category IS NULL`).catch(()=>{});

  await db.execute(`CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_products_imei ON products(imei)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_products_imei2 ON products(imei2)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_products_category ON products(category)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_khata_customer ON khata(customer_id)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_khata_reason ON khata(reason)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone)`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_install_customer ON installments(customer_id)`);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode_unique ON products(barcode) WHERE barcode IS NOT NULL AND barcode != ''`);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_movements_product ON product_movements(product_id)`);
await db.execute(`CREATE INDEX IF NOT EXISTS idx_movements_created ON product_movements(created_at)`);

// ✅ BACKFILL - Sirf 1 dafa chalega jab table khaali ho
const movCount = await db.select<{ c: number }[]>(`SELECT COUNT(*) as c FROM product_movements`);
if ((movCount[0]?.c ?? 0) === 0) {
  // 1. Purane OUT - sale_items se
  await db.execute(`
    INSERT INTO product_movements (product_id, product_name, type, qty, stock_after, price, cost, party_name, bill_no, source, note, created_at)
    SELECT si.product_id, si.product_name, 'OUT', si.qty, 0, si.price, si.cost, COALESCE(c.name,''), CAST(si.sale_id AS TEXT),
      CASE WHEN s.type='qist' THEN 'Qist Sale' ELSE 'POS Sale' END, 'Old data - Backfill',
      COALESCE(s.created_at, CURRENT_TIMESTAMP)
    FROM sale_items si
    LEFT JOIN sales s ON s.id = si.sale_id
    LEFT JOIN customers c ON c.id = s.customer_id
    WHERE si.product_id IS NOT NULL
  `).catch(()=>{});
  // 2. Current Stock - Opening Stock
  await db.execute(`
    INSERT INTO product_movements (product_id, product_name, type, qty, stock_after, price, cost, source, note, created_at)
    SELECT id, name, 'IN', stock, stock, price, cost, 'Opening Stock', 'Backfill - Current stock', CURRENT_TIMESTAMP
    FROM products WHERE stock > 0
  `).catch(()=>{});
}
  return db;
}

export async function bulkImportProducts(
  rows: { name: string; price: number; cost: number; barcode: string; stock: number; category?: string; company?: string; base_unit?: string; imei?: string; imei2?: string; condition?: string; warranty_days?: number }[]
) {
  return withWrite(async () => {
    const db = await getDb();
    for (const r of rows) {
      if (!r.name?.trim()) continue;
      const code = normalizeBarcode(r.barcode || "");
      const cat = r.category || "iPhone";
      const unit = r.base_unit || "pcs";
      const newStock = r.stock || 0;

      // ✅ Pehle purana stock lo - warna diff pata nahi chalega
      let oldStock = 0;
      let oldId: number | null = null;
      if (code) {
        const old = await db.select<{ id: number; stock: number }[]>("SELECT id, stock FROM products WHERE REPLACE(UPPER(barcode), '-', '') = $1 LIMIT 1", [code]);
        if (old.length > 0) { oldId = old[0].id; oldStock = old[0].stock ?? 0; }
      }

      await db.execute(
        `INSERT INTO products (name, price, cost, barcode, imei, imei2, stock, category, company, condition, warranty_days, base_unit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT(barcode) WHERE barcode != '' DO UPDATE SET
           name=excluded.name, price=excluded.price, cost=excluded.cost, imei=excluded.imei, imei2=excluded.imei2,
           stock=excluded.stock, category=excluded.category, company=excluded.company, condition=excluded.condition, warranty_days=excluded.warranty_days, base_unit=excluded.base_unit`,
        [r.name.trim(), r.price || 0, r.cost || 0, code, r.imei || "", r.imei2 || "", newStock, cat, r.company || "", r.condition || "Used", r.warranty_days || 0, unit]
      );

      let pid = oldId;
      if (!pid && code) {
        const got = await db.select<{ id: number }[]>("SELECT id FROM products WHERE REPLACE(UPPER(barcode), '-', '') = $1 LIMIT 1", [code]);
        pid = got[0]?.id ?? null;
      }
      if (!pid && !code) {
        // Barcode khaali hai to naam se dhoondo
        const got2 = await db.select<{ id: number }[]>("SELECT id FROM products WHERE LOWER(name) = LOWER($1) ORDER BY id DESC LIMIT 1", [r.name.trim()]);
        pid = got2[0]?.id ?? null;
      }
      if (pid) {
      const diff = newStock - oldStock;
      if (oldId === null && newStock > 0) {
        await logMovement(db, {
          product_id: pid, product_name: r.name.trim(), type: 'IN',
          qty: newStock, stock_after: newStock,
          price: r.price || 0, cost: r.cost || 0,
          source: 'Bulk Import', note: 'Bulk import - New product'
        });
      } else if (diff !== 0) {
        await logMovement(db, {
          product_id: pid, product_name: r.name.trim(),
          type: diff > 0 ? 'IN' : 'OUT',
          qty: Math.abs(diff), stock_after: newStock,
          price: r.price || 0, cost: r.cost || 0,
          source: 'Bulk Import', note: 'Bulk import - Stock updated'
        });
      }
    }
    }
  });
}

export async function searchProductsFast(q: string, limit = 100): Promise<Product[]> {
  const db = await getDb();
  const term = q.trim();
  if (!term) return db.select<Product[]>("SELECT * FROM products ORDER BY id DESC LIMIT $1", [limit]);
  const code = normalizeBarcode(term);

  // 1. Exact Barcode
  const exact = await db.select<Product[]>("SELECT * FROM products WHERE REPLACE(UPPER(barcode), '-', '') = $1 LIMIT 1", [code]);
  if (exact.length > 0) return exact;

  // 2. IMEI 1 / IMEI 2
  const byImei = await db.select<Product[]>("SELECT * FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 1", [term]);
  if (byImei.length > 0) return byImei;

  // 3. Barcode Prefix
  if (/^[0-9A-Z-]+$/.test(code)) {
    const prefix = await db.select<Product[]>(
      "SELECT * FROM products WHERE REPLACE(UPPER(barcode), '-', '') LIKE $1 ESCAPE '\\' LIMIT $2",
      [`${escapeLike(code)}%`, limit]
    );
    if (prefix.length > 0) return prefix;
  }

  // ✅ FIX — Space / Dash Ignore: "iphone18" bhi "iPhone 18" ko dhoondega
  const nospace = term.replace(/[\s-]+/g, "").toLowerCase();
  const like = `%${escapeLike(term)}%`;
  const likeNoSpace = `%${escapeLike(nospace)}%`;

  const rows = await db.select<Product[]>(
    `SELECT * FROM products
     WHERE name LIKE $1 ESCAPE '\\'
        OR category LIKE $2 ESCAPE '\\'
        OR imei LIKE $3 ESCAPE '\\'
        OR imei2 LIKE $3 ESCAPE '\\'
        OR REPLACE(REPLACE(LOWER(name), ' ', ''), '-', '') LIKE $4 ESCAPE '\\'
        OR REPLACE(REPLACE(LOWER(category), ' ', ''), '-', '') LIKE $4 ESCAPE '\\'
     ORDER BY name LIMIT $5`,
    [like, like, like, likeNoSpace, limit]
  );
  if (rows.length > 0) return rows;

  // ✅ EXTRA — Multi word: "iphone 18" -> iphone + 18
  const words = term.split(/[\s-]+/).filter(Boolean);
  if (words.length > 1) {
    const conds = words.map((_, i) => `REPLACE(REPLACE(LOWER(name), ' ', ''), '-', '') LIKE $${i + 1} ESCAPE '\\'`).join(" AND ");
    const params = words.map((w) => `%${escapeLike(w.toLowerCase())}%`);
    const byWords = await db.select<Product[]>(
      `SELECT * FROM products WHERE ${conds} ORDER BY name LIMIT $${words.length + 1}`,
      [...params, limit]
    );
    if (byWords.length > 0) return byWords;
  }
  return rows;
}

export async function saveSaleAtomic(args: {
  items: { product_id: number; product_name: string; qty: number; price: number; cost: number; unit_label?: string; unit_factor?: number; imei?: string; imei2?: string }[];
  total: number; cash: number; change_amt: number;
  customer_id: number | null; type: string; profit: number;
  khataAmount?: number; khataNote?: string; khataReason?: string; imei?: string; imei2?: string;
}): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    for (const it of args.items) {
      const row = await db.select<{ stock: number }[]>("SELECT stock FROM products WHERE id=$1", [it.product_id]);
      if ((row[0]?.stock ?? 0) < it.qty) throw new Error(`Stock kam hai: ${it.product_name}`);
    }
    const res = await db.execute(
      "INSERT INTO sales (total, cash, change_amt, customer_id, type, profit, imei, imei2, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [args.total, args.cash, args.change_amt, args.customer_id, args.type, args.profit, args.imei || args.items[0]?.imei || "", args.imei2 || args.items[0]?.imei2 || "", nowLocal()]
    );
    const saleId = Number(res.lastInsertId ?? 0);
    if (!saleId) throw new Error("Sale insert failed");
    // ✅ Party naam 1 dafa lo
let partyName = '';
if (args.customer_id) {
  const c = await db.select<{ name: string }[]>("SELECT name FROM customers WHERE id=$1", [args.customer_id]);
  partyName = c[0]?.name ?? '';
}
for (const it of args.items) {
  await db.execute(
    "INSERT INTO sale_items (sale_id, product_id, product_name, qty, price, cost, unit_label, unit_factor, imei, imei2) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [saleId, it.product_id, it.product_name, it.qty, it.price, it.cost, it.unit_label || "pcs", 1, it.imei || "", it.imei2 || ""]
  );
  const upd = await db.execute("UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1", [it.qty, it.product_id]);
  if ((upd.rowsAffected ?? 1) === 0) throw new Error(`Stock kam hai: ${it.product_name}`);
  // ✅ HISTORY - OUT
  const after = await db.select<{ stock: number }[]>("SELECT stock FROM products WHERE id=$1", [it.product_id]);
  await logMovement(db, {
    product_id: it.product_id, product_name: it.product_name, type: 'OUT',
    qty: it.qty, stock_after: after[0]?.stock ?? 0, price: it.price, cost: it.cost,
    party_name: partyName, bill_no: String(saleId),
    source: args.type === 'udhar' ? 'Udhar Sale' : args.type === 'qist' ? 'Qist Sale' : 'POS Sale',
    note: `Bill #${saleId}`
  });
}
        // ✅ FIX — Khata me poora Total Udhar + Advance Paid — Net = Baqi
    if (args.type === "udhar" && args.customer_id) {
      const advance = Math.max(0, Math.min(args.cash || 0, args.total));
      const remaining = Math.max(0, args.total - advance);
      // 1. Udhar — POORA Total, sirf Baqi nahi
      if (args.total > 0) {
        await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar',$4,$5)", [args.customer_id, args.total, args.khataNote || "", args.khataReason || "", nowLocal()]);
      }
      // 2. Advance — Wusool me
      if (advance > 0) {
        await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'paid',$4,$5)", [args.customer_id, advance, `Advance - POS Sale #${saleId}`, args.khataReason || "phone", nowLocal()]);
      }
      // 3. Lena Hai me sirf Baqi
      await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [remaining, args.customer_id]);
    }
    return saleId;
  });
}

// ✅ NAYA — Cash vs Udhar split — Today / Month / Year
export async function getCashVsUdharSale(period: "today" | "month" | "year"): Promise<{ cash: number; udhar: number; total: number }> {
  const db = await getDb();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  let from = "";
  if (period === "today") from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  else if (period === "month") from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  else from = `${now.getFullYear()}-01-01`;
  const rows = await db.select<{ cash: number; udhar: number; total: number }[]>(
    `SELECT
      COALESCE(SUM(CASE WHEN type = 'cash' THEN total ELSE COALESCE(cash,0) END),0) as cash,
      COALESCE(SUM(CASE WHEN type IN ('udhar','qist') THEN total - COALESCE(cash,0) ELSE 0 END),0) as udhar,
      COALESCE(SUM(total),0) as total
     FROM sales WHERE date(created_at) >= date($1)`,
    [from]
  );
  return { cash: rows[0]?.cash ?? 0, udhar: rows[0]?.udhar ?? 0, total: rows[0]?.total ?? 0 };
}

export async function getDashboardStats() {
  const db = await getDb();
  const prodCount = await db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM products");
  const stockVal = await db.select<{ v: number }[]>("SELECT COALESCE(SUM(price * stock), 0) as v FROM products");
  const today = await db.select<{ s: number; p: number; b: number }[]>(
    "SELECT COALESCE(SUM(total),0) as s, COALESCE(SUM(profit),0) as p, COUNT(*) as b FROM sales WHERE date(created_at) = date('now','localtime')"
  );
  const low = await db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM products WHERE stock <= 5");
  const udhar = await db.select<{ u: number }[]>("SELECT COALESCE(SUM(total_udhar),0) as u FROM customers");
  // ✅ NAYA — 6 naye cards ke liye, purane fields waisi hi
  const todaySplit = await getCashVsUdharSale("today");
  const monthSplit = await getCashVsUdharSale("month");
  const yearSplit = await getCashVsUdharSale("year");
  return {
    products: prodCount[0]?.c ?? 0,
    stockValue: stockVal[0]?.v ?? 0,
    todaySale: today[0]?.s ?? 0,
    todayProfit: today[0]?.p ?? 0,
    todayBills: today[0]?.b ?? 0,
    lowStock: low[0]?.c ?? 0,
    udhar: udhar[0]?.u ?? 0,
    // ✅ NAYA
    todayCashSale: todaySplit.cash,
    todayUdharSale: todaySplit.udhar,
    monthCashSale: monthSplit.cash,
    monthUdharSale: monthSplit.udhar,
    yearCashSale: yearSplit.cash,
    yearUdharSale: yearSplit.udhar,
  };
}

// ✅ MOBILE DASHBOARD - Lena vs Dena
export async function getMobileDashboard() {
  const db = await getDb();
  const lena = await db.select<{ u: number }[]>("SELECT COALESCE(SUM(total_udhar),0) as u FROM customers");
  const dena = await db.select<{ u: number }[]>("SELECT COALESCE(SUM(remaining),0) as u FROM my_debts WHERE status='pending'");
  const todayQist = await db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM installments WHERE status='active' AND date(next_due_date) = date('now','localtime')");
  const lateQist = await db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM installments WHERE status='active' AND date(next_due_date) < date('now','localtime')");
  const todaySale = await db.select<{ s: number }[]>("SELECT COALESCE(SUM(total),0) as s FROM sales WHERE date(created_at) = date('now','localtime')");
  return {
    lenaHai: lena[0]?.u ?? 0,
    denaHai: dena[0]?.u ?? 0,
    asalBachat: (lena[0]?.u ?? 0) - (dena[0]?.u ?? 0),
    todayQistDue: todayQist[0]?.c ?? 0,
    lateQist: lateQist[0]?.c ?? 0,
    todaySale: todaySale[0]?.s ?? 0,
  };
}

// ✅ Dashboard — Phone vs Accessories Sale, period ke hisaab se — Aaj / Hafta / Mahina / Saal
export async function getPhoneVsAccessoriesSale(period: "today" | "week" | "month" | "year"): Promise<{
  phone: { sale: number; profit: number; bills: number; qty: number };
  accessories: { sale: number; profit: number; bills: number; qty: number };
}> {
  const db = await getDb();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  let from = "";
  if (period === "today") {
    from = todayStr;
  } else if (period === "week") {
    const d = new Date(now); d.setDate(d.getDate() - 6);
    from = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  } else if (period === "month") {
    from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  } else {
    from = `${now.getFullYear()}-01-01`;
  }
  const rows = await db.select<{ is_acc: number; total: number; profit: number; qty: number; bills: number }[]>(
    `SELECT
      CASE WHEN LOWER(COALESCE(p.category,'')) = 'accessories' THEN 1 ELSE 0 END as is_acc,
      COALESCE(SUM(si.qty * si.price),0) as total,
      COALESCE(SUM(si.qty * (si.price - si.cost)),0) as profit,
      COALESCE(SUM(si.qty),0) as qty,
      COUNT(DISTINCT si.sale_id) as bills
     FROM sale_items si
     LEFT JOIN sales s ON s.id = si.sale_id
     LEFT JOIN products p ON p.id = si.product_id
     WHERE date(s.created_at) >= date($1)
     GROUP BY is_acc`,
    [from]
  );
  const empty = { sale: 0, profit: 0, bills: 0, qty: 0 };
  const phone = { ...empty };
  const accessories = { ...empty };
  for (const r of rows) {
    const target = r.is_acc === 1 ? accessories : phone;
    target.sale = r.total; target.profit = r.profit; target.qty = r.qty; target.bills = r.bills;
  }
  return { phone, accessories };
}

function normalizePhone(p: string) {
  let s = (p || "").replace(/[\s-]/g, "");
  if (s.startsWith("+92")) s = "0" + s.slice(3);
  if (s.startsWith("92") && s.length === 12) s = "0" + s.slice(2);
  return s;
}

async function findOrCreateCustomerInternal(db: Database, name: string, phone = "", extra: Partial<Customer> = {}): Promise<number> {
  const clean = name.trim();
  const cleanPhone = normalizePhone(phone);
  if (cleanPhone) {
    const all = await db.select<Customer[]>("SELECT * FROM customers");
    const byPhone = all.find((c) => normalizePhone(c.phone || "") === cleanPhone);
    if (byPhone) {
      if ((extra.cnic || extra.address || extra.guarantor_name) && (!byPhone.cnic || !byPhone.address)) {
        await db.execute("UPDATE customers SET cnic=$1, address=$2, guarantor_name=$3, guarantor_phone=$4 WHERE id=$5",
          [extra.cnic || byPhone.cnic || "", extra.address || byPhone.address || "", extra.guarantor_name || byPhone.guarantor_name || "", extra.guarantor_phone || byPhone.guarantor_phone || "", byPhone.id]);
      }
      return byPhone.id;
    }
  }
  const found = await db.select<Customer[]>("SELECT * FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1", [clean]);
  if (found.length > 0) {
    if (cleanPhone && !found[0].phone) {
      await db.execute("UPDATE customers SET phone = $1 WHERE id = $2", [cleanPhone, found[0].id]);
    }
    return found[0].id;
  }
  const res = await db.execute("INSERT INTO customers (name, phone, cnic, address, guarantor_name, guarantor_phone, total_udhar) VALUES ($1,$2,$3,$4,$5,$6,0)", [clean, cleanPhone, extra.cnic || "", extra.address || "", extra.guarantor_name || "", extra.guarantor_phone || ""]);
  return Number(res.lastInsertId ?? 0);
}

export async function getOrCreateCustomer(name: string, phone = "", extra: Partial<Customer> = {}): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    return findOrCreateCustomerInternal(db, name, phone, extra);
  });
}

// ✅ NAYA — Aur Udhar: Isi customer ko dobara Udhar do — ID se, Naam/Phone se nahi
export async function addMoreUdharToCustomer(customerId: number, amount: number, note: string, date?: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    if (!customerId) throw new Error("Customer nahi mila");
    if (!amount || amount <= 0) throw new Error("Udhar ki rakam likho — e.g. 50000");
    const cust = await db.select<{ id: number }[]>("SELECT id FROM customers WHERE id=$1", [customerId]);
    if (cust.length === 0) throw new Error("Customer nahi mila — dobara Khata kholo");
    await db.execute(
      "INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar','purana_udhar',$4)",
      [customerId, amount, note.trim() || "Aur Udhar", date ? `${date} 12:00:00` : nowLocal()]
    );
    await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [amount, customerId]);
  });
}

// ============ QIST SALE ============
export async function createQistSale(args: {
  customerName: string; phone: string; cnic?: string; address?: string;
  guarantorName?: string; guarantorPhone?: string;
  phoneModel: string; imei: string; imei2?: string;
  totalPrice: number; advance: number; qistAmount: number; totalQists: number;
}): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    if (!args.customerName.trim()) throw new Error("Customer naam likho");
    if (args.totalPrice <= 0) throw new Error("Price likho");
    if (args.advance < 0 || args.advance >= args.totalPrice) throw new Error("Advance Total se kam hona chahiye");
    if (args.qistAmount <= 0) throw new Error("Qist amount likho");
    const custId = await findOrCreateCustomerInternal(db, args.customerName, args.phone, {
      cnic: args.cnic || "", address: args.address || "",
      guarantor_name: args.guarantorName || "", guarantor_phone: args.guarantorPhone || "",
    });

    // ✅ FIX 1: Stock se phone dhoondo — pehle IMEI 1 / IMEI 2 se, phir Naam se
    let product: Product | null = null;
    if (args.imei?.trim()) {
      const byImei = await db.select<Product[]>("SELECT * FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 1", [args.imei.trim()]);
      if (byImei.length > 0) product = byImei[0];
    }
    if (!product && args.imei2?.trim()) {
      const byImei2 = await db.select<Product[]>("SELECT * FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 1", [args.imei2.trim()]);
      if (byImei2.length > 0) product = byImei2[0];
    }
    if (!product) {
      const byName = await db.select<Product[]>(
        `SELECT * FROM products
        WHERE REPLACE(REPLACE(LOWER(name), ' ', ''), '-', '') = REPLACE(REPLACE(LOWER($1), ' ', ''), '-', '')
        AND stock > 0 ORDER BY id ASC LIMIT 1`,
        [args.phoneModel.trim()]
      );
      if (byName.length > 0) product = byName[0];
    }
    if (product && (product.stock ?? 0) < 1) throw new Error(`Stock khatam hai: ${args.phoneModel} — pehle Stock add karo`);
    if (!product) throw new Error("Ye phone Stock me nahi hai — pehle Products me add karo");
    const remaining = args.totalPrice - args.advance;
    const firstDue = addMonths(nowLocal().slice(0, 10), 1);
    const imei2Val = args.imei2?.trim() || product?.imei2 || "";
    const res = await db.execute(
      "INSERT INTO installments (customer_id, customer_name, phone_model, imei, imei2, total_price, advance, remaining, qist_amount, total_qists, paid_qists, next_due_date, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,'active',$12)",
      [custId, args.customerName.trim(), args.phoneModel, args.imei, imei2Val, args.totalPrice, args.advance, remaining, args.qistAmount, args.totalQists, firstDue, nowLocal()]
    );
    const instId = Number(res.lastInsertId ?? 0);

    // ✅ FIX 2: Stock kam karo + Sales History me Bill banao
    if (product) {
  await db.execute("UPDATE products SET stock = stock - 1 WHERE id = $1 AND stock >= 1", [product.id]);
  // ✅ HISTORY - OUT - Qist Sale
  const afterQist = await db.select<{ stock: number }[]>("SELECT stock FROM products WHERE id=$1", [product.id]);
  await logMovement(db, {
    product_id: product.id, product_name: args.phoneModel, type: 'OUT',
    qty: 1, stock_after: afterQist[0]?.stock ?? 0, price: args.totalPrice, cost: product.cost || 0,
    party_name: args.customerName, bill_no: '', source: 'Qist Sale',
    note: `Qist Sale - IMEI ${args.imei}`
  });
      const profit = Math.max(0, args.totalPrice - (product.cost || 0));
      const saleRes = await db.execute(
        "INSERT INTO sales (total, cash, change_amt, customer_id, type, profit, imei, imei2, created_at) VALUES ($1,$2,0,$3,'qist',$4,$5,$6,$7)",
        [args.totalPrice, args.advance, custId, profit, args.imei || "", imei2Val, nowLocal()]
      );
      const saleId = Number(saleRes.lastInsertId ?? 0);
      if (saleId) {
        await db.execute(
          "INSERT INTO sale_items (sale_id, product_id, product_name, qty, price, cost, unit_label, unit_factor, imei, imei2) VALUES ($1,$2,$3,1,$4,$5,'pcs',1,$6,$7)",
          [saleId, product.id, args.phoneModel, args.totalPrice, product.cost || 0, args.imei || "", imei2Val]
        );
        await db.execute(
        `UPDATE product_movements SET bill_no = $1, note = $2 WHERE id = (
          SELECT MAX(id) FROM product_movements WHERE product_id = $3 AND source = 'Qist Sale' AND bill_no = ''
        )`,
        [String(saleId), `Qist Sale - Bill #${saleId} - IMEI ${args.imei}`, product.id]
      );
      }
    }

    await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar','phone',$4)",
      [custId, args.totalPrice, `Qist Sale - ${args.phoneModel} IMEI ${args.imei}${imei2Val ? ` / ${imei2Val}` : ""} - Advance ${args.advance}`, nowLocal()]);
    if (args.advance > 0) {
      await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'paid','phone',$4)",
        [custId, args.advance, `Advance - ${args.phoneModel}`, nowLocal()]);
    }
    await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [remaining, custId]);
    return instId;
  });
}

export async function payQist(installmentId: number, amount: number, reason = "phone", reasonDetail = ""): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<Installment[]>("SELECT * FROM installments WHERE id=$1", [installmentId]);
    const inst = rows[0];
    if (!inst) throw new Error("Qist nahi mili");
    if (amount <= 0) throw new Error("Amount likho");
    if (amount > inst.remaining) throw new Error(`Baqi sirf Rs ${inst.remaining} hai`);
    const newRemaining = inst.remaining - amount;
    const totalPaidTowardsQists = (inst.total_price - inst.advance) - newRemaining;
    const newPaidQists = Math.min(inst.total_qists, Math.floor(totalPaidTowardsQists / (inst.qist_amount || 1)));
    const newDue = newRemaining <= 0 ? inst.next_due_date : addMonths(inst.next_due_date, 1);
    const newStatus = newRemaining <= 0 ? "clear" : "active";
    await db.execute("UPDATE installments SET remaining=$1, paid_qists=$2, next_due_date=$3, status=$4 WHERE id=$5",
      [newRemaining, newPaidQists, newDue, newStatus, installmentId]);
    const note = `Qist ${newPaidQists}/${inst.total_qists} - ${inst.phone_model}${reasonDetail ? ` - ${reasonDetail}` : ""}`;
    await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'paid',$4,$5)",
      [inst.customer_id, amount, note, reason || "phone", nowLocal()]);
    await db.execute("UPDATE customers SET total_udhar = MAX(0, total_udhar - $1) WHERE id=$2", [amount, inst.customer_id]);
  });
}

// ✅ DELETE — TEST / Galat Qist entry hatane ke liye
export async function deleteInstallment(installmentId: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<Installment[]>("SELECT * FROM installments WHERE id=$1", [installmentId]);
    const inst = rows[0];
    if (!inst) throw new Error("Qist nahi mili");
    if (inst.remaining > 0) throw new Error(`Baqi Rs ${inst.remaining} hai — pehle Wusool karo, phir Delete hoga`);
    await db.execute("DELETE FROM installments WHERE id=$1", [installmentId]);
  });
}

// ============ MERA QARZ ============
export async function addMyDebt(args: { personName: string; phone?: string; type?: string; reason: string; totalAmount: number; dueDate?: string }): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    if (!args.personName.trim()) throw new Error("Naam likho - kisko dena hai?");
    if (!args.totalAmount || args.totalAmount <= 0) throw new Error("Kitna dena hai?");
    const createdAt = nowLocal();
    const res = await db.execute(
      "INSERT INTO my_debts (person_name, phone, type, reason, total_amount, paid_amount, remaining, due_date, status, created_at) VALUES ($1,$2,$3,$4,$5,0,$5,$6,'pending',$7)",
      [args.personName.trim(), normalizePhone(args.phone || ""), args.type || "supplier", args.reason, args.totalAmount, args.dueDate || "", createdAt]
    );
    const newId = Number(res.lastInsertId ?? 0);
    if (!newId) throw new Error("Qarz save nahi hua");

    // ✅ NAYA — Pehla Qarz bhi History me jayega, taake 10,000 + 20,000 dono dikhen
    await db.execute(
      "INSERT INTO debt_payments (debt_id, amount, note, created_at) VALUES ($1,$2,$3,$4)",
      [newId, args.totalAmount, `AUR_LIYA:${args.reason}`, createdAt]
    );
    return newId;
  });
}

export async function payMyDebt(debtId: number, amount: number, note = ""): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<MyDebt[]>("SELECT * FROM my_debts WHERE id=$1", [debtId]);
    const d = rows[0];
    if (!d) throw new Error("Qarz nahi mila");
    if (amount <= 0) throw new Error("Amount likho");
    if (amount > d.remaining) throw new Error(`Baqi sirf Rs ${d.remaining} dena hai`);
    const newRemaining = d.remaining - amount;
    await db.execute("UPDATE my_debts SET paid_amount = paid_amount + $1, remaining=$2, status=$3 WHERE id=$4",
      [amount, newRemaining, newRemaining <= 0 ? "clear" : "pending", debtId]);
    await db.execute("INSERT INTO debt_payments (debt_id, amount, note, created_at) VALUES ($1,$2,$3,$4)",
      [debtId, amount, note || "Payment diya", nowLocal()]);
  });
}

export async function getAllCategories(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ category: string }[]>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' ORDER BY category"
  );
  const fromDb = rows.map(r => r.category);
  const defaults = ["iPhone", "Samsung", "Vivo", "Oppo", "Xiaomi", "Realme", "Infinix", "Tecno", "Accessories", "Other"];
  return [...new Set([...defaults, ...fromDb])];
}

export async function checkpointDb(): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
  });
}

export async function getBackupData(): Promise<BackupData> {
  const db = await getDb();

  // ✅ 1-by-1 - Tauri plugin-sql me parallel SELECT kabhi atak jata hai,
  // is liye Promise.all() nahi lagaya
  const products = await db.select("SELECT * FROM products ORDER BY id ASC");
  const customers = await db.select("SELECT * FROM customers ORDER BY id ASC");
  const sales = await db.select("SELECT * FROM sales ORDER BY id ASC");
  const sale_items = await db.select("SELECT * FROM sale_items ORDER BY id ASC");
  const khata = await db.select("SELECT * FROM khata ORDER BY id ASC");
  const installments = await db.select("SELECT * FROM installments ORDER BY id ASC");
  const my_debts = await db.select("SELECT * FROM my_debts ORDER BY id ASC");
  const debt_payments = await db.select("SELECT * FROM debt_payments ORDER BY id ASC");
  const product_movements = await db.select("SELECT * FROM product_movements ORDER BY id ASC");

  return {
    products,
    customers,
    sales,
    sale_items,
    khata,
    installments,
    my_debts,
    debt_payments,
    product_movements,
  } as unknown as BackupData;
}

export interface BackupData {
  products?: Array<Record<string, unknown>>;
  customers?: Array<Record<string, unknown>>;
  sales?: Array<Record<string, unknown>>;
  sale_items?: Array<Record<string, unknown>>;
  khata?: Array<Record<string, unknown>>;
  installments?: Array<Record<string, unknown>>;
  my_debts?: Array<Record<string, unknown>>;
  debt_payments?: Array<Record<string, unknown>>;
  product_movements?: Array<Record<string, unknown>>;
}

export interface ProductMovement {
  id: number;
  product_id: number;
  product_name: string;
  type: string; // 'IN' / 'OUT' / 'ADJUST'
  qty: number;
  stock_after: number;
  price: number;
  cost: number;
  party_name: string;
  bill_no: string;
  source: string; // 'POS Sale' / 'Qist Sale' / 'Return' / 'Manual Edit' / 'Bulk Import' / 'Opening Stock'
  note: string;
  created_at: string;
}

// ✅ Helper - History likhne ke liye, is ko db ke andar wale functions se call karenge
async function logMovement(db: Database, args: {
  product_id: number; product_name: string; type: 'IN' | 'OUT' | 'ADJUST';
  qty: number; stock_after: number; price?: number; cost?: number;
  party_name?: string; bill_no?: string; source?: string; note?: string;
  created_at?: string;
}) {
  await db.execute(
    `INSERT INTO product_movements (product_id, product_name, type, qty, stock_after, price, cost, party_name, bill_no, source, note, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [args.product_id, args.product_name, args.type, args.qty, args.stock_after,
     args.price ?? 0, args.cost ?? 0, args.party_name ?? '', args.bill_no ?? '',
     args.source ?? '', args.note ?? '', args.created_at ?? nowLocal()]
  );
}

export async function getProductHistory(productId: number, filter: 'ALL' | 'IN' | 'OUT' = 'ALL'): Promise<ProductMovement[]> {
  const db = await getDb();
  if (filter === 'ALL') {
    return db.select<ProductMovement[]>(`SELECT * FROM product_movements WHERE product_id=$1 ORDER BY created_at DESC, id DESC`, [productId]);
  }
  return db.select<ProductMovement[]>(`SELECT * FROM product_movements WHERE product_id=$1 AND type=$2 ORDER BY created_at DESC, id DESC`, [productId, filter]);
}

export async function getProductHistorySummary(productId: number) {
  const db = await getDb();
  const rows = await db.select<{ type: string; total_qty: number; total_count: number }[]>(
    `SELECT type, COALESCE(SUM(qty),0) as total_qty, COUNT(*) as total_count FROM product_movements WHERE product_id=$1 GROUP BY type`,
    [productId]
  );
  let totalIn = 0, totalOut = 0;
  for (const r of rows) {
    if (r.type === 'IN') totalIn = r.total_qty;
    if (r.type === 'OUT') totalOut = r.total_qty;
  }
  return { totalIn, totalOut, net: totalIn - totalOut };
}

export async function saveProduct(p: { id?: number | null; name: string; price: number; cost: number; barcode: string; imei?: string; imei2?: string; stock: number; category: string; company: string; condition?: string; warranty_days?: number; base_unit?: string }): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    const unit = p.base_unit || "pcs";
    if (p.id) {
      // ✅ Pehle purana stock lo
      const old = await db.select<{ stock: number }[]>("SELECT stock FROM products WHERE id=$1", [p.id]);
      const oldStock = old[0]?.stock ?? 0;
      const diff = p.stock - oldStock;
      await db.execute("UPDATE products SET name=$1, price=$2, cost=$3, barcode=$4, imei=$5, imei2=$6, stock=$7, category=$8, company=$9, condition=$10, warranty_days=$11, base_unit=$12 WHERE id=$13", [p.name, p.price, p.cost, p.barcode, p.imei || "", p.imei2 || "", p.stock, p.category || "iPhone", p.company, p.condition || "Used", p.warranty_days || 0, unit, p.id]);
      // ✅ HISTORY - diff se
      if (diff !== 0) {
        await logMovement(db, {
          product_id: p.id, product_name: p.name,
          type: diff > 0 ? 'IN' : 'OUT',
          qty: Math.abs(diff), stock_after: p.stock, price: p.price, cost: p.cost,
          source: 'Manual Edit', note: diff > 0 ? 'Stock barhaya - Manual Edit' : 'Stock kam kiya - Manual Edit'
        });
      }
      return p.id;
    } else {
      const res = await db.execute("INSERT INTO products (name, price, cost, barcode, imei, imei2, stock, category, company, condition, warranty_days, base_unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)", [p.name, p.price, p.cost, p.barcode, p.imei || "", p.imei2 || "", p.stock, p.category || "iPhone", p.company, p.condition || "Used", p.warranty_days || 0, unit]);
      const newId = Number(res.lastInsertId ?? 0);
      if (newId && p.stock > 0) {
        await logMovement(db, { product_id: newId, product_name: p.name, type: 'IN', qty: p.stock, stock_after: p.stock, price: p.price, cost: p.cost, source: 'Manual Edit', note: 'New product added' });
      }
      return newId;
    }
  });
}

export async function deleteProduct(id: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    await db.execute("DELETE FROM products WHERE id=$1", [id]);
  });
}

export async function processReturn(args: { saleId: number; itemId: number; productId: number | null; productName: string; qty: number; itemQty: number; price: number; cost: number; saleType: string; customerId: number | null; saleTotal: number; saleProfit: number; unitFactor?: number }): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const refund = args.price * args.qty;
    const profitToCut = Math.max(0, (args.price - args.cost) * args.qty);
    const stockBack = args.qty;
    if (args.productId) {
  await db.execute("UPDATE products SET stock = stock + $1 WHERE id=$2", [stockBack, args.productId]);
} else {
  await db.execute("UPDATE products SET stock = stock + $1 WHERE name=$2", [stockBack, args.productName]);
}
// ✅ HISTORY - IN - Return
let retPid = args.productId;
if (!retPid) {
  const found = await db.select<{ id: number; stock: number }[]>("SELECT id, stock FROM products WHERE name=$1 LIMIT 1", [args.productName]);
  retPid = found[0]?.id ?? null;
  if (retPid) {
    await logMovement(db, { product_id: retPid, product_name: args.productName, type: 'IN', qty: stockBack, stock_after: found[0].stock ?? 0, price: args.price, cost: args.cost, bill_no: String(args.saleId), source: 'Return', note: `Return Sale #${args.saleId}` });
  }
} else {
  const afterRet = await db.select<{ stock: number }[]>("SELECT stock FROM products WHERE id=$1", [retPid]);
  await logMovement(db, { product_id: retPid, product_name: args.productName, type: 'IN', qty: stockBack, stock_after: afterRet[0]?.stock ?? 0, price: args.price, cost: args.cost, bill_no: String(args.saleId), source: 'Return', note: `Return Sale #${args.saleId}` });
}  
// ✅ FIX — Return: Baqi aur Advance alag alag kato
if ((args.saleType === "udhar" || args.saleType === "qist") && args.customerId) {
  // Sale ka us waqt ka Total / Cash — Return se PEHLE
  const sRow = await db.select<{ total: number; cash: number }[]>("SELECT total, cash FROM sales WHERE id=$1", [args.saleId]);
  const saleTotalBefore = sRow[0]?.total ?? args.saleTotal;
  const saleCashBefore = sRow[0]?.cash ?? 0;
  const baqiBefore = Math.max(0, saleTotalBefore - saleCashBefore);
  const refundBaqi = Math.min(refund, baqiBefore);
  const refundAdvance = Math.max(0, refund - refundBaqi);

  // 1. Advance wapas — Sales ka Cash kam karo
  if (refundAdvance > 0) {
    await db.execute("UPDATE sales SET cash = MAX(0, cash - $1) WHERE id=$2", [refundAdvance, args.saleId]);
  }
  // 2. Baqi wapas — Khata me sirf Baqi wala hissa Paid karo, poora Refund nahi
  if (refundBaqi > 0) {
    await db.execute("UPDATE customers SET total_udhar = MAX(0, total_udhar - $1) WHERE id=$2", [refundBaqi, args.customerId]);
    await db.execute(
      "INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'paid','phone',$4)",
      [args.customerId, refundBaqi, `Return Sale #${args.saleId} - ${args.productName} x${args.qty} - Baqi ${refundBaqi}`, nowLocal()]
    );
  }
  // 3. Qist ka hisaab — sirf Baqi wale hisse se
  if (args.saleType === "qist" && refundBaqi > 0) {
    const insts = await db.select<Installment[]>(
      "SELECT * FROM installments WHERE customer_id=$1 AND status='active' ORDER BY id DESC LIMIT 1",
      [args.customerId]
    );
    const inst = insts[0];
    if (inst) {
      const newRemaining = Math.max(0, inst.remaining - refundBaqi);
      const paidTowards = Math.max(0, (inst.total_price - inst.advance) - newRemaining);
      const newPaidQists = Math.min(inst.total_qists, Math.floor(paidTowards / (inst.qist_amount || 1)));
      await db.execute(
        "UPDATE installments SET remaining=$1, paid_qists=$2, status=$3 WHERE id=$4",
        [newRemaining, newPaidQists, newRemaining <= 0 ? "clear" : "active", inst.id]
      );
    }
  }
}
    if (args.qty >= args.itemQty) {
      await db.execute("DELETE FROM sale_items WHERE id=$1", [args.itemId]);
    } else {
      await db.execute("UPDATE sale_items SET qty = qty - $1 WHERE id=$2", [args.qty, args.itemId]);
    }
        const newTotal = args.saleTotal - refund;
    const newProfit = Math.max(0, args.saleProfit - profitToCut);
    if (newTotal <= 0) {
      // ✅ Cash ko haath mat lagao — upar Advance wala hissa pehle hi kat chuka hai
      await db.execute("UPDATE sales SET total=$1, profit=$2, change_amt=$3 WHERE id=$4", [0, 0, 0, args.saleId]);
    } else {
      const s = await db.select<{ cash: number }[]>("SELECT cash FROM sales WHERE id=$1", [args.saleId]);
      const newChange = args.saleType === "cash" ? Math.max(0, (s[0]?.cash ?? 0) - newTotal) : 0;
      await db.execute("UPDATE sales SET total=$1, profit=$2, change_amt=$3 WHERE id=$4", [newTotal, newProfit, newChange, args.saleId]);
    }
  });
}

export async function addKhataPayment(customerId: number, amount: number, reason = "phone", reasonDetail = ""): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    const fresh = await db.select<{ total_udhar: number }[]>("SELECT total_udhar FROM customers WHERE id=$1", [customerId]);
    const realUdhar = fresh[0]?.total_udhar ?? 0;

    // ✅ Basic check
    if (amount <= 0) throw new Error("Wusool amount likho");
    if (!reason) throw new Error("Reason select karo - Phone / Accessories / Udhar Khata / Other");

    // ✅ Cash ka Baqi — sirf Cash wali entries se, Total se nahi
    let cashBaqi = 0;
    let khataBaqi = 0;

    if (reason === "cash_udhar") {
      const sums = await db.select<{ udhar: number; paid: number }[]>(
        "SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0) as udhar, COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as paid FROM khata WHERE customer_id=$1 AND reason='cash_udhar'",
        [customerId]
      );
      cashBaqi = Math.max(0, (sums[0]?.udhar || 0) - (sums[0]?.paid || 0));
      if (amount > cashBaqi) throw new Error(`Cash Baqi sirf Rs ${cashBaqi} hai`);
    } else {
      // ✅ NAYA — Qist ka Baqi alag karo, warna Accessories ka paisa Qist me ghus jayega
      const qistRows = await db.select<{ t: number }[]>(
        "SELECT COALESCE(SUM(remaining),0) as t FROM installments WHERE customer_id=$1 AND status='active'",
        [customerId]
      );
      const qistBaqi = qistRows[0]?.t ?? 0;

      const cashSums = await db.select<{ udhar: number; paid: number }[]>(
        "SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0) as udhar, COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as paid FROM khata WHERE customer_id=$1 AND reason='cash_udhar'",
        [customerId]
      );
      const cashBaqiForKhata = Math.max(0, (cashSums[0]?.udhar || 0) - (cashSums[0]?.paid || 0));

      // ✅ Phone ke liye poora Baqi allowed hai (Qist + Khata)
      // Baaki sab ke liye sirf Khata wala Baqi — Qist is me nahi
      khataBaqi = reason === "phone"
        ? Math.max(0, realUdhar - cashBaqiForKhata)
        : Math.max(0, realUdhar - cashBaqiForKhata - qistBaqi);

      if (amount > khataBaqi) throw new Error(`Khata Baqi sirf Rs ${khataBaqi} hai`);
    }

    // 1. Khata wala hisaab — ab Reason ke saath
    const note = reasonDetail ? `Payment Received - ${reasonDetail}` : "Payment Received";
    await db.execute("UPDATE customers SET total_udhar = MAX(0, total_udhar - $1) WHERE id=$2", [amount, customerId]);
    await db.execute("INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'paid',$4, datetime('now','localtime'))", [customerId, amount, note, reason]);

    // 2. ✅ Qist wala hisaab — SIRF phone wale paisay pe, Cash / Accessories / Purana pe nahi
    if (reason === "phone") {
      let left = amount;
      const insts = await db.select<Installment[]>(
        "SELECT * FROM installments WHERE customer_id=$1 AND status='active' ORDER BY id ASC",
        [customerId]
      );
      for (const inst of insts) {
        if (left <= 0) break;
        const cut = Math.min(left, inst.remaining);
        if (cut <= 0) continue;
        const newRemaining = inst.remaining - cut;
        const fullQistsCovered = Math.floor((inst.total_price - inst.advance - newRemaining) / (inst.qist_amount || 1));
        const newPaidQists = Math.min(inst.total_qists, Math.max(inst.paid_qists, fullQistsCovered));
        const newStatus = newRemaining <= 0 ? "clear" : "active";
        const newDue = newRemaining <= 0 ? inst.next_due_date : addMonths(inst.next_due_date, 1);
        await db.execute(
          "UPDATE installments SET remaining=$1, paid_qists=$2, next_due_date=$3, status=$4 WHERE id=$5",
          [newRemaining, newPaidQists, newDue, newStatus, inst.id]
        );
        left -= cut;
      }
    }

    // ✅ Return — Cash ho to Cash Baqi, warna Total Baqi
    return reason === "cash_udhar" ? Math.max(0, cashBaqi - amount) : Math.max(0, khataBaqi - amount);
  });
}

export async function addNewUdharKhata(name: string, phone: string, amount: number, note: string, extra?: { cnic?: string; address?: string; guarantor_name?: string; guarantor_phone?: string }, date?: string): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    if (!name.trim()) throw new Error("Naam likho");
    if (!amount || amount <= 0) throw new Error("Udhar ki rakam likho");
    const custId = await findOrCreateCustomerInternal(db, name, phone, {
      cnic: extra?.cnic || "",
      address: extra?.address || "",
      guarantor_name: extra?.guarantor_name || "",
      guarantor_phone: extra?.guarantor_phone || "",
    });
    // ✅ CNIC / Address UPDATE — INSERT nahi
    if (extra?.cnic || extra?.address || extra?.guarantor_name) {
      await db.execute(
        "UPDATE customers SET cnic = CASE WHEN $1 != '' THEN $1 ELSE cnic END, address = CASE WHEN $2 != '' THEN $2 ELSE address END, guarantor_name = CASE WHEN $3 != '' THEN $3 ELSE guarantor_name END, guarantor_phone = CASE WHEN $4 != '' THEN $4 ELSE guarantor_phone END WHERE id = $5",
        [extra.cnic || "", extra.address || "", extra.guarantor_name || "", extra.guarantor_phone || "", custId]
      );
    }
    // ✅ Sirf 1 entry — Date ke saath
    await db.execute(
      "INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar','purana_udhar',$4)",
      [custId, amount, note.trim() || "Naya Udhar Khata", date ? `${date} 12:00:00` : nowLocal()]
    );
    await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [amount, custId]);
    return custId;
  });
}

export const addOldUdhar = addNewUdharKhata;

// ✅ NAYA - Kisi ko aaj 10k / 100k cash udhar diya ho to
export async function addCashUdhar(name: string, phone: string, amount: number, note: string, extra?: { cnic?: string; address?: string; guarantor_name?: string; guarantor_phone?: string }, date?: string, cashPurpose?: string): Promise<number> {
  return withWrite(async () => {
    const db = await getDb();
    if (!name.trim()) throw new Error("Naam likho");
    if (!amount || amount <= 0) throw new Error("Udhar ki rakam likho");
    const custId = await findOrCreateCustomerInternal(db, name, phone, {
      cnic: extra?.cnic || "",
      address: extra?.address || "",
      guarantor_name: extra?.guarantor_name || "",
      guarantor_phone: extra?.guarantor_phone || "",
    });
    if (extra?.cnic || extra?.address || extra?.guarantor_name) {
      await db.execute(
        "UPDATE customers SET cnic = CASE WHEN $1 != '' THEN $1 ELSE cnic END, address = CASE WHEN $2 != '' THEN $2 ELSE address END, guarantor_name = CASE WHEN $3 != '' THEN $3 ELSE guarantor_name END, guarantor_phone = CASE WHEN $4 != '' THEN $4 ELSE guarantor_phone END WHERE id = $5",
        [extra.cnic || "", extra.address || "", extra.guarantor_name || "", extra.guarantor_phone || "", custId]
      );
    }
    const purposeLabel = cashPurpose ? cashUdharReasonLabel(cashPurpose) : "";
    const finalNote = purposeLabel
      ? `Reason: ${purposeLabel} | ${note.trim() || "Cash Udhar diya"}`
      : (note.trim() || "Cash Udhar diya");

    await db.execute(
      "INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar','cash_udhar',$4)",
      [custId, amount, finalNote, date ? `${date} 12:00:00` : nowLocal()]
    );
    await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [amount, custId]);
    return custId;
  });
}

export async function deleteCustomerKhata(customerId: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const check = await db.select<{ total_udhar: number }[]>("SELECT total_udhar FROM customers WHERE id=$1", [customerId]);
    if ((check[0]?.total_udhar ?? 0) > 0) throw new Error("Udhar baqi hai — pehle Wusool karo, phir Delete hoga");
    // ✅ FIX: Agar Active Qist hai to Khata delete mat hone do
    const activeQist = await db.select<{ c: number }[]>(
      "SELECT COUNT(*) as c FROM installments WHERE customer_id=$1 AND status='active'",
      [customerId]
    );
    if ((activeQist[0]?.c ?? 0) > 0) throw new Error("Is customer ki Active Qist hai — pehle Qist page se Qist Clear / Delete karo, phir Khata delete hoga");
    await db.execute("DELETE FROM khata WHERE customer_id=$1", [customerId]);
    await db.execute("DELETE FROM customers WHERE id=$1", [customerId]);
  });
}

// ✅ Khata entry Edit / Delete — total_udhar dobara hisaab se banega, is liye galti nahi hogi
export async function deleteKhataEntry(entryId: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<KhataEntry[]>("SELECT * FROM khata WHERE id=$1", [entryId]);
    const e = rows[0];
    if (!e) throw new Error("Entry nahi mili");
    if (e.type === "udhar" && e.reason !== "cash_udhar" && e.reason !== "purana_udhar") throw new Error("Sale wala Udhar yahan se Edit / Delete nahi hoga — uska Bill hai");
    if (e.note?.startsWith("Qist Sale") || e.note?.includes("Sale #")) throw new Error("Ye Sale wala Udhar hai — is ko Sale / Qist se hi theek karo");
    if (e.note?.startsWith("Qist ") || e.note?.startsWith("Advance") || e.note?.startsWith("Return")) throw new Error("Ye Qist / Advance / Return ki entry hai — is ko Khata se Edit / Delete nahi kar sakte");
    if (e.reason === "phone" && e.type === "paid") {
      const insts = await db.select<Installment[]>(
        "SELECT * FROM installments WHERE customer_id=$1 AND (status='active' OR status='clear') ORDER BY id DESC LIMIT 1",
        [e.customer_id]
      );
      if (insts[0]) {
        const inst = insts[0];
        const newRemaining = inst.remaining + e.amount;
        const paidTowards = Math.max(0, (inst.total_price - inst.advance) - newRemaining);
        const newPaidQists = Math.min(inst.total_qists, Math.floor(paidTowards / (inst.qist_amount || 1)));
        await db.execute(
          "UPDATE installments SET remaining=$1, paid_qists=$2, status='active' WHERE id=$3",
          [newRemaining, newPaidQists, inst.id]
        );
      }
    }
    await db.execute("DELETE FROM khata WHERE id=$1", [entryId]);
    const sums = await db.select<{ udhar: number; paid: number }[]>(
      "SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0) as udhar, COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as paid FROM khata WHERE customer_id=$1",
      [e.customer_id]
    );
    await db.execute("UPDATE customers SET total_udhar=$1 WHERE id=$2", [Math.max(0, (sums[0]?.udhar || 0) - (sums[0]?.paid || 0)), e.customer_id]);
  });
}

export async function updateKhataEntry(entryId: number, amount: number, note: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    if (!amount || amount <= 0) throw new Error("Sahi amount likho");
    const rows = await db.select<KhataEntry[]>("SELECT * FROM khata WHERE id=$1", [entryId]);
    const e = rows[0];
    if (!e) throw new Error("Entry nahi mili");
    if (e.type === "udhar" && e.reason !== "cash_udhar" && e.reason !== "purana_udhar") throw new Error("Sale wala Udhar yahan se Edit / Delete nahi hoga — uska Bill hai");
    if (e.note?.startsWith("Qist Sale") || e.note?.includes("Sale #")) throw new Error("Ye Sale wala Udhar hai — is ko Sale / Qist se hi theek karo");
    if (e.note?.startsWith("Qist ") || e.note?.startsWith("Advance") || e.note?.startsWith("Return")) throw new Error("Ye Qist / Advance / Return ki entry hai — is ko Khata se Edit / Delete nahi kar sakte");
    if (e.reason === "phone" && e.type === "paid") {
      const insts = await db.select<Installment[]>(
        "SELECT * FROM installments WHERE customer_id=$1 AND (status='active' OR status='clear') ORDER BY id DESC LIMIT 1",
        [e.customer_id]
      );
      if (insts[0]) {
        const inst = insts[0];
        const diff = amount - e.amount;
        const newRemaining = Math.max(0, inst.remaining - diff);
        const paidTowards = Math.max(0, (inst.total_price - inst.advance) - newRemaining);
        const newPaidQists = Math.min(inst.total_qists, Math.floor(paidTowards / (inst.qist_amount || 1)));
        await db.execute(
          "UPDATE installments SET remaining=$1, paid_qists=$2, status=$3 WHERE id=$4",
          [newRemaining, newPaidQists, newRemaining <= 0 ? "clear" : "active", inst.id]
        );
      }
    }
    await db.execute("UPDATE khata SET amount=$1, note=$2 WHERE id=$3", [amount, note, entryId]);
    const sums = await db.select<{ udhar: number; paid: number }[]>(
      "SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0) as udhar, COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as paid FROM khata WHERE customer_id=$1",
      [e.customer_id]
    );
    await db.execute("UPDATE customers SET total_udhar=$1 WHERE id=$2", [Math.max(0, (sums[0]?.udhar || 0) - (sums[0]?.paid || 0)), e.customer_id]);
  });
}

// ✅ Mera Qarz — Edit / Delete
export async function updateMyDebt(debtId: number, totalAmount: number, reason: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<MyDebt[]>("SELECT * FROM my_debts WHERE id=$1", [debtId]);
    const d = rows[0];
    if (!d) throw new Error("Qarz nahi mila");
    if (totalAmount <= 0) throw new Error("Sahi amount likho");
    if (totalAmount < d.paid_amount) throw new Error(`Itna kam nahi — Rs ${d.paid_amount} de chuke ho`);
    const newRemaining = totalAmount - d.paid_amount;
    const diff = totalAmount - d.total_amount;

    await db.execute("UPDATE my_debts SET total_amount=$1, remaining=$2, reason=$3, status=$4 WHERE id=$5",
      [totalAmount, newRemaining, reason, newRemaining <= 0 ? "clear" : "pending", debtId]);

    // ✅ NAYA — Pehli AUR_LIYA entry bhi utni hi badlo, taake History = Total rahe
    // Purane Qarz (Javad jaisa) jisme pehli entry nahi hai, usko chhero mat —
    // uska pehlaQarz page wale hisaab se khud nikal jayega
    if (diff !== 0) {
      const first = await db.select<{ id: number; amount: number }[]>(
        "SELECT id, amount FROM debt_payments WHERE debt_id=$1 AND note LIKE 'AUR_LIYA:%' ORDER BY id ASC LIMIT 1",
        [debtId]
      );
      if (first.length > 0) {
        const newFirstAmount = Math.max(0, first[0].amount + diff);
        await db.execute(
          "UPDATE debt_payments SET amount=$1, note=$2 WHERE id=$3",
          [newFirstAmount, `AUR_LIYA:${reason}`, first[0].id]
        );
      }
    }
  });
}

export async function deleteMyDebt(debtId: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<MyDebt[]>("SELECT * FROM my_debts WHERE id=$1", [debtId]);
    const d = rows[0];
    if (!d) throw new Error("Qarz nahi mila");
    if (d.paid_amount > 0) throw new Error("⛔ Pehle iski Payment entries delete karo, phir Qarz delete hoga");
    await db.execute("DELETE FROM debt_payments WHERE debt_id=$1", [debtId]);
    await db.execute("DELETE FROM my_debts WHERE id=$1", [debtId]);
  });
}

// ✅ FIX — deleteDebtPayment ko AUR_LIYA samajhna chahiye
// Purani deleteDebtPayment ko is se replace karo:
export async function deleteDebtPayment(paymentId: number): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    const rows = await db.select<{ debt_id: number; amount: number; note: string }[]>("SELECT debt_id, amount, note FROM debt_payments WHERE id=$1", [paymentId]);
    const p = rows[0];
    if (!p) throw new Error("Payment nahi mili");
    await db.execute("DELETE FROM debt_payments WHERE id=$1", [paymentId]);
    if ((p.note || "").startsWith("AUR_LIYA:")) {
      // Aur Liya wapis lo — total aur baqi dono kam
      await db.execute("UPDATE my_debts SET total_amount = MAX(0, total_amount - $1), remaining = MAX(0, remaining - $1) WHERE id=$2", [p.amount, p.debt_id]);
    } else {
      // Normal wapis diya wali payment — paid kam, baqi barhao
      await db.execute("UPDATE my_debts SET paid_amount = MAX(0, paid_amount - $1), remaining = remaining + $1, status='pending' WHERE id=$2", [p.amount, p.debt_id]);
    }
  });
}

export async function updateDebtPayment(paymentId: number, amount: number, note: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    if (amount <= 0) throw new Error("Sahi amount likho");
    const rows = await db.select<{ debt_id: number; amount: number; note: string }[]>("SELECT debt_id, amount, note FROM debt_payments WHERE id=$1", [paymentId]);
    const p = rows[0];
    if (!p) throw new Error("Payment nahi mili");
    const d = await db.select<MyDebt[]>("SELECT * FROM my_debts WHERE id=$1", [p.debt_id]);
    if (!d[0]) throw new Error("Qarz nahi mila");

    // ✅ AUR_LIYA wali entry hai to paid ko haath mat lagao
    if ((p.note || "").startsWith("AUR_LIYA:")) {
      const diff = amount - p.amount;
      const cleanNote = note.replace(/^AUR_LIYA:/, "");
      await db.execute("UPDATE debt_payments SET amount=$1, note=$2 WHERE id=$3", [amount, `AUR_LIYA:${cleanNote}`, paymentId]);
      await db.execute("UPDATE my_debts SET total_amount = MAX(0, total_amount + $1), remaining = MAX(0, remaining + $1), status='pending' WHERE id=$2", [diff, p.debt_id]);
      return;
    }

    const diff = amount - p.amount;
    if (d[0].paid_amount + diff > d[0].total_amount) throw new Error(`Total Qarz Rs ${d[0].total_amount} hai — is se zyada nahi de sakte`);
    await db.execute("UPDATE debt_payments SET amount=$1, note=$2 WHERE id=$3", [amount, note, paymentId]);
    const newPaid = d[0].paid_amount + diff;
    const newRemaining = d[0].total_amount - newPaid;
    await db.execute("UPDATE my_debts SET paid_amount=$1, remaining=$2, status=$3 WHERE id=$4",
      [newPaid, newRemaining, newRemaining <= 0 ? "clear" : "pending", p.debt_id]);
  });
}

// ✅ Cash Diya — Purane customer ko aur paisa, naya form nahi
export async function addMoreCashUdhar(customerId: number, amount: number, note: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    if (amount <= 0) throw new Error("Raqam likho");
    await db.execute(
      "INSERT INTO khata (customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,'udhar','cash_udhar',$4)",
      [customerId, amount, note.trim() || "Cash Udhar diya - Aur Diya", nowLocal()]
    );
    await db.execute("UPDATE customers SET total_udhar = total_udhar + $1 WHERE id = $2", [amount, customerId]);
  });
}

// ✅ Khata + Cash Diya — Naam / Phone / CNIC / Address Edit
export async function updateCustomer(
  id: number,
  data: { name: string; phone: string; cnic: string; address: string; guarantor_name: string; guarantor_phone: string }
) {
  return withWrite(async () => {
    const db = await getDb();
    if (!data.name.trim()) throw new Error("Naam likho");
    await db.execute(
      "UPDATE customers SET name = $1, phone = $2, cnic = $3, address = $4, guarantor_name = $5, guarantor_phone = $6 WHERE id = $7",
      [data.name.trim(), normalizePhone(data.phone || ""), data.cnic || "", data.address || "", data.guarantor_name || "", data.guarantor_phone || "", id]
    );
  });
}

// ✅ Mera Qarz — Naam / Phone Edit
export async function updateMyDebtPerson(id: number, name: string, phone: string) {
  return withWrite(async () => {
    const db = await getDb();
    if (!name.trim()) throw new Error("Naam likho");
    await db.execute(
      "UPDATE my_debts SET person_name = $1, phone = $2 WHERE id = $3",
      [name.trim(), normalizePhone(phone || ""), id]
    );
  });
}

// ✅ Mera Qarz — Aur Liya — debt_payments me NAHI, warna delete toot jayega
export async function addMoreToMyDebt(debtId: number, amount: number, note: string): Promise<void> {
  return withWrite(async () => {
    const db = await getDb();
    if (amount <= 0) throw new Error("Raqam likho");
    const rows = await db.select<MyDebt[]>("SELECT * FROM my_debts WHERE id=$1", [debtId]);
    if (!rows[0]) throw new Error("Qarz nahi mila");
    // ✅ Sirf total + baqi barhao, paid_amount ko haath mat lagao
    await db.execute(
      "UPDATE my_debts SET total_amount = total_amount + $1, remaining = remaining + $1, status='pending' WHERE id=$2",
      [amount, debtId]
    );
    // ✅ History khata me nahi, note ko reason me save karo taake pata chale
    // Agar history chahiye to debt_payments me alag tag se daalo:
    await db.execute(
      "INSERT INTO debt_payments (debt_id, amount, note, created_at) VALUES ($1,$2,$3,$4)",
      [debtId, amount, `AUR_LIYA:${note.trim() || "Aur liya"}`, nowLocal()]
    );
  });
}
 

export async function restoreBackup(data: BackupData): Promise<{ pCount: number; sCount: number; kCount: number; skippedKhata: number }> {
  return withWrite(async () => {
    const db = await getDb();
    let pCount = 0;
    let sCount = 0;
    let kCount = 0;
    let skippedKhata = 0;
    if (Array.isArray(data.products)) {
      for (const p of data.products) {
        const name = String(p.name ?? "");
        if (!name.trim()) continue;
        const barcode = normalizeBarcode(String(p.barcode ?? ""));
        const cat = String(p.category || "iPhone");
        const unit = String(p.base_unit || "pcs");
        const existing = barcode
          ? await db.select<{ id: number }[]>("SELECT id FROM products WHERE REPLACE(UPPER(barcode), '-', '') = $1 LIMIT 1", [barcode])
          : await db.select<{ id: number }[]>("SELECT id FROM products WHERE name = $1 AND (barcode IS NULL OR barcode = '') LIMIT 1", [name]);
        if (existing.length > 0) {
          await db.execute(
            "UPDATE products SET name=$1, price=$2, cost=$3, barcode=$4, imei=$5, imei2=$6, stock=$7, category=$8, company=$9, condition=$10, warranty_days=$11, base_unit=$12 WHERE id=$13",
            [name, Number(p.price ?? 0), Number(p.cost ?? 0), barcode, String(p.imei || ""), String(p.imei2 || ""), Number(p.stock ?? 0), cat, String(p.company || ""), String(p.condition || "Used"), Number(p.warranty_days ?? 0), unit, existing[0].id]
          );
        } else {
          await db.execute(
            "INSERT INTO products (name, price, cost, barcode, imei, imei2, stock, category, company, condition, warranty_days, base_unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
            [name, Number(p.price ?? 0), Number(p.cost ?? 0), barcode, String(p.imei || ""), String(p.imei2 || ""), Number(p.stock ?? 0), cat, String(p.company || ""), String(p.condition || "Used"), Number(p.warranty_days ?? 0), unit]
          );
        }
        pCount++;
      }
    }
    if (Array.isArray(data.customers)) {
      for (const c of data.customers) {
        await db.execute("INSERT OR IGNORE INTO customers (id, name, phone, cnic, address, guarantor_name, guarantor_phone, total_udhar) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [Number(c.id), String(c.name ?? ""), String(c.phone ?? ""), String(c.cnic || ""), String(c.address || ""), String(c.guarantor_name || ""), String(c.guarantor_phone || ""), Number(c.total_udhar ?? 0)]);
      }
    }
    if (Array.isArray(data.sales)) {
      for (const s of data.sales) {
        const exists = await db.select<{ id: number }[]>("SELECT id FROM sales WHERE id=$1 LIMIT 1", [Number(s.id)]);
        if (exists.length === 0) {
          await db.execute("INSERT INTO sales (id, total, cash, change_amt, customer_id, type, profit, imei, imei2, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [Number(s.id), Number(s.total ?? 0), Number(s.cash ?? 0), Number(s.change_amt ?? 0), s.customer_id == null ? null : Number(s.customer_id), String(s.type || "cash"), Number(s.profit ?? 0), String(s.imei || ""), String(s.imei2 || ""), String(s.created_at ?? "")]);
          sCount++;
        }
      }
    }
    if (Array.isArray(data.sale_items)) {
      for (const it of data.sale_items) {
        const exists = await db.select<{ sale_id: number }[]>("SELECT sale_id FROM sale_items WHERE sale_id=$1 AND product_name=$2 LIMIT 1", [Number(it.sale_id), String(it.product_name ?? "")]);
        if (exists.length === 0) {
          await db.execute(
            "INSERT INTO sale_items (sale_id, product_id, product_name, qty, price, cost, unit_label, unit_factor, imei, imei2) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            [Number(it.sale_id), it.product_id == null ? null : Number(it.product_id), String(it.product_name ?? ""), Number(it.qty ?? 0), Number(it.price ?? 0), Number(it.cost ?? 0), String(it.unit_label || "pcs"), 1, String(it.imei || ""), String(it.imei2 || "")]
          );
        }
      }
    }
    if (Array.isArray(data.khata)) {
      for (const k of data.khata) {
        if (k.id) {
          const byId = await db.select<{ id: number }[]>("SELECT id FROM khata WHERE id=$1 LIMIT 1", [Number(k.id)]);
          if (byId.length > 0) { skippedKhata++; continue; }
        }
        const dup = await db.select<{ id: number }[]>(
          "SELECT id FROM khata WHERE customer_id=$1 AND amount=$2 AND type=$3 AND COALESCE(note,'')=$4 AND COALESCE(created_at,'')=$5 LIMIT 1",
          [Number(k.customer_id), Number(k.amount ?? 0), String(k.type || "udhar"), String(k.note || ""), String(k.created_at || "")]
        );
        if (dup.length === 0) {
          await db.execute("INSERT INTO khata (id, customer_id, amount, note, type, reason, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [k.id == null ? null : Number(k.id), Number(k.customer_id), Number(k.amount ?? 0), String(k.note || ""), String(k.type || "udhar"), String(k.reason || ""), String(k.created_at || new Date().toISOString())]);
          kCount++;
        } else {
          skippedKhata++;
        }
      }
    }
    if (Array.isArray(data.installments)) {
      for (const it of data.installments) {
        await db.execute("INSERT OR IGNORE INTO installments (id, customer_id, customer_name, phone_model, imei, imei2, total_price, advance, remaining, qist_amount, total_qists, paid_qists, next_due_date, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
          [Number(it.id), Number(it.customer_id), String(it.customer_name || ""), String(it.phone_model || ""), String(it.imei || ""), String(it.imei2 || ""), Number(it.total_price ?? 0), Number(it.advance ?? 0), Number(it.remaining ?? 0), Number(it.qist_amount ?? 0), Number(it.total_qists ?? 0), Number(it.paid_qists ?? 0), String(it.next_due_date || ""), String(it.status || "active"), String(it.created_at || "")]);
      }
    }
    if (Array.isArray(data.my_debts)) {
      for (const d of data.my_debts) {
        await db.execute("INSERT OR IGNORE INTO my_debts (id, person_name, phone, type, reason, total_amount, paid_amount, remaining, due_date, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [Number(d.id), String(d.person_name || ""), String(d.phone || ""), String(d.type || "supplier"), String(d.reason || ""), Number(d.total_amount ?? 0), Number(d.paid_amount ?? 0), Number(d.remaining ?? 0), String(d.due_date || ""), String(d.status || "pending"), String(d.created_at || "")]);
      }
    }
    if (Array.isArray(data.debt_payments)) {
  for (const dp of data.debt_payments) {
    await db.execute("INSERT OR IGNORE INTO debt_payments (id, debt_id, amount, note, created_at) VALUES ($1,$2,$3,$4,$5)",
      [dp.id == null ? null : Number(dp.id), Number(dp.debt_id), Number(dp.amount ?? 0), String(dp.note || ""), String(dp.created_at || "")]);
  }
}
if (Array.isArray(data.product_movements)) {
  for (const m of data.product_movements) {
    // Duplicate na ho - id ya full match se check
    if (m.id) {
      const byId = await db.select<{ id: number }[]>("SELECT id FROM product_movements WHERE id=$1 LIMIT 1", [Number(m.id)]);
      if (byId.length > 0) continue;
    }
    await db.execute(
      "INSERT INTO product_movements (id, product_id, product_name, type, qty, stock_after, price, cost, party_name, bill_no, source, note, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
      [m.id == null ? null : Number(m.id), Number(m.product_id ?? 0), String(m.product_name || ""), String(m.type || "IN"), Number(m.qty ?? 0), Number(m.stock_after ?? 0), Number(m.price ?? 0), Number(m.cost ?? 0), String(m.party_name || ""), String(m.bill_no || ""), String(m.source || ""), String(m.note || ""), String(m.created_at || nowLocal())]
    );
  }
}
    const allCustomers = await db.select<{ id: number }[]>("SELECT id FROM customers");
    for (const cust of allCustomers) {
      const sums = await db.select<{ udhar: number; paid: number }[]>(
        "SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0) as udhar, COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as paid FROM khata WHERE customer_id=$1",
        [cust.id]
      );
      const correctUdhar = Math.max(0, (sums[0]?.udhar || 0) - (sums[0]?.paid || 0));
      await db.execute("UPDATE customers SET total_udhar=$1 WHERE id=$2", [correctUdhar, cust.id]);
    }
    return { pCount, sCount, kCount, skippedKhata };
  });
}