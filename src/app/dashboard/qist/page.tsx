"use client";
import { useEffect, useState } from "react";
import { getDb, createQistSale, payQist, deleteInstallment, processReturn, SHOP, WUSOOL_REASONS, wusoolReasonLabel, type Installment, type Product, type Sale, type SaleItem } from "@/lib/db";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";

function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `IMEI 1: ${a} • IMEI 2: ${b}`;
  if (a) return `IMEI 1: ${a}`;
  if (b) return `IMEI 2: ${b}`;
  return "";
}
function waNumber(phone?: string): string {
  let p = (phone || "").replace(/\D/g, "");
  if (!p) return "";
  if (p.startsWith("0")) p = "92" + p.slice(1);
  if (p.length === 10) return "92" + p;
  return p;
}
// ✅ Excel helpers — same jaisa Khata / Qarz page me hai
function excelPhone(p?: string) { return (p || "").replace(/\D/g, ""); }
function excelDate(d?: string) { return (d || "").slice(0, 10); }
function cleanReason(s: string) { return (s || "").replace(/[^\x00-\x7F]/g, "").replace(/\s+/g, " ").trim(); }
async function downloadExcel(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return alert("Export ke liye koi data nahi hai");
  const headers = Object.keys(rows[0]);
  const widths: Record<string, number> = {
    "Naam": 150, "Phone": 140, "Model": 180, "IMEI": 280, "Date": 115,
    "Type": 130, "Reason / Wajah": 280, "Amount": 110,
    "Total Price": 120, "Advance": 110, "Baqi": 120, "Paid Qist": 90, "Har Qist": 110, "Status": 90,
  };
  const esc = (v: string | number) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cols = headers.map((h) => `<col width="${widths[h] || 120}">`).join("");
  const head = headers.map((h) => `<th style="background:#0f172a;color:#fff;font-weight:bold;padding:6px;border:1px solid #999;text-align:left;">${esc(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${headers.map((h) => {
    const isText = h === "Phone" || h === "IMEI" || h === "Date";
    return `<td style="padding:6px;border:1px solid #ccc;${isText ? "mso-number-format:\\@;" : ""}">${esc(r[h])}</td>`;
  }).join("")}</tr>`).join("");
  const html = `<html><head><meta charset="utf-8"></head><body><table><colgroup>${cols}</colgroup><tr>${head}</tr>${body}</table></body></html>`;
  try {
    const path = await invoke<string>("export_csv", { filename: `${filename}-${new Date().toISOString().slice(0, 10)}.xls`, content: html });
    alert(`✅ Excel save ho gayi:\n${path}\nAb kholo — sab columns poore dikhenge`);
  } catch (e) {
    if (String(e) === "Cancelled") return;
    alert("Fail: " + String(e));
  }
}

