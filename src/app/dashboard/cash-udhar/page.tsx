"use client";
import { useEffect, useMemo, useState } from "react";
import { getDb, addCashUdhar, addMoreCashUdhar, addKhataPayment, deleteKhataEntry, updateKhataEntry, updateCustomer, CASH_UDHAR_REASONS, cashUdharReasonLabel, SHOP, type Customer, type KhataEntry } from "@/lib/db";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
type Period = "today" | "week" | "month" | "year" | "all";

function localDate(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fmtDT(d: string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
}
function waNumber(phone?: string): string {
  let p = (phone || "").replace(/\D/g, "");
  if (!p) return "";
  if (p.startsWith("0")) p = "92" + p.slice(1);
  if (p.length === 10) return "92" + p;
  return p;
}
function excelPhone(p?: string) { return (p || "").replace(/\D/g, ""); }
function excelDate(d?: string) { return (d || "").slice(0, 10); }
function cleanReason(s: string) { return (s || "").replace(/[^\x00-\x7F]/g, "").replace(/\s+/g, " ").trim(); }

async function downloadExcel(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return alert("Export ke liye koi data nahi hai");
  const headers = Object.keys(rows[0]);
  const widths: Record<string, number> = {
    "Naam": 150, "Phone": 140, "CNIC": 140, "Date": 115,
    "Type": 130, "Reason / Wajah": 280, "Amount": 110,
    "Total Dena Tha": 120, "De Diya": 110, "Baqi Dena Hai": 120,
    "Total Diya": 110, "Total Wusool": 120, "Cash Baqi": 110, "Status": 90,
  };
  const esc = (v: string | number) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cols = headers.map((h) => `<col width="${widths[h] || 120}">`).join("");
  const head = headers.map((h) => `<th style="background:#0f172a;color:#fff;font-weight:bold;padding:6px;border:1px solid #999;text-align:left;">${esc(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${headers.map((h) => {
    const isText = h === "Phone" || h === "CNIC" || h === "Date";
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

async function shareCashUdharWhatsApp(c: CashCust) {
  const num = waNumber(c.phone);
  if (!num) return alert("Is bande ka Phone number nahi hai");
  const lastDiya = c.entries.find((k) => k.type === "udhar");
  const reasonText = lastDiya?.note ? `\nReason: ${lastDiya.note}` : "";
  const msg = `Assalam-o-Alaikum ${c.name} — ${SHOP.name}\n💸 Cash Udhar Hisab:${reasonText}\n\nTotal Diya: Rs ${c.given.toLocaleString()}\nTotal Wusool: Rs ${c.wusool.toLocaleString()}\n*Cash Baqi: Rs ${c.baqi.toLocaleString()}*\n\nShukriya — ${SHOP.owner} (${SHOP.phone})`;
  try { await openUrl(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`); }
  catch (e) { alert("WhatsApp nahi khula: " + String(e)); }
}

type CashCust = Customer & { given: number; wusool: number; baqi: number; entries: KhataEntry[] };

