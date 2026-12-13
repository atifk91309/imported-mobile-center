"use client";
import { useEffect, useState } from "react";
import { getDb, getAllCategories, saveProduct, deleteProduct, type Product } from "@/lib/db";
import ProductHistoryModal from "@/components/ProductHistoryModal";

const DEFAULT_CATEGORIES = ["iPhone", "Samsung", "Vivo", "Oppo", "Xiaomi", "Realme", "Infinix", "Tecno", "Accessories", "Other"];
const CONDITIONS = ["New", "Used", "Kit", "PTA", "Non-PTA", "PTA Approved", "Jazz / Warid"];

function normalizeBarcode(v: string): string {
  return v.trim().toUpperCase().replace(/[\s-]/g, "");
}
function escapeLike(q: string) {
  return q.replace(/[\\%_]/g, (c) => "\\" + c);
}

export default function ProductsPage() {
  const [list, setList] = useState<Product[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [stockValue, setStockValue] = useState(0);
  const [stockSellValue, setStockSellValue] = useState(0);
  const [search, setSearch] = useState("");
  const [allCategories, setAllCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [catFilter, setCatFilter] = useState<string>("All");
  const [page, setPage] = useState(0);
  const [form, setForm] = useState({ name: "", price: "", cost: "", barcode: "", imei: "", imei2: "", stock: "", category: "iPhone", company: "", condition: "Used", warranty_days: "" });
  const [editId, setEditId] = useState<number | null>(null);
  const [barcodeNotice, setBarcodeNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: number; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [customCategory, setCustomCategory] = useState("");
  const [historyProduct, setHistoryProduct] = useState<{ id: number; name: string } | null>(null);
  // ✅ NAYA — Sold map: product_id -> kitna bika
  const [soldMap, setSoldMap] = useState<Record<number, number>>({});
  const [totalSold, setTotalSold] = useState(0);
  const PAGE_SIZE = 50;

  useEffect(() => {
    try {
      const b = new URLSearchParams(window.location.search).get("barcode");
      if (b) {
        const clean = b.trim();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setForm((f) => ({ ...f, barcode: clean }));
        setBarcodeNotice(`🏷️ Sales se aaya barcode: ${clean} — Ab sirf Naam + Price likho aur Save karo`);
        window.history.replaceState({}, "", window.location.pathname);
        setTimeout(() => document.querySelector<HTMLInputElement>('input[placeholder*="Product Name"]')?.focus(), 300);
      }
      const cat = new URLSearchParams(window.location.search).get("cat");
      if (cat) {
        setCatFilter(cat);
        setPage(0);
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch { /* ignore */ }
  }, []);

  async function loadCategories() {
    try {
      const cats = await getAllCategories();
      setAllCategories([...new Set([...DEFAULT_CATEGORIES, ...cats.filter((c) => c !== "General")])]);
    } catch { /* ignore */ }
  }

  async function load(p = page, q = search, cat = catFilter) {
    const db = await getDb();
    const offset = p * PAGE_SIZE;
    let where = "WHERE 1=1";
    const params: unknown[] = [];
    if (q.trim()) {
      const raw = q.trim();
      const like = `%${escapeLike(raw)}%`;
      const barcodeLike = `%${escapeLike(normalizeBarcode(raw))}%`;
      where += " AND (name LIKE $1 ESCAPE '\\' OR REPLACE(REPLACE(UPPER(TRIM(barcode)), '-', ''), ' ', '') LIKE $2 ESCAPE '\\' OR category LIKE $3 ESCAPE '\\' OR imei LIKE $4 ESCAPE '\\' OR imei2 LIKE $4 ESCAPE '\\')";
      params.push(like, barcodeLike, like, like);
    }
    if (cat !== "All") {
      if (cat === "Phones") {
        where += ` AND LOWER(TRIM(COALESCE(category,''))) != 'accessories'`;
      } else {
        where += ` AND category = $${params.length + 1}`;
        params.push(cat);
      }
    }
    // ✅ CHANGE — In-Stock pehle, Out of Stock neeche. Phir zyada stock wala pehle.
    const rows = await db.select<Product[]>(`SELECT * FROM products ${where} ORDER BY CASE WHEN stock > 0 THEN 0 ELSE 1 END, stock DESC, id DESC LIMIT ${PAGE_SIZE} OFFSET ${offset}`, params);
    setList(rows);
    const c = await db.select<{ c: number }[]>(`SELECT COUNT(*) as c FROM products ${where}`, params);
    setTotalCount(c[0]?.c ?? 0);
    const v = await db.select<{ v: number; s: number }[]>("SELECT COALESCE(SUM(cost*stock),0) as v, COALESCE(SUM(price*stock),0) as s FROM products");
    setStockValue(v[0]?.v ?? 0);
    setStockSellValue(v[0]?.s ?? 0);
    // ✅ NAYA — Sold: isi page ke products ka, product_id se
    try {
      const ids = rows.map((r) => r.id);
      const map: Record<number, number> = {};
      if (ids.length > 0) {
        const sold = await db.select<{ product_id: number; sold: number }[]>(
          `SELECT product_id, COALESCE(SUM(qty),0) as sold FROM sale_items WHERE product_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")}) GROUP BY product_id`,
          ids
        );
        for (const s of sold) map[s.product_id] = s.sold;
      }
      setSoldMap(map);
      const tot = await db.select<{ t: number }[]>("SELECT COALESCE(SUM(qty),0) as t FROM sale_items");
      setTotalSold(tot[0]?.t ?? 0);
    } catch { setSoldMap({}); }
  }

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadCategories(); void load(page, search, catFilter); },
   // eslint-disable-next-line react-hooks/exhaustive-deps
  [page, catFilter]);
  async function onSearch(q: string) { setSearch(q); setPage(0); void load(0, q, catFilter); }
  function onCat(c: string) { setCatFilter(c); setPage(0); void load(0, search, c); }
  function clearSearch() { void onSearch(""); }

  function onNameChange(name: string) {
    setForm((f) => ({ ...f, name }));
  }
  function onCategoryChange(cat: string) {
    setForm((f) => ({ ...f, category: cat }));
    if (cat !== "Other") setCustomCategory("");
  }

  async function save() {
    if (saving) return;
    if (!form.name || !form.price) return alert("Name & Price required");
     if (Number(form.price) <= 0) return alert("⛔ Sale Price 0 se zyada likho — 0 wala mobile bikega to nuksaan hoga");
    if (Number(form.cost || 0) < 0) return alert("⛔ Cost minus me nahi ho sakta");
    if (Number(form.stock || 0) < 0) return alert("⛔ Stock minus me nahi ho sakta — 0 likho agar Stock nahi hai");
    if (Number(form.warranty_days || 0) < 0) return alert("⛔ Warranty Days minus me nahi ho sakte");
    if (form.category === "Other" && !customCategory.trim()) return alert("⚠️ Brand likho — e.g. Nokia / Motorola / OnePlus");
    const cleanCat = form.category === "Other" ? customCategory.trim() : (form.category.trim() || "iPhone");
    const cleanBarcode = normalizeBarcode(form.barcode.trim());
    if (cleanBarcode) {
      const db = await getDb();
      const dup = await db.select<{ id: number; name: string }[]>(
        "SELECT id, name FROM products WHERE REPLACE(REPLACE(UPPER(TRIM(barcode)), '-', ''), ' ', '') = $1 LIMIT 1",
        [normalizeBarcode(cleanBarcode)]
      );
      if (dup.length > 0 && dup[0].id !== editId) {
        return alert(`⛔ Ye barcode pehle se "${dup[0].name}" pe hai!\n\nDo products ka barcode ek jaisa nahi ho sakta. Alag barcode scan karo.`);
      }
    }
    if (form.imei.trim()) {
      const db = await getDb();
      const dupImei = await db.select<{ id: number; name: string }[]>("SELECT id, name FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 1", [form.imei.trim()]);
      if (dupImei.length > 0 && dupImei[0].id !== editId) {
        return alert(`⛔ Ye IMEI 1 pehle se "${dupImei[0].name}" pe hai!\n\nHar mobile ka IMEI unique hota hai.`);
      }
    }
    if (form.imei2.trim()) {
      if (form.imei2.trim() === form.imei.trim()) {
        return alert(`⛔ IMEI 1 aur IMEI 2 ek jaisi nahi ho sakti!\n\nDual SIM me dono alag hoti hain.`);
      }
      const db = await getDb();
      const dupImei2 = await db.select<{ id: number; name: string }[]>("SELECT id, name FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 1", [form.imei2.trim()]);
      if (dupImei2.length > 0 && dupImei2[0].id !== editId) {
        return alert(`⛔ Ye IMEI 2 pehle se "${dupImei2[0].name}" pe hai!\n\nHar mobile ka IMEI unique hota hai.`);
      }
    }
    setSaving(true);
    try {
      await saveProduct({
        id: editId,
        name: form.name,
        price: Number(form.price),
        cost: Number(form.cost || 0),
        barcode: cleanBarcode,
        imei: form.imei.trim(),
        imei2: form.imei2.trim(),
        stock: Number(form.stock || 0),
        category: cleanCat,
        company: form.company,
        condition: form.condition,
        warranty_days: Number(form.warranty_days || 0),
        base_unit: "pcs",
      });
      setForm({ name: "", price: "", cost: "", barcode: "", imei: "", imei2: "", stock: "", category: "iPhone", company: "", condition: "Used", warranty_days: "" }); setEditId(null); setBarcodeNotice("");
      setCustomCategory("");
      setPage(0);
      setCatFilter("All");
      void load(0, search, "All"); void loadCategories();
    } finally { setSaving(false); }
  }

  function edit(p: Product) {
    setEditId(p.id); setBarcodeNotice("");
    const known = DEFAULT_CATEGORIES.includes(p.category || "iPhone");
    setForm({ name: p.name, price: String(p.price), cost: String(p.cost), barcode: p.barcode, imei: p.imei || "", imei2: p.imei2 || "", stock: String(p.stock), category: known ? (p.category || "iPhone") : "Other", company: p.company || "", condition: p.condition || "Used", warranty_days: String(p.warranty_days || "") });
    setCustomCategory(known ? "" : (p.category || ""));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditId(null); setBarcodeNotice("");
    setCustomCategory("");
    setForm({ name: "", price: "", cost: "", barcode: "", imei: "", imei2: "", stock: "", category: "iPhone", company: "", condition: "Used", warranty_days: "" });
  }

  async function del(id: number, name: string) {
    const db = await getDb();
    const used = await db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM sale_items WHERE product_id=$1", [id]);
    if ((used[0]?.c ?? 0) > 0) {
      return alert(`⛔ "${name}" delete nahi ho sakta — iski ${used[0]?.c} sale history hai.\n\nAgar bechna band karna hai to Stock 0 kar do, Edit se. Delete karne se purana hisaab kharab ho jayega.`);
    }
    setPendingDelete({ id, name });
  }

  async function doDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteProduct(pendingDelete.id);
      alert(`"${pendingDelete.name}" deleted successfully`);
      setPendingDelete(null);
      void load(); void loadCategories();
    } finally { setDeleting(false); }
  }

  const input = "bg-slate-50 border px-4 py-3 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 w-full text-sm";
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const catPill = (active: boolean) => `px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${active ? "bg-blue-700 text-white" : "bg-white border text-slate-600 hover:bg-slate-100"}`;
  const filterList = ["All", "Phones", ...allCategories];
  // ✅ NAYA — Is page ka summary
  const inStockCount = list.filter((p) => p.stock > 0).length;
  const outStockCount = list.filter((p) => p.stock <= 0).length;
  return (
    <div className="p-7">
      <div className="flex justify-between items-end gap-4">
        <div><h2 className="text-3xl font-black tracking-tight">Products</h2><p className="text-slate-500 mt-1">{totalCount.toLocaleString()} products • Stock Value (Buy) Rs {stockValue.toLocaleString()} • Sell Rs {stockSellValue.toLocaleString()} • Page {page + 1} / {totalPages} {catFilter !== "All" ? `• ${catFilter}` : ""}</p><p className="text-sm mt-1 font-bold"><span className="text-green-600">✅ In Stock: {inStockCount}</span><span className="text-slate-300 mx-1">•</span><span className="text-blue-600">❌ Out of Stock: {outStockCount}</span><span className="text-slate-300 mx-1">•</span><span className="text-emerald-600">🔥 Total Sold: {totalSold.toLocaleString()} pcs</span></p></div>
        <div className="relative w-80 shrink-0">
          <input
            className="bg-white border px-4 py-3 pr-10 rounded-xl w-full outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="🔍 Search mobile / IMEI 1 / IMEI 2 / barcode..."
            value={search}
            onChange={(e) => void onSearch(e.target.value)}
          />
          {search && (
            <button
              onClick={clearSearch}
              title="Clear Search"
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-slate-100 hover:bg-blue-100 hover:text-blue-600 text-slate-500 w-6 h-6 rounded-full text-xs font-black flex items-center justify-center transition"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 mt-4">
        {filterList.map((c) => (
          <button key={c} onClick={() => onCat(c)} className={catPill(catFilter === c)}>{c}</button>
        ))}
      </div>

      <div className="bg-white p-5 rounded-2xl border mt-4">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-black">{editId ? "✏️ Edit Product" : "➕ Add New Mobile - IMPORTED Mobile Center"}</h3>
          {form.name && <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full font-bold">{form.category === "Other" && customCategory ? customCategory : form.category} • {form.condition}</span>}
        </div>
        {barcodeNotice && <p className="bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded-xl text-sm font-bold mb-3">{barcodeNotice}</p>}
        <div className="grid grid-cols-5 gap-3">
          <input className={`${input} col-span-2`} placeholder="Mobile Name * e.g iPhone 13 / Samsung A54 / Vivo Y22" value={form.name} onChange={(e) => onNameChange(e.target.value)} />
          <select className={input} value={form.category} onChange={(e) => onCategoryChange(e.target.value)}>
  {allCategories.map((c) => (<option key={c} value={c}>{c}</option>))}
</select>
          <input className={input} placeholder="Company (optional)" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
          <input className={`${input} bg-amber-50`} placeholder="Barcode (scan se) - khaali bhi chhor sakte ho" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
        </div>
        {form.category === "Other" && (
          <div className="grid grid-cols-5 gap-3 mt-3">
            <input className={`${input} col-span-2 bg-amber-50 font-bold`} placeholder="✍️ Brand likho — e.g. Nokia / Motorola / OnePlus / Sony" value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} />
            <p className="col-span-3 flex items-center text-xs font-bold text-amber-700">👆 Yehi naam Category ban ke save hoga — upar filter me bhi aa jayega</p>
          </div>
        )}
        <div className="grid grid-cols-5 gap-3 mt-3">
          <input className={`${input} bg-blue-50`} placeholder="Sale Price *" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          <input className={input} placeholder="Cost Price" type="number" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
          <input className={input} placeholder="Stock (pcs)" type="number" step="1" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
          <select className={input} value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>
            {CONDITIONS.map((c) => (<option key={c} value={c}>{c}</option>))}
          </select>
          <input className={input} placeholder="Warranty Days e.g. 7" type="number" value={form.warranty_days} onChange={(e) => setForm({ ...form, warranty_days: e.target.value })} />
        </div>
        <div className="grid grid-cols-5 gap-3 mt-3">
          <input className={`${input} col-span-2 bg-slate-100 font-mono`} placeholder="IMEI 1 - 15 digit (SIM 1)" value={form.imei} onChange={(e) => setForm({ ...form, imei: e.target.value })} />
          <input className={`${input} col-span-2 bg-slate-100 font-mono`} placeholder="IMEI 2 - 15 digit (SIM 2 - Dual SIM wale me, Single SIM me khaali chhoro)" value={form.imei2} onChange={(e) => setForm({ ...form, imei2: e.target.value })} />
          <div className="flex items-center text-xs font-bold text-slate-500 col-span-1">
            {form.price && form.cost && Number(form.price) < Number(form.cost) ? <span className="text-blue-600">⚠️ Sell &lt; Buy — Loss hoga!</span> : form.price && form.cost ? <span className="text-blue-600">Profit Rs {Number(form.price) - Number(form.cost)} / pcs</span> : `Condition: ${form.condition} • Warranty: ${form.warranty_days || 0} din`}
          </div>
        </div>
        <div className="flex gap-2 mt-3"><button onClick={() => void save()} disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "Saving..." : editId ? "Update Product" : "+ Add Product"}</button>{editId && <button onClick={cancelEdit} className="bg-slate-100 px-6 py-3 rounded-xl font-bold">Cancel</button>}</div>
      </div>

      <div className="bg-white rounded-2xl border mt-4 overflow-hidden">
        <table className="w-full text-sm"><thead><tr className="bg-slate-50 text-left text-slate-500"><th className="px-5 py-3 font-bold">Mobile</th><th className="px-3 py-3 font-bold">Category</th><th className="px-3 py-3 font-bold">IMEI / Barcode</th><th className="px-3 py-3 font-bold">Price</th><th className="px-3 py-3 font-bold">Cost</th><th className="px-3 py-3 font-bold">Profit</th><th className="px-3 py-3 font-bold">Stock</th><th className="px-3 py-3 font-bold">Sold</th><th className="px-3 py-3 font-bold">Total Buy</th><th className="px-3 py-3 font-bold text-right">Action</th></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id} className="border-t hover:bg-slate-50"><td className="px-5 py-3 font-bold">{p.name}<p className="text-xs text-slate-400 font-normal">{p.company || ""} • {p.condition || "Used"}{p.warranty_days ? ` • ${p.warranty_days} din warranty` : ""}</p></td><td className="px-3 py-3"><span className="px-2 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">{p.category || "iPhone"}</span></td><td className="px-3 py-3 text-slate-500 font-mono text-xs">{p.imei ? `IMEI 1: ${p.imei}` : "—"}{p.imei2 ? <><br />IMEI 2: {p.imei2}</> : null}<br /><span className="text-[10px]">{p.barcode || ""}</span></td><td className="px-3 py-3 font-bold text-blue-600">Rs {p.price}</td><td className="px-3 py-3">Rs {p.cost}</td><td className="px-3 py-3 text-blue-600 font-bold">Rs {p.price - p.cost}</td><td className="px-3 py-3"><span className={`px-2.5 py-1 rounded-full text-xs font-bold ${p.stock <= 0 ? "bg-blue-100 text-blue-700" : p.stock <= 5 ? "bg-amber-100 text-amber-700" : "bg-green-100 text-green-700"}`}>{p.stock <= 0 ? "Out of Stock" : `${p.stock} pcs in stock`}</span></td><td className="px-3 py-3"><span className={`px-2.5 py-1 rounded-full text-xs font-bold ${(soldMap[p.id] ?? 0) > 0 ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{soldMap[p.id] ?? 0} pcs sold</span></td><td className="px-3 py-3 font-bold text-slate-700">Rs {(p.cost * Math.max(0, p.stock)).toLocaleString()}</td><td className="px-3 py-3 text-right whitespace-nowrap"><button onClick={() => edit(p)} className="bg-blue-50 text-blue-700 px-3 py-1.5 rounded-lg font-bold mr-2">Edit</button><button onClick={() => setHistoryProduct({ id: p.id, name: p.name })} className="bg-violet-100 text-violet-700 hover:bg-violet-200 px-3 py-1.5 rounded-lg font-bold mr-2">History</button><button onClick={() => void del(p.id, p.name)} className="bg-red-50 text-red-600 hover:bg-red-100 px-3 py-1.5 rounded-lg font-bold">Delete</button></td></tr>
          ))}</tbody></table>
        {list.length === 0 && <p className="p-8 text-center text-slate-400">No products found — {catFilter !== "All" ? `Is category (${catFilter}) me koi mobile nahi` : "Add karo"}</p>}
        <div className="flex justify-between items-center p-4 border-t">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="bg-slate-100 px-4 py-2 rounded-lg font-bold disabled:opacity-40">← Previous</button>
          <span className="font-bold text-sm">Page {page + 1} / {totalPages} • Showing {list.length} of {totalCount.toLocaleString()}</span>
          <button disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)} className="bg-slate-100 px-4 py-2 rounded-lg font-bold disabled:opacity-40">Next →</button>
        </div>
      </div>

      {pendingDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">⚠️</p>
            <p className="font-black text-center mt-2 text-lg">&quot;{pendingDelete.name}&quot; DELETE karna hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Ye wapis nahi aayega. Pakka?</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingDelete(null)} disabled={deleting} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Nahi</button>
              <button onClick={() => void doDelete()} disabled={deleting} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deleting ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button>
            </div>
          </div>
        </div>
      )}

      {historyProduct && (
        <ProductHistoryModal
          productId={historyProduct.id}
          productName={historyProduct.name}
          onClose={() => setHistoryProduct(null)}
        />
      )}
    </div>
  );
}