type InstallmentWithPhone = Installment & { phone?: string };
async function shareQistWhatsApp(i: InstallmentWithPhone) {
  const num = waNumber(i.phone);
  if (!num) return alert("Is customer ka Phone number nahi mila — Customer ka phone Khata / Customers se check karo");
  const msg =
`Assalam-o-Alaikum ${i.customer_name} — ${SHOP.name}
📱 Qist Hisab:

Phone: ${i.phone_model}${i.imei ? `\n${imeiLabel(i.imei, i.imei2)}` : ""}
Total Price: Rs ${i.total_price.toLocaleString()}
Advance: Rs ${i.advance.toLocaleString()}
Jama Qistein: ${i.paid_qists}/${i.total_qists}
*Baaki: Rs ${i.remaining.toLocaleString()}*
${i.next_due_date ? `Agli Qist: ${i.next_due_date} — Rs ${i.qist_amount.toLocaleString()}` : ""}

Shukriya — ${SHOP.owner} (${SHOP.phone})`;
  try { await openUrl(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`); }
  catch (e) { alert("WhatsApp nahi khula: " + String(e)); }
}

export default function QistPage() {
  const [list, setList] = useState<InstallmentWithPhone[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "clear" | "late">("all");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [payAmt, setPayAmt] = useState<Record<number, string>>({});
  const [payReason, setPayReason] = useState<Record<number, string>>({});
  const [payDetail, setPayDetail] = useState<Record<number, string>>({});
  const [exporting, setExporting] = useState(false);
  const [stockList, setStockList] = useState<Product[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [cnic, setCnic] = useState("");
  const [address, setAddress] = useState("");
  const [guarantorName, setGuarantorName] = useState("");
  const [guarantorPhone, setGuarantorPhone] = useState("");
  const [phoneModel, setPhoneModel] = useState("");
  const [imei, setImei] = useState("");
  const [imei2, setImei2] = useState("");
  const [totalPrice, setTotalPrice] = useState("");
  const [advance, setAdvance] = useState("");
  const [qistAmount, setQistAmount] = useState("");
  const [totalQists, setTotalQists] = useState("5");
  const [pendingSave, setPendingSave] = useState(false);
  const [pendingPay, setPendingPay] = useState<{ inst: Installment; amt: number; reason: string; detail: string; label: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Installment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingReturn, setPendingReturn] = useState<Installment | null>(null);
  const [returning, setReturning] = useState(false);

async function load() {
  const db = await getDb();
  const insts = await db.select<Installment[]>("SELECT * FROM installments ORDER BY status='active' DESC, next_due_date ASC, id DESC");
  const custs = await db.select<{ id: number; phone: string }[]>("SELECT id, phone FROM customers");
  const phoneById = new Map(custs.map((c) => [c.id, c.phone]));
  const withPhone: InstallmentWithPhone[] = insts.map((x) => ({ ...x, phone: phoneById.get(x.customer_id) || "" }));
  setList(withPhone);
  setStockList(await db.select<Product[]>("SELECT * FROM products WHERE stock > 0 ORDER BY name ASC"));
}
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const norm = (v: string) => v.toLowerCase().replace(/[\s-]+/g, "");
  const qModel = phoneModel.trim().toLowerCase();
  const qModelNorm = norm(phoneModel);
  const suggestions = !qModel ? stockList.slice(0, 5) : stockList.filter((p) =>
    p.name.toLowerCase().includes(qModel) || norm(p.name).includes(qModelNorm) || (p.imei || "").toLowerCase().includes(qModel) || (p.imei2 || "").toLowerCase().includes(qModel)
  ).slice(0, 5);

  function pickPhone(p: Product) {
    setPhoneModel(p.name);
    setImei(p.imei || "");
    setImei2(p.imei2 || "");
    setTotalPrice(String(p.price || ""));
    setShowSuggest(false);
  }

  const remainingCalc = Math.max(0, Number(totalPrice || 0) - Number(advance || 0));
  const autoQist = remainingCalc > 0 && totalQists ? Math.ceil(remainingCalc / Number(totalQists || 1)) : 0;

  function save() {
    if (saving) return;
    if (!customerName.trim()) return alert("Customer naam likho");
    if (!phoneModel.trim()) return alert("Mobile model likho — e.g. iPhone 13");
    if (!totalPrice || Number(totalPrice) <= 0) return alert("Total Price likho");
    if (Number(advance || 0) >= Number(totalPrice)) return alert("Advance Total se kam hona chahiye");
    if (imei2.trim() && imei2.trim() === imei.trim()) return alert("⛔ IMEI 1 aur IMEI 2 ek jaisi nahi ho sakti!");
    const qAmt = Number(qistAmount || autoQist);
    if (!qAmt || qAmt <= 0) return alert("Qist Amount likho");
    setPendingSave(true);
  }
  async function doSave() {
    if (!pendingSave || saving) return;
    const qAmt = Number(qistAmount || autoQist);
    setSaving(true);
    try {
      await createQistSale({
        customerName, phone, cnic, address,
        guarantorName, guarantorPhone,
        phoneModel, imei, imei2,
        totalPrice: Number(totalPrice), advance: Number(advance || 0),
        qistAmount: qAmt, totalQists: Number(totalQists || 1),
      });
      alert(`✅ Qist Sale ho gayi — ${phoneModel} • Baqi Rs ${remainingCalc}`);
      setPendingSave(false);
      setCustomerName(""); setPhone(""); setCnic(""); setAddress(""); setGuarantorName(""); setGuarantorPhone("");
      setPhoneModel(""); setImei(""); setImei2(""); setTotalPrice(""); setAdvance(""); setQistAmount(""); setTotalQists("5");
      setShowForm(false);
      void load();
    } catch (e) { alert("Qist fail: " + String(e)); }
    finally { setSaving(false); }
  }

  function doPayQist(inst: Installment) {
    const amt = Number(payAmt[inst.id] || inst.qist_amount || 0);
    if (!amt || amt <= 0) return alert("Qist amount likho");
    if (amt > inst.remaining) return alert(`Baqi sirf Rs ${inst.remaining} hai`);
    const reason = (payReason[inst.id] || "phone").trim() || "phone";
    const detail = (payDetail[inst.id] || "").trim();
    if (reason === "other" && !detail) return alert("Other me detail likho — e.g. Charger ka paisa");
    if (reason === "accessories" && !detail) return alert("Accessories me detail likho — Kya tha? e.g. Charger, Cover");
    if (reason === "cash_udhar") return alert("💸 Cash Udhar ka Wusool yahan se nahi hoga — Cash Udhar wale page se karo.");
    setPendingPay({ inst, amt, reason, detail, label: wusoolReasonLabel(reason) });
  }
  async function doConfirmPayQist() {
    if (!pendingPay || paying) return;
    const { inst, amt, reason, detail, label } = pendingPay;
    setPaying(true);
    try {
      await payQist(inst.id, amt, reason, detail);
      alert(`✅ Qist Rs ${amt} wusool ho gayi — ${label}`);
      setPendingPay(null);
      setPayAmt((m) => ({ ...m, [inst.id]: "" }));
      setPayReason((m) => ({ ...m, [inst.id]: "" }));
      setPayDetail((m) => ({ ...m, [inst.id]: "" }));
      void load();
    } catch (e) { alert("Qist fail: " + String(e)); }
    finally { setPaying(false); }
  }

  function doDeleteQist(inst: Installment) {
    if (inst.remaining > 0) return alert(`Baqi Rs ${inst.remaining} hai — pehle poora Wusool karo, phir Delete hoga`);
    setPendingDelete(inst);
  }
  async function doConfirmDeleteQist() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteInstallment(pendingDelete.id);
      alert("✅ Qist entry delete ho gayi");
      setPendingDelete(null);
      void load();
    } catch (e) { alert("Delete fail: " + String(e)); }
    finally { setDeleting(false); }
  }

  function doReturnQist(inst: Installment) {
    if (inst.status !== "active") return alert("Sirf Active Qist ka phone Return hoga");
    setPendingReturn(inst);
  }
  async function doConfirmReturnQist() {
    if (!pendingReturn || returning) return;
    const inst = pendingReturn;
    setReturning(true);
    try {
      const db = await getDb();
      let sale: Sale | null = null;
      if (inst.imei?.trim()) {
        const byImei = await db.select<Sale[]>("SELECT * FROM sales WHERE customer_id=$1 AND type='qist' AND imei=$2 ORDER BY id DESC LIMIT 1", [inst.customer_id, inst.imei.trim()]);
        if (byImei.length > 0) sale = byImei[0];
      }
      if (!sale) {
        const byCust = await db.select<Sale[]>("SELECT * FROM sales WHERE customer_id=$1 AND type='qist' ORDER BY id DESC LIMIT 1", [inst.customer_id]);
        if (byCust.length > 0) sale = byCust[0];
      }
      if (!sale) throw new Error("Is Qist ka Bill nahi mila — History se Return karo");
      const items = await db.select<SaleItem[]>("SELECT * FROM sale_items WHERE sale_id=$1 ORDER BY id ASC", [sale.id]);
      const item = items.find((x) => x.product_name === inst.phone_model) || items[0];
      if (!item) throw new Error("Bill me item nahi mila — History se Return karo");
      await processReturn({
        saleId: sale.id, itemId: item.id,
        productId: item.product_id ?? null, productName: item.product_name,
        qty: 1, itemQty: item.qty, price: item.price, cost: item.cost ?? item.price,
        saleType: "qist", customerId: inst.customer_id,
        saleTotal: sale.total, saleProfit: sale.profit ?? 0,
        unitFactor: 1,
      });
      alert(`✅ ${inst.phone_model} Return ho gaya — Stock wapis aaya • Qist + Khata kam ho gaya`);
      setPendingReturn(null);
      void load();
    } catch (e) { alert("Return fail: " + String(e)); }
    finally { setReturning(false); }
  }

  const today = (() => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    })();
  const q = search.trim().toLowerCase();
  const qNorm = q.replace(/[\s-]+/g, "");
  const filtered = list.filter((i) => {
    if (filter === "active" && i.status !== "active") return false;
    if (filter === "clear" && i.status !== "clear") return false;
    if (filter === "late" && !(i.status === "active" && i.next_due_date && i.next_due_date < today)) return false;
    if (!q) return true;
    return i.customer_name.toLowerCase().includes(q) || norm(i.customer_name).includes(qNorm) || i.phone_model.toLowerCase().includes(q) || norm(i.phone_model).includes(qNorm) || (i.imei || "").toLowerCase().includes(q) || (i.imei2 || "").toLowerCase().includes(q);
  });

  // ✅ NAYA — Qist Excel — filtered list hi jayegi
  async function exportQist() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: Record<string, string | number>[] = [];
      for (const i of filtered) {
        rows.push({
          "Naam": i.customer_name,
          "Phone": excelPhone(i.phone),
          "Model": cleanReason(i.phone_model),
          "IMEI": imeiLabel(i.imei, i.imei2),
          "Date": excelDate(i.next_due_date),
          "Type": "Qist Sale",
          "Reason / Wajah": cleanReason(`Qist ${i.paid_qists}/${i.total_qists} paid`),
          "Amount": i.total_price,
          "Total Price": i.total_price,
          "Advance": i.advance,
          "Baqi": i.remaining,
          "Paid Qist": i.paid_qists,
          "Har Qist": i.qist_amount,
          "Status": i.status,
        });
      }
      await downloadExcel("Qist-Report", rows);
    } finally { setExporting(false); }
  }

  const totalBaqi = list.filter((i) => i.status === "active").reduce((a, i) => a + i.remaining, 0);
  const todayDue = list.filter((i) => i.status === "active" && i.next_due_date === today).length;
  const late = list.filter((i) => i.status === "active" && i.next_due_date && i.next_due_date < today).length;
  const pill = (active: boolean) => `px-4 py-1.5 rounded-full text-sm font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`;
  const input = "bg-white border px-3 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-amber-500 w-full text-sm";

  return (
    <div className="p-6 max-w-5xl mx-auto w-full">
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-black">📅 Qist / Installment — {SHOP.name}</h1>
          <p className="text-xs text-slate-500 mt-1">Total Baqi: Rs {totalBaqi.toLocaleString()} • Aaj Due: {todayDue} • Late: {late} • Total {list.length}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => void exportQist()} disabled={exporting} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{exporting ? "⏳ Saving..." : "📥 Excel"}</button>
          <button onClick={() => setShowForm(!showForm)} className="bg-amber-500 hover:bg-amber-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm">{showForm ? "✕ Band Karo" : "➕ Nayi Qist Sale"}</button>
        </div>
      </div>

      {showForm && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl mt-4 space-y-3">
          <h3 className="font-black">➕ Nayi Qist Sale</h3>
          <div className="grid grid-cols-2 gap-3">
            <input className={input} placeholder="👤 Customer Naam *" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            <input className={input} placeholder="📞 Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <input className={input} placeholder="🪪 CNIC" value={cnic} onChange={(e) => setCnic(e.target.value)} />
            <input className={input} placeholder="🏠 Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <input className={input} placeholder="👤 Guarantor Naam" value={guarantorName} onChange={(e) => setGuarantorName(e.target.value)} />
            <input className={input} placeholder="📞 Guarantor Phone" value={guarantorPhone} onChange={(e) => setGuarantorPhone(e.target.value)} />
            <div className="relative">
              <input
                className={input}
                placeholder="📱 Mobile Model * e.g. iPhone 13 — type karo, neeche se select karo"
                value={phoneModel}
                onChange={(e) => { setPhoneModel(e.target.value); setShowSuggest(true); }}
                onFocus={() => setShowSuggest(true)}
                onBlur={() => setTimeout(() => setShowSuggest(false), 200)}
              />
              {showSuggest && suggestions.length > 0 && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border rounded-xl shadow-xl overflow-hidden">
                  {suggestions.map((p) => (
                    <button key={p.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pickPhone(p)} className="w-full text-left px-3 py-2.5 hover:bg-amber-50 border-b last:border-b-0">
                      <p className="font-bold text-sm">{p.name}</p>
                      <p className="text-[11px] text-slate-500">Rs {Number(p.price).toLocaleString()} • Stock {p.stock} pcs {imeiLabel(p.imei, p.imei2) ? `• ${imeiLabel(p.imei, p.imei2)}` : "• IMEI nahi hai"}</p>
                    </button>
                  ))}
                </div>
              )}
              {showSuggest && qModel && suggestions.length === 0 && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border rounded-xl shadow-xl px-3 py-2.5 text-xs font-bold text-red-600">⚠️ Ye phone Stock me nahi hai — pehle Products me add karo</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input className={`${input} font-mono`} placeholder="IMEI 1 — phone select karte hi khud aa jayega" value={imei} onChange={(e) => setImei(e.target.value)} />
              <input className={`${input} font-mono`} placeholder="IMEI 2 — Dual SIM wale me, Single SIM me khaali chhoro" value={imei2} onChange={(e) => setImei2(e.target.value)} />
            </div>
            <input className={`${input} bg-blue-50 font-black`} placeholder="💰 Total Price *" type="number" value={totalPrice} onChange={(e) => setTotalPrice(e.target.value)} />
            <input className={input} placeholder="💵 Advance" type="number" value={advance} onChange={(e) => setAdvance(e.target.value)} />
            <input className={input} placeholder={`Har Qist — Auto Rs ${autoQist} (badal sakte ho)`} type="number" value={qistAmount} onChange={(e) => setQistAmount(e.target.value)} />
            <input className={input} placeholder="Kitni Qistein? e.g. 5" type="number" value={totalQists} onChange={(e) => setTotalQists(e.target.value)} />
          </div>
          <div className="bg-white border rounded-xl p-3 text-sm font-bold flex justify-between">
            <span>Baqi: Rs {remainingCalc.toLocaleString()}</span>
            <span>Har Qist: Rs {(Number(qistAmount || autoQist) || 0).toLocaleString()} x {totalQists}</span>
            <span>Pehli Qist: Agle Mahine</span>
          </div>
          <button onClick={() => save()} disabled={saving} className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Qist Sale Save Karo"}</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border p-4 mt-4">
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setFilter("all")} className={pill(filter === "all")}>Sab</button>
          <button onClick={() => setFilter("active")} className={pill(filter === "active")}>Active</button>
          <button onClick={() => setFilter("late")} className={pill(filter === "late")}>Late ⚠️</button>
          <button onClick={() => setFilter("clear")} className={pill(filter === "clear")}>Clear ✅</button>
        </div>
        <input className="w-full bg-slate-50 border px-4 py-3 rounded-xl mt-3 outline-none text-sm" placeholder="🔍 Search naam / mobile / IMEI 1 / IMEI 2..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="space-y-3 mt-4">
        {filtered.map((i) => {
          const isLate = i.status === "active" && i.next_due_date && i.next_due_date < today;
          const isToday = i.status === "active" && i.next_due_date === today;
          const progress = i.total_price > 0 ? Math.round(((i.total_price - i.remaining) / i.total_price) * 100) : 0;
          const reasonVal = payReason[i.id] || "phone";
          return (
            <div key={i.id} className="bg-white rounded-2xl border p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-black">{i.customer_name} <span className="text-slate-400 text-xs">#{i.id}</span></p>
                  <p className="text-xs text-slate-500">{i.phone_model} {imeiLabel(i.imei, i.imei2) ? `• ${imeiLabel(i.imei, i.imei2)}` : ""}</p>
                  <p className="text-xs mt-1">Total Rs {i.total_price.toLocaleString()} • Advance Rs {i.advance.toLocaleString()} • <span className="text-red-600 font-bold">Baqi Rs {i.remaining.toLocaleString()}</span></p>
                  <p className="text-xs text-slate-500">Qist {i.paid_qists}/{i.total_qists} paid • Har Qist Rs {i.qist_amount.toLocaleString()} • Agli Due: {i.next_due_date || "-"}</p>
                </div>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${i.status === "clear" ? "bg-emerald-100 text-emerald-700" : isLate ? "bg-red-100 text-red-700" : isToday ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"}`}>
                  {i.status === "clear" ? "✅ Clear" : isLate ? "⚠️ Late" : isToday ? "📅 Aaj Due" : "Active"}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full mt-3 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${progress}%` }} /></div>
              <p className="text-[11px] text-slate-400 mt-1">{progress}% paid</p>
              {i.status === "active" && (
                <div className="space-y-2 mt-3">
                  <div className="flex gap-2">
                    <input type="number" className="flex-1 bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder={`Qist Amount — ${i.qist_amount}`} value={payAmt[i.id] || ""} onChange={(e) => setPayAmt((m) => ({ ...m, [i.id]: e.target.value }))} />
                    <button onClick={() => doPayQist(i)} className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">💰 Qist Wusool</button>
                    <button onClick={() => void shareQistWhatsApp(i)} disabled={!waNumber(i.phone)} className="bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">💬 WhatsApp</button>
                  </div>
                  <select value={reasonVal} onChange={(e) => setPayReason((m) => ({ ...m, [i.id]: e.target.value }))} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none">
                    <option value="">⚠️ Reason Select Karo — Ye paisa kis cheez ka hai?</option>
                    {WUSOOL_REASONS.filter((r) => r.value !== "cash_udhar").map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}
                  </select>
                  {(reasonVal === "other" || reasonVal === "accessories") && (
                    <input value={payDetail[i.id] || ""} onChange={(e) => setPayDetail((m) => ({ ...m, [i.id]: e.target.value }))} placeholder={reasonVal === "accessories" ? "🎧 Kya tha? e.g. Charger, Cover" : "📝 Detail likho — e.g. Charger ka paisa"} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                  )}
                  <button onClick={() => doReturnQist(i)} className="w-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 py-2.5 rounded-xl font-bold text-sm">↩️ Phone Return Karo — Stock Wapis Aayega</button>
                </div>
              )}
              {i.remaining === 0 && (
                <button onClick={() => doDeleteQist(i)} className="w-full mt-2 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 py-2 rounded-xl font-bold text-sm">🗑️ Delete Entry</button>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border p-10 text-center">
            <p className="text-4xl">📅</p>
            <p className="font-bold mt-2">Koi Qist nahi mili</p>
            <p className="text-slate-500 text-sm">Upar wale button se nayi Qist Sale karo.</p>
          </div>
        )}
      </div>

      {pendingSave && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">📅</p>
            <p className="font-black text-center mt-2 text-lg">{customerName} ko {phoneModel} Qist pe dena hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Total Rs {totalPrice} • Advance Rs {advance || 0} • Baqi Rs {remainingCalc} • Har Qist Rs {Number(qistAmount || autoQist)} x {totalQists}{imeiLabel(imei, imei2) ? <><br />{imeiLabel(imei, imei2)}</> : null}</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingSave(false)} disabled={saving} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doSave()} disabled={saving} className="flex-1 bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Haan, Qist Sale Karo"}</button>
            </div>
          </div>
        </div>
      )}
      {pendingPay && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">💰</p>
            <p className="font-black text-center mt-2 text-lg">{pendingPay.inst.customer_name} ki Qist Rs {pendingPay.amt} wusool karni hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Reason: {pendingPay.label}{pendingPay.detail ? ` - ${pendingPay.detail}` : ""}<br />Phone: {pendingPay.inst.phone_model}<br />Baqi Rs {pendingPay.inst.remaining - pendingPay.amt} reh jayega</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingPay(null)} disabled={paying} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doConfirmPayQist()} disabled={paying} className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{paying ? "⏳ Saving..." : "✅ Haan, Wusool Karo"}</button>
            </div>
          </div>
        </div>
      )}
      {pendingDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">⚠️</p>
            <p className="font-black text-center mt-2 text-lg">{pendingDelete.customer_name} ki Qist entry DELETE karni hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Ye wapas nahi aayegi. Baqi Rs {pendingDelete.remaining} hai.</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingDelete(null)} disabled={deleting} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doConfirmDeleteQist()} disabled={deleting} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deleting ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button>
            </div>
          </div>
        </div>
      )}
      {pendingReturn && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">↩️</p>
            <p className="font-black text-center mt-2 text-lg">{pendingReturn.phone_model} Return karna hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Customer: {pendingReturn.customer_name}<br />{imeiLabel(pendingReturn.imei, pendingReturn.imei2)}<br />Stock wapis aayega • Qist + Khata kam hoga<br />Advance / pehli Qistein wapis deni hongi — apne hisaab se de do</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingReturn(null)} disabled={returning} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doConfirmReturnQist()} disabled={returning} className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{returning ? "⏳ Returning..." : "✅ Haan, Return Karo"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}