export default function CashUdharPage() {
  const [list, setList] = useState<CashCust[]>([]);
  const [period, setPeriod] = useState<Period>("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [cnic, setCnic] = useState("");
  const [address, setAddress] = useState("");
  const [guarantor, setGuarantor] = useState("");
  const [guarantorPhone, setGuarantorPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [cashReason, setCashReason] = useState("");
  const [cashReasonDetail, setCashReasonDetail] = useState("");
  const [pay, setPay] = useState<Record<number, string>>({});
  const [paying, setPaying] = useState<number | null>(null);
  const [payReason, setPayReason] = useState<Record<number, string>>({});
  const [payReasonDetail, setPayReasonDetail] = useState<Record<number, string>>({});
  const [moreAmt, setMoreAmt] = useState<Record<number, string>>({});
  const [moreReasonDetail, setMoreReasonDetail] = useState<Record<number, string>>({});
  const [addingMore, setAddingMore] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingSave, setPendingSave] = useState(false);
  const [pendingWusool, setPendingWusool] = useState<{ c: CashCust; amt: number; reasonLabel: string } | null>(null);
  const [pendingDeleteWusool, setPendingDeleteWusool] = useState<{ id: number; amount: number } | null>(null);
  const [deletingWusool, setDeletingWusool] = useState(false);
  const [exporting, setExporting] = useState(false);

  // ✅ NAYA — Customer Edit — Naam / Phone / CNIC / Address
  const [editingCust, setEditingCust] = useState<number | null>(null);
  const [editCustName, setEditCustName] = useState("");
  const [editCustPhone, setEditCustPhone] = useState("");
  const [editCustCnic, setEditCustCnic] = useState("");
  const [editCustAddress, setEditCustAddress] = useState("");
  const [editCustGuarantor, setEditCustGuarantor] = useState("");
  const [editCustGuarantorPhone, setEditCustGuarantorPhone] = useState("");
  const [savingCustEdit, setSavingCustEdit] = useState(false);

  async function load() {
    const db = await getDb();
    const custs = await db.select<Customer[]>("SELECT * FROM customers ORDER BY id DESC");
    const khata = await db.select<KhataEntry[]>("SELECT * FROM khata WHERE reason='cash_udhar' ORDER BY id DESC");
    const byCust = new Map<number, KhataEntry[]>();
    for (const k of khata) { const arr = byCust.get(k.customer_id) ?? []; arr.push(k); byCust.set(k.customer_id, arr); }
    const full: CashCust[] = custs.map((c) => {
      const entries = byCust.get(c.id) ?? [];
      const given = entries.filter((k) => k.type === "udhar").reduce((a, k) => a + k.amount, 0);
      const wusool = entries.filter((k) => k.type === "paid" || k.type === "wusool").reduce((a, k) => a + k.amount, 0);
      return { ...c, given, wusool, baqi: Math.max(0, given - wusool), entries };
    }).filter((c) => c.entries.length > 0);
    setList(full);
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const q = search.trim().toLowerCase();
  const filtered = !q ? list : list.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || "").includes(q) || (c.cnic || "").includes(q));

  async function exportCashUdhar() {
  if (exporting) return;
  setExporting(true);
  try {
    const rows: Record<string, string | number>[] = [];
    for (const c of filtered) {
      // ✅ FIX — Jo period screen pe hai, wahi Excel me jayega
      for (const k of c.entries.filter((e) => inPeriod(e.created_at))) {
        const isAur = (k.note || "").includes("Aur Diya");
        rows.push({
          "Naam": c.name,
          "Phone": excelPhone(c.phone),
          "CNIC": excelPhone(c.cnic),
          "Date": excelDate(k.created_at),
          "Type": k.type === "udhar" ? (isAur ? "Aur Diya" : "Cash Diya") : "Cash Wusool",
          "Reason / Wajah": cleanReason(k.note || ""),
          "Amount": k.amount,
          "Total Diya": c.given,
          "Total Wusool": c.wusool,
          "Cash Baqi": c.baqi,
        });
      }
    }
    await downloadExcel("Cash-Udhar-Report", rows);
  } finally { setExporting(false); }
}

  async function doAddMore(c: CashCust) {
    if (addingMore !== null) return;
    const amt = Number(moreAmt[c.id] || 0);
    if (!amt || amt <= 0) return alert("Pehle raqam likho — e.g. 50000");
    const reasonText = (moreReasonDetail[c.id] || "").trim();
    if (!reasonText) return alert("⚠️ Reason likho — Kis kaam ke liye dobara diya? e.g. Bike lena hai");
    setAddingMore(c.id);
    try {
      await addMoreCashUdhar(c.id, amt, `Aur Diya | Reason: ${reasonText}`);
      setMoreAmt((m) => ({ ...m, [c.id]: "" }));
      setMoreReasonDetail((m) => ({ ...m, [c.id]: "" }));
      alert(`✅ ${c.name} ko aur Rs ${amt.toLocaleString()} de diya — Reason: ${reasonText} — Baqi ab Rs ${(c.baqi + amt).toLocaleString()}`);
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setAddingMore(null); }
  }

  function save() {
    if (saving) return;
    if (!name.trim()) return alert("Naam likho");
    if (!amount || Number(amount) <= 0) return alert("Kitna Cash diya?");
    if (!cashReason) return alert("⚠️ Reason select karo — Kis kaam ke liye Cash liya?");
    if (cashReason === "other" && !cashReasonDetail.trim()) return alert("Other me detail likho — Kis kaam ke liye?");
    setPendingSave(true);
  }
  async function doSave() {
    if (!pendingSave || saving) return;
    setSaving(true);
    try {
      const extra = [cnic ? `CNIC: ${cnic}` : "", address ? `Address: ${address}` : "", guarantor ? `Guarantor: ${guarantor} (${guarantorPhone})` : "", note].filter(Boolean).join(" | ");
      // ✅ Other ho to detail bhejo, warna reason value bhejo — db me label ban jayega
      const purposeToSend = cashReason === "other" ? cashReasonDetail.trim() : cashReason;
      await addCashUdhar(name, phone, Number(amount), extra || "Cash Udhar diya", { cnic, address, guarantor_name: guarantor, guarantor_phone: guarantorPhone }, date, purposeToSend);
      const reasonLabel = cashReason === "other" ? cashReasonDetail.trim() : cashUdharReasonLabel(cashReason);
      alert(`✅ ${name} ko Rs ${amount} cash udhar de diya — ${reasonLabel}`);
      setPendingSave(false);
      setName(""); setPhone(""); setCnic(""); setAddress(""); setGuarantor(""); setGuarantorPhone(""); setAmount(""); setNote(""); setDate(""); setCashReason(""); setCashReasonDetail(""); setShowForm(false);
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSaving(false); }
  }

  // ✅ Customer Edit — Save
  async function doSaveCustEdit(id: number) {
    if (savingCustEdit) return;
    if (!editCustName.trim()) return alert("Naam likho");
    setSavingCustEdit(true);
    try {
      await updateCustomer(id, { name: editCustName, phone: editCustPhone, cnic: editCustCnic, address: editCustAddress, guarantor_name: editCustGuarantor, guarantor_phone: editCustGuarantorPhone });
      setEditingCust(null);
      alert("✅ Naam / Phone Edit ho gaya — Baqi hisaab same rahega");
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingCustEdit(false); }
  }
  function startCustEdit(c: CashCust) {
    setEditingCust(c.id);
    setEditCustName(c.name);
    setEditCustPhone(c.phone || "");
    setEditCustCnic(c.cnic || "");
    setEditCustAddress(c.address || "");
    setEditCustGuarantor(c.guarantor_name || "");
    setEditCustGuarantorPhone(c.guarantor_phone || "");
  }

  function doWusool(c: CashCust) {
    if (paying !== null) return;
    const amt = Number(pay[c.id] || 0);
    if (!amt || amt <= 0) return alert("Wusool amount likho");
    if (amt > c.baqi) return alert(`Cash Baqi sirf Rs ${c.baqi} hai`);
    const reason = payReason[c.id] || "";
    if (!reason) return alert("⚠️ Wusool Reason select karo — Kis tarah paisa diya?");
    if (reason === "other" && !(payReasonDetail[c.id] || "").trim()) return alert("Other me detail likho — Kis tarah diya?");
    const reasonLabel = reason === "cash" ? "Cash — Hath me diya" : reason === "jazzcash" ? "JazzCash se bheja" : reason === "easypaisa" ? "Easypaisa se bheja" : reason === "bank" ? "Bank Transfer" : reason === "phone_becha" ? "Phone bech ke diya" : reason === "salary" ? "Salary / Kaam se diya" : (payReasonDetail[c.id] || "").trim();
    setPendingWusool({ c, amt, reasonLabel });
  }
  async function doConfirmWusool() {
    if (!pendingWusool || paying !== null) return;
    const { c, amt, reasonLabel } = pendingWusool;
    setPaying(c.id);
    try {
      await addKhataPayment(c.id, amt, "cash_udhar", `Cash Udhar Wusool - ${reasonLabel}`);
      setPendingWusool(null);
      setPay((m) => ({ ...m, [c.id]: "" })); setPayReason((m) => ({ ...m, [c.id]: "" })); setPayReasonDetail((m) => ({ ...m, [c.id]: "" }));
      alert(`✅ Rs ${amt} Cash Wusool ho gaya — Baqi Rs ${c.baqi - amt}`);
      void load();
    } catch (e) { alert("Wusool fail: " + String(e)); }
    finally { setPaying(null); }
  }

  function doDeleteWusool(id: number, amount: number, type?: string, totalWusool?: number) {
    if (type === "udhar" && (totalWusool || 0) > 0) return alert("⛔ Pehle is bande ki Wusool entries delete karo, phir Diya delete hoga — warna hisaab kharab ho jayega");
    setPendingDeleteWusool({ id, amount });
  }
  async function doConfirmDeleteWusool() {
    if (!pendingDeleteWusool || deletingWusool) return;
    setDeletingWusool(true);
    try { await deleteKhataEntry(pendingDeleteWusool.id); setPendingDeleteWusool(null); alert("✅ Entry delete ho gayi"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setDeletingWusool(false); }
  }

  async function doSaveEdit(id: number) {
    if (savingEdit) return;
    if (!editAmount || Number(editAmount) <= 0) return alert("Sahi amount likho");
    setSavingEdit(true);
    try { await updateKhataEntry(id, Number(editAmount), editNote); setEditingId(null); alert("✅ Edit ho gaya"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingEdit(false); }
  }

  const { today, weekAgo, monthPrefix, yearPrefix } = useMemo(() => {
    const t = localDate(); const w = new Date(); w.setDate(w.getDate() - 6);
    return { today: t, weekAgo: localDate(w), monthPrefix: t.slice(0, 7), yearPrefix: t.slice(0, 4) };
  }, []);
  const inPeriod = (created: string) => {
    const d = (created || "").slice(0, 10);
    if (period === "today") return d === today;
    if (period === "week") return d >= weekAgo && d <= today;
    if (period === "month") return d.startsWith(monthPrefix);
    if (period === "year") return d.startsWith(yearPrefix);
    return true;
  };
  const allEntries = list.flatMap((c) => c.entries);
  const periodGiven = allEntries.filter((k) => k.type === "udhar" && inPeriod(k.created_at)).reduce((a, k) => a + k.amount, 0);
  const periodWusool = allEntries.filter((k) => (k.type === "paid" || k.type === "wusool") && inPeriod(k.created_at)).reduce((a, k) => a + k.amount, 0);
  const totalBaqi = list.reduce((a, c) => a + c.baqi, 0);
  const pill = (active: boolean) => `px-4 py-2 rounded-full text-sm font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100"}`;
  const input = "w-full bg-white border px-3 py-2.5 rounded-xl outline-none text-sm";

  return (
    <div className="p-6 max-w-4xl mx-auto w-full">
      <div className="flex justify-between items-start gap-2">
        <div><h1 className="text-2xl font-black">💸 Naya Udhar - Cash Diya</h1><p className="text-xs text-slate-500 mt-1">Sirf Cash Udhar — Khata / Qist / Sale se bilkul alag</p></div>
        <button onClick={() => void exportCashUdhar()} disabled={exporting} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm shrink-0 disabled:opacity-50">{exporting ? "⏳ Saving..." : "📥 Excel Download"}</button>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-4">
        <div className="bg-white border rounded-2xl p-4"><p className="text-xs text-slate-500">Is Period Me Diya</p><p className="font-black text-red-600">Rs {periodGiven.toLocaleString()}</p></div>
        <div className="bg-white border rounded-2xl p-4"><p className="text-xs text-slate-500">Is Period Me Wusool</p><p className="font-black text-emerald-600">Rs {periodWusool.toLocaleString()}</p></div>
        <div className="bg-white border rounded-2xl p-4"><p className="text-xs text-slate-500">Total Cash Baqi</p><p className="font-black text-blue-600">Rs {totalBaqi.toLocaleString()}</p></div>
      </div>
      <div className="flex gap-2 flex-wrap mt-4">
        <button onClick={() => setPeriod("today")} className={pill(period === "today")}>📅 Aaj</button>
        <button onClick={() => setPeriod("week")} className={pill(period === "week")}>📅 Is Haftay</button>
        <button onClick={() => setPeriod("month")} className={pill(period === "month")}>📅 Is Mahinay</button>
        <button onClick={() => setPeriod("year")} className={pill(period === "year")}>📅 Is Saal</button>
        <button onClick={() => setPeriod("all")} className={pill(period === "all")}>📒 Sab</button>
      </div>
      <button onClick={() => setShowForm(!showForm)} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-black mt-3 text-sm">{showForm ? "✕ Band Karo" : "➕ Naya Cash Udhar Do (10k / 100k)"}</button>
      {showForm && (
        <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl mt-2 space-y-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="👤 Naam — e.g. Ali Shewa" className={input} />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="📞 Phone — e.g. 03028338389" className={input} />
          <input value={cnic} onChange={(e) => setCnic(e.target.value)} placeholder="🪪 CNIC" className={input} />
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="🏠 Address — Gaon / Mohalla" className={input} />
          <div className="grid grid-cols-2 gap-2"><input value={guarantor} onChange={(e) => setGuarantor(e.target.value)} placeholder="👤 Guarantor Naam" className={input} /><input value={guarantorPhone} onChange={(e) => setGuarantorPhone(e.target.value)} placeholder="📞 Guarantor Phone" className={input} /></div>
          {name.trim() && list.filter((c) => c.name.toLowerCase().includes(name.trim().toLowerCase())).slice(0, 3).map((c) => (<p key={c.id} className="text-xs bg-yellow-100 px-2 py-1.5 rounded font-bold">⚠️ Ye pehle se hai: {c.name} — Cash Baqi Rs {c.baqi.toLocaleString()} — Isi me jayega</p>))}
          <label className="block text-xs font-bold text-slate-600">📅 Cash kab diya? — Date select karo</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="💰 Kitna Cash diya? e.g. 10000" className={input} />
          <label className="block text-xs font-bold text-slate-600">⚠️ Kis kaam ke liye Cash liya? — Reason zaroori hai</label>
          <select value={cashReason} onChange={(e) => setCashReason(e.target.value)} className={input}>
            <option value="">⚠️ Reason Select Karo — Kis kaam ke liye?</option>
            {CASH_UDHAR_REASONS.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}
          </select>
          {cashReason === "other" && (<input value={cashReasonDetail} onChange={(e) => setCashReasonDetail(e.target.value)} placeholder="📝 Kis kaam ke liye? e.g. Bike lena hai" className={input} />)}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="📝 Note — e.g. Cash diya, kal wapis karega" className={input} />
          <button onClick={() => save()} disabled={saving} className="w-full bg-slate-900 text-white py-3 rounded-lg font-black text-sm disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Save Cash Udhar"}</button>
        </div>
      )}
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Search naam / phone / CNIC..." className="w-full bg-white border px-4 py-3 rounded-xl mt-3 outline-none text-sm" />
      <div className="space-y-3 mt-3">
        {filtered.map((c) => {
          const periodEntries = c.entries.filter((k) => inPeriod(k.created_at));
          return (
            <div key={c.id} className="bg-white rounded-2xl border overflow-hidden">
              <div onClick={() => setExpanded(expanded === c.id ? null : c.id)} className="w-full px-5 py-4 flex justify-between items-start text-left cursor-pointer hover:bg-slate-50">
                <div>
                  <p className="font-black text-sm">{c.name} <span className="text-slate-400 font-bold text-xs">#{c.id}</span></p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{c.phone || "No Phone"}{c.cnic ? ` • CNIC ${c.cnic}` : ""}</p>
                  {c.address && <p className="text-[11px] text-slate-500">🏠 {c.address}</p>}
                  {c.guarantor_name && <p className="text-[11px] text-amber-600 font-bold">Guarantor: {c.guarantor_name} {c.guarantor_phone || ""}</p>}
                  <p className="text-xs mt-1"><span className="text-blue-500 font-bold">Cash Baqi Rs {c.baqi.toLocaleString()}</span> <span className="text-slate-500">Diya Rs {c.given.toLocaleString()} • Wusool Rs {c.wusool.toLocaleString()}</span></p>
                </div>
                <div className="flex gap-2 items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => startCustEdit(c)} className="bg-white border px-3 py-2 rounded-full text-xs font-bold">✏️ Edit</button>
                  <span className={`px-4 py-2 rounded-full text-xs font-bold ${c.baqi <= 0 ? "bg-emerald-100 text-emerald-700" : "bg-blue-600 text-white"}`}>{c.baqi <= 0 ? "✅ Clear" : "Cash Wusool"}</span>
                </div>
              </div>
              {expanded === c.id && (
                <div className="px-5 pb-4 border-t pt-3">
                  {editingCust === c.id && (
                    <div className="bg-slate-50 border rounded-xl p-3 mb-3 space-y-2">
                      <p className="font-black text-sm">✏️ Naam / Phone Edit Karo — Baqi hisaab same rahega</p>
                      <input value={editCustName} onChange={(e) => setEditCustName(e.target.value)} placeholder="👤 Naam" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <input value={editCustPhone} onChange={(e) => setEditCustPhone(e.target.value)} placeholder="📞 Phone — e.g. 03028338389" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <input value={editCustCnic} onChange={(e) => setEditCustCnic(e.target.value)} placeholder="🪪 CNIC" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <input value={editCustAddress} onChange={(e) => setEditCustAddress(e.target.value)} placeholder="🏠 Address" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <div className="grid grid-cols-2 gap-2"><input value={editCustGuarantor} onChange={(e) => setEditCustGuarantor(e.target.value)} placeholder="👤 Guarantor Naam" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" /><input value={editCustGuarantorPhone} onChange={(e) => setEditCustGuarantorPhone(e.target.value)} placeholder="📞 Guarantor Phone" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" /></div>
                      <div className="flex gap-2"><button onClick={() => setEditingCust(null)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">Cancel</button><button onClick={() => void doSaveCustEdit(c.id)} disabled={savingCustEdit} className="flex-1 bg-blue-600 text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{savingCustEdit ? "..." : "✅ Save"}</button></div>
                    </div>
                  )}
                  <p className="font-black text-sm">💸 Cash History - {c.name} ({period === "today" ? "Aaj" : period === "week" ? "Is Haftay" : period === "month" ? "Is Mahinay" : period === "year" ? "Is Saal" : "Sab"})</p>
                  <div className="space-y-1 mt-2">
                    {periodEntries.map((k) => (
                      <div key={k.id}>
                        <div className={`flex justify-between text-sm rounded-lg px-3 py-2 ${k.type === "udhar" ? "bg-red-50" : "bg-emerald-50"}`}>
                          <span className={`font-bold ${k.type === "udhar" ? "text-red-700" : "text-emerald-700"}`}>{k.type === "udhar" ? "💸 Cash Diya" : "💰 Cash Wusool"} — Rs {k.amount.toLocaleString()}{k.note ? <span className="block text-[11px] font-bold text-slate-600">📝 {k.note}</span> : null}</span>
                          <span className="text-xs text-slate-500 shrink-0 ml-2 text-right">{fmtDT(k.created_at)}
                            <span className="flex gap-1 mt-1 justify-end">
                              <button onClick={() => { setEditingId(k.id); setEditAmount(String(k.amount)); setEditNote(k.note || ""); }} className="bg-white border px-2 py-0.5 rounded text-[10px] font-bold">✏️</button>
                              <button onClick={() => doDeleteWusool(k.id, k.amount, k.type, c.wusool)} className="bg-white border border-red-200 text-red-600 px-2 py-0.5 rounded text-[10px] font-bold">🗑️</button>
                            </span>
                          </span>
                        </div>
                        {editingId === k.id && (<div className="flex gap-1 mt-1 bg-white border rounded-lg p-2"><input type="number" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="w-24 bg-slate-50 border px-2 py-1.5 rounded text-xs font-bold outline-none" /><input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Note" className="flex-1 bg-slate-50 border px-2 py-1.5 rounded text-xs outline-none" /><button onClick={() => void doSaveEdit(k.id)} disabled={savingEdit} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-bold disabled:opacity-50">{savingEdit ? "..." : "Save"}</button><button onClick={() => setEditingId(null)} className="bg-white border px-2 py-1.5 rounded text-xs">Cancel</button></div>)}
                      </div>
                    ))}
                    {periodEntries.length === 0 && <p className="text-slate-400 text-sm">Is period me koi Cash entry nahi — upar Sab dabao to poori history dikhegi</p>}
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mt-4">
                    <p className="font-black text-sm">➕ Aur Cash Diya — {c.name} ko dobara dena hai?</p>
                    <input value={moreReasonDetail[c.id] || ""} onChange={(e) => setMoreReasonDetail((m) => ({ ...m, [c.id]: e.target.value }))} placeholder="📝 Reason likho — Kis kaam ke liye dobara diya? e.g. Bike lena hai" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none mt-2" />
                    <div className="flex gap-2 mt-2">
                      <input type="number" placeholder="e.g. 50000" value={moreAmt[c.id] || ""} onChange={(e) => setMoreAmt((m) => ({ ...m, [c.id]: e.target.value }))} className="flex-1 bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <button onClick={() => void doAddMore(c)} disabled={addingMore === c.id} className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50 whitespace-nowrap">{addingMore === c.id ? "Saving..." : "➕ Aur Diya"}</button>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">Reason khud likho — auto nahi aayega. Yehi History + Excel me jayega.</p>
                  </div>
                  {c.baqi > 0 && (
                    <div className="space-y-2 mt-4">
                      <select value={payReason[c.id] || ""} onChange={(e) => setPayReason((m) => ({ ...m, [c.id]: e.target.value }))} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none">
                        <option value="">⚠️ Wusool Reason — Kis tarah paisa diya?</option>
                        <option value="cash">💵 Cash — Hath me diya</option>
                        <option value="jazzcash">📱 JazzCash se bheja</option>
                        <option value="easypaisa">📱 Easypaisa se bheja</option>
                        <option value="bank">🏦 Bank Transfer</option>
                        <option value="phone_becha">📱 Phone bech ke diya</option>
                        <option value="salary">💼 Salary / Kaam se diya</option>
                        <option value="other">📝 Other</option>
                      </select>
                      {payReason[c.id] === "other" && (<input value={payReasonDetail[c.id] || ""} onChange={(e) => setPayReasonDetail((m) => ({ ...m, [c.id]: e.target.value }))} placeholder="📝 Kis tarah diya? e.g. Dost se le ke diya" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />)}
                      <div className="flex gap-2">
                        <input className="flex-1 bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder={`Cash Wusool — Baqi Rs ${c.baqi}`} type="number" value={pay[c.id] || ""} onChange={(e) => setPay((m) => ({ ...m, [c.id]: e.target.value }))} />
                        <button onClick={() => doWusool(c)} disabled={paying === c.id} className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{paying === c.id ? "Saving..." : "💰 Wusool"}</button>
                        <button onClick={() => void shareCashUdharWhatsApp(c)} disabled={!waNumber(c.phone)} className="bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">💬 WhatsApp</button>
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between text-sm mt-3"><span className="font-bold">Total Diya: Rs {c.given.toLocaleString()}</span><span className="font-bold">Total Wusool: Rs {c.wusool.toLocaleString()}</span><span className="font-bold text-blue-500">Baqi: Rs {c.baqi.toLocaleString()}</span></div>
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (<div className="bg-white rounded-2xl border p-10 text-center"><p className="text-4xl">💸</p><p className="font-bold mt-2">Koi Cash Udhar nahi mila</p><p className="text-slate-500 text-sm">Upar wale button se naya Cash Udhar do.</p></div>)}
      </div>
      {pendingSave && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">💸</p><p className="font-black text-center mt-2 text-lg">{name} ko Rs {amount} cash udhar dena hai?</p><p className="text-slate-500 text-sm text-center mt-1">{phone ? `Phone: ${phone}` : ""} {note ? `• ${note}` : ""}</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingSave(false)} disabled={saving} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doSave()} disabled={saving} className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Haan, De Do"}</button></div></div></div>)}
      {pendingWusool && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">💰</p><p className="font-black text-center mt-2 text-lg">{pendingWusool.c.name} se Rs {pendingWusool.amt} Cash Wusool karna hai?</p><p className="text-slate-500 text-sm text-center mt-1">Reason: {pendingWusool.reasonLabel}<br />Cash Baqi Rs {pendingWusool.c.baqi - pendingWusool.amt} reh jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingWusool(null)} disabled={paying !== null} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doConfirmWusool()} disabled={paying !== null} className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{paying !== null ? "⏳ Saving..." : "✅ Haan, Wusool Karo"}</button></div></div></div>)}
      {pendingDeleteWusool && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">⚠️</p><p className="font-black text-center mt-2 text-lg">Ye Cash entry delete karni hai?</p><p className="text-slate-500 text-sm text-center mt-1">Rs {pendingDeleteWusool.amount} • Baqi hisaab auto theek ho jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingDeleteWusool(null)} disabled={deletingWusool} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doConfirmDeleteWusool()} disabled={deletingWusool} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deletingWusool ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button></div></div></div>)}
    </div>
  );
}