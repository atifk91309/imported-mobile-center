"use client";
import { useEffect, useState } from "react";
import { getDb, addMyDebt, addMoreToMyDebt, payMyDebt, updateMyDebt, updateMyDebtPerson, deleteMyDebt, deleteDebtPayment, updateDebtPayment, SHOP, WUSOOL_REASONS, wusoolReasonLabel, type MyDebt } from "@/lib/db";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";

type DebtPaymentRow = { id: number; amount: number; note: string; created_at: string; isSynthetic?: boolean };
type DebtWithPayments = MyDebt & { payments: DebtPaymentRow[]; pehlaQarz: number };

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
function excelPhone(p?: string) {
  return (p || "").replace(/\D/g, "");
}
function excelDate(d?: string) {
  return (d || "").slice(0, 10);
}
function cleanReason(s: string) { return (s || "").replace(/[^\x00-\x7F]/g, "").replace(/\s+/g, " ").trim(); }
function paymentLabel(note: string): { text: string; isAurLiya: boolean } {
  if ((note || "").startsWith("AUR_LIYA:")) return { text: note.replace("AUR_LIYA:", "").trim() || "Qarz barhaya", isAurLiya: true };
  return { text: note === "Payment diya" ? "📒 Reason nahi likha tha" : note, isAurLiya: false };
}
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
    const path = await invoke<string>("export_csv", {
      filename: `${filename}-${new Date().toISOString().slice(0, 10)}.xls`,
      content: html,
    });
    alert(`✅ Excel save ho gayi:\n${path}\nAb kholo — sab columns poore dikhenge`);
  } catch (e) {
    if (String(e) === "Cancelled") return;
    alert("Fail: " + String(e));
  }
}
async function shareMyQarzWhatsApp(d: DebtWithPayments) {
  const num = waNumber(d.phone);
  if (!num) return alert("Is bande ka Phone number nahi hai");
  const msg = `Assalam-o-Alaikum ${d.person_name} — ${SHOP.name}\n💸 Mera Qarz Hisab:\n\nWajah: ${d.reason}\nTotal Dena Tha: Rs ${d.total_amount.toLocaleString()}\nDe Diya: Rs ${d.paid_amount.toLocaleString()}\n*Abhi Baqi Dena Hai: Rs ${d.remaining.toLocaleString()}*\n${d.due_date ? `Due Date: ${d.due_date}` : ""}\n${d.status === "clear" ? `✅ Qarz Clear ho gaya — Shukriya!` : `InshaAllah jald de dunga.`}\n\nShukriya — ${SHOP.owner} (${SHOP.phone})`;
  try { await openUrl(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`); }
  catch (e) { alert("WhatsApp nahi khula: " + String(e)); }
}

export default function MyDebtsPage() {
  const [list, setList] = useState<DebtWithPayments[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "clear">("all");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [payAmt, setPayAmt] = useState<Record<number, string>>({});
  const [payReason, setPayReason] = useState<Record<number, string>>({});
  const [payDetail, setPayDetail] = useState<Record<number, string>>({});
  const [expanded, setExpanded] = useState<number | null>(null);
  const [personName, setPersonName] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState("supplier");
  const [reason, setReason] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [pendingSave, setPendingSave] = useState(false);
  const [pendingPay, setPendingPay] = useState<{ d: MyDebt; amt: number; note: string; label: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [moreAmt, setMoreAmt] = useState<Record<number, string>>({});
  const [moreReasonDetail, setMoreReasonDetail] = useState<Record<number, string>>({});
  const [addingMore, setAddingMore] = useState<number | null>(null);
  const [editingDebt, setEditingDebt] = useState<number | null>(null);
  const [editDebtAmount, setEditDebtAmount] = useState("");
  const [editDebtReason, setEditDebtReason] = useState("");
  const [savingDebtEdit, setSavingDebtEdit] = useState(false);
  const [editingPerson, setEditingPerson] = useState<number | null>(null);
  const [editPersonName, setEditPersonName] = useState("");
  const [editPersonPhone, setEditPersonPhone] = useState("");
  const [savingPersonEdit, setSavingPersonEdit] = useState(false);
  const [pendingDeleteDebt, setPendingDeleteDebt] = useState<{ id: number; name: string; amount: number } | null>(null);
  const [deletingDebt, setDeletingDebt] = useState(false);
  const [editingPayment, setEditingPayment] = useState<number | null>(null);
  const [editPayAmount, setEditPayAmount] = useState("");
  const [editPayNote, setEditPayNote] = useState("");
  const [savingPayEdit, setSavingPayEdit] = useState(false);
  const [pendingDeletePayment, setPendingDeletePayment] = useState<{ id: number; amount: number } | null>(null);
  const [deletingPayment, setDeletingPayment] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function load() {
    const db = await getDb();
    const debts = await db.select<MyDebt[]>("SELECT * FROM my_debts ORDER BY status='pending' DESC, due_date ASC, id DESC");
    // ✅ FIX — ASC, taake History pehle se baad me dikhe, ulta nahi
    const payments = await db.select<{ id: number; debt_id: number; amount: number; note: string; created_at: string }[]>("SELECT * FROM debt_payments ORDER BY id ASC");
    setList(debts.map((d) => {
      const myPays = payments.filter((p) => p.debt_id === d.id);
      // ✅ FIX — Purane Qarz (Javad) ke liye Pehla Qarz khud nikalo
      // Naye Qarz me sum(AUR_LIYA) == total hota hai, to pehla = 0
      // Purane me sum < total hota hai, to farq hi Pehla Qarz hai
      const sumAurLiya = myPays.filter((p) => (p.note || "").startsWith("AUR_LIYA:")).reduce((a, p) => a + p.amount, 0);
      const pehlaQarz = Math.max(0, d.total_amount - sumAurLiya);
      const displayPayments: DebtPaymentRow[] = pehlaQarz > 0
        ? [{ id: -1, amount: pehlaQarz, note: `AUR_LIYA:${d.reason}`, created_at: d.created_at, isSynthetic: true }, ...myPays]
        : [...myPays];
      return { ...d, payments: displayPayments, pehlaQarz };
    }));
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const q = search.trim().toLowerCase();
  const filtered = list.filter((d) => {
    if (filter !== "all" && d.status !== filter) return false;
    if (!q) return true;
    return d.person_name.toLowerCase().includes(q) || d.reason.toLowerCase().includes(q) || (d.phone || "").includes(q);
  });

  async function exportDebts() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: Record<string, string | number>[] = [];
      for (const d of filtered) {
        rows.push({ "Naam": d.person_name, "Phone": excelPhone(d.phone), "Date": excelDate(d.due_date), "Type": "Qarz Summary", "Reason / Wajah": cleanReason(d.reason), "Amount": d.total_amount, "De Diya": d.paid_amount, "Baqi Dena Hai": d.remaining, "Status": d.status });
        for (const p of d.payments) {
          const lbl = paymentLabel(p.note);
          // ✅ Synthetic wali ko bhi Excel me Pehla Qarz likh kar bhejo
          const typeLabel = p.isSynthetic ? "Pehla Qarz" : lbl.isAurLiya ? "Aur Liya" : "Payment Diya";
          rows.push({ "Naam": d.person_name, "Phone": excelPhone(d.phone), "Date": excelDate(p.created_at), "Type": typeLabel, "Reason / Wajah": cleanReason(p.isSynthetic ? `Pehla Qarz - ${d.reason}` : lbl.text), "Amount": p.amount, "De Diya": d.paid_amount, "Baqi Dena Hai": d.remaining, "Status": d.status });
        }
      }
      await downloadExcel("Mera-Qarz-Report", rows);
    } finally { setExporting(false); }
  }

  async function doAddMore(d: MyDebt) {
    if (addingMore !== null) return;
    const amt = Number(moreAmt[d.id] || 0);
    if (!amt || amt <= 0) return alert("Pehle raqam likho — e.g. 20000");
    const reasonText = (moreReasonDetail[d.id] || "").trim();
    if (!reasonText) return alert("⚠️ Reason likho — Kya liya? e.g. 1 iPhone 13 liya");
    setAddingMore(d.id);
    try {
      await addMoreToMyDebt(d.id, amt, reasonText);
      setMoreAmt((m) => ({ ...m, [d.id]: "" }));
      setMoreReasonDetail((m) => ({ ...m, [d.id]: "" }));
      alert(`✅ ${d.person_name} se aur Rs ${amt.toLocaleString()} liya — Reason: ${reasonText} — Total ab Rs ${(d.total_amount + amt).toLocaleString()}`);
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setAddingMore(null); }
  }

  function save() {
    if (saving) return;
    if (!personName.trim()) return alert("Naam likho — kisko dena hai?");
    if (!totalAmount || Number(totalAmount) <= 0) return alert("Kitna dena hai?");
    if (!reason.trim()) return alert("Kis cheez ka dena hai? — e.g. 2 iPhone liye the");
    setPendingSave(true);
  }
  async function doSave() {
    if (!pendingSave || saving) return;
    setSaving(true);
    try {
      await addMyDebt({ personName, phone, type, reason, totalAmount: Number(totalAmount), dueDate });
      alert(`✅ Qarz add ho gaya — ${personName} ko Rs ${totalAmount} dena hai`);
      setPendingSave(false);
      setPersonName(""); setPhone(""); setType("supplier"); setReason(""); setTotalAmount(""); setDueDate("");
      setShowForm(false); void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSaving(false); }
  }
  function doPay(d: MyDebt) {
    const amt = Number(payAmt[d.id] || 0);
    if (!amt || amt <= 0) return alert("Amount likho");
    if (amt > d.remaining) return alert(`Baqi sirf Rs ${d.remaining} dena hai`);
    const reasonVal = (payReason[d.id] || "").trim();
    if (!reasonVal) return alert("⚠️ Reason select karo — Ye paisa kis cheez ka hai?");
    const detail = (payDetail[d.id] || "").trim();
    if (reasonVal === "other" && !detail) return alert("Other me detail likho — e.g. Charger ka paisa");
    if (reasonVal === "accessories" && !detail) return alert("Accessories me detail likho — Kya tha? e.g. Charger, Cover");
    const reasonLabel = wusoolReasonLabel(reasonVal);
    const note = detail ? `${reasonLabel} - ${detail}` : `${reasonLabel} - Qarz: ${d.reason}`;
    setPendingPay({ d, amt, note, label: reasonLabel });
  }
  async function doConfirmPay() {
    if (!pendingPay || paying) return;
    const { d, amt, note, label } = pendingPay;
    setPaying(true);
    try {
      await payMyDebt(d.id, amt, note);
      alert(`✅ Rs ${amt} de diya — ${label} — Baqi Rs ${d.remaining - amt}`);
      setPendingPay(null);
      setPayAmt((m) => ({ ...m, [d.id]: "" })); setPayReason((m) => ({ ...m, [d.id]: "" })); setPayDetail((m) => ({ ...m, [d.id]: "" }));
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setPaying(false); }
  }
  async function doSaveDebtEdit(id: number) {
    if (savingDebtEdit) return;
    if (!editDebtAmount || Number(editDebtAmount) <= 0) return alert("Sahi amount likho");
    if (!editDebtReason.trim()) return alert("Wajah likho");
    setSavingDebtEdit(true);
    try { await updateMyDebt(id, Number(editDebtAmount), editDebtReason); setEditingDebt(null); alert("✅ Qarz Edit ho gaya"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingDebtEdit(false); }
  }
  async function doSavePersonEdit(id: number) {
    if (savingPersonEdit) return;
    if (!editPersonName.trim()) return alert("Naam likho");
    setSavingPersonEdit(true);
    try { await updateMyDebtPerson(id, editPersonName, editPersonPhone); setEditingPerson(null); alert("✅ Naam / Phone Edit ho gaya — Baqi hisaab same rahega"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingPersonEdit(false); }
  }
  function doDeleteDebt(d: MyDebt) {
    if (d.paid_amount > 0) return alert("⛔ Pehle iski Payment entries delete karo, phir Qarz delete hoga");
    setPendingDeleteDebt({ id: d.id, name: d.person_name, amount: d.total_amount });
  }
  async function doConfirmDeleteDebt() {
    if (!pendingDeleteDebt || deletingDebt) return;
    setDeletingDebt(true);
    try { await deleteMyDebt(pendingDeleteDebt.id); setPendingDeleteDebt(null); alert("✅ Qarz delete ho gaya"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setDeletingDebt(false); }
  }
  async function doSavePayEdit(id: number) {
    if (savingPayEdit) return;
    if (!editPayAmount || Number(editPayAmount) <= 0) return alert("Sahi amount likho");
    setSavingPayEdit(true);
    try { await updateDebtPayment(id, Number(editPayAmount), editPayNote); setEditingPayment(null); alert("✅ Payment Edit ho gayi"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingPayEdit(false); }
  }
  async function doConfirmDeletePayment() {
    if (!pendingDeletePayment || deletingPayment) return;
    setDeletingPayment(true);
    try { await deleteDebtPayment(pendingDeletePayment.id); setPendingDeletePayment(null); alert("✅ Payment delete ho gayi"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setDeletingPayment(false); }
  }

  const totalDena = list.filter((d) => d.status === "pending").reduce((a, d) => a + d.remaining, 0);
  const totalPaid = list.reduce((a, d) => a + d.paid_amount, 0);
  const pill = (active: boolean) => `px-4 py-1.5 rounded-full text-sm font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`;
  const input = "bg-white border px-3 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-red-500 w-full text-sm";

  return (
    <div className="p-6 max-w-4xl mx-auto w-full">
      <div className="flex justify-between items-start gap-2">
        <div>
          <h1 className="text-2xl font-black">💸 Mera Qarz - Dena Hai — {SHOP.name}</h1>
          <p className="text-xs text-slate-500 mt-1">Total Dena Hai: <span className="text-red-600 font-black">Rs {totalDena.toLocaleString()}</span> • De diya: Rs {totalPaid.toLocaleString()} • Total {list.length}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => void exportDebts()} disabled={exporting} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{exporting ? "⏳ Saving..." : "📥 Excel"}</button>
          <button onClick={() => setShowForm(!showForm)} className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">{showForm ? "✕ Band Karo" : "➕ Naya Qarz"}</button>
        </div>
      </div>
      {showForm && (
        <div className="bg-red-50 border border-red-200 p-4 rounded-2xl mt-4 space-y-3">
          <h3 className="font-black">➕ Naya Qarz — Kisko Dena Hai?</h3>
          <div className="grid grid-cols-2 gap-3">
            <input className={input} placeholder="👤 Naam * — e.g. Lahore Supplier" value={personName} onChange={(e) => setPersonName(e.target.value)} />
            <input className={input} placeholder="📞 Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <select className={input} value={type} onChange={(e) => setType(e.target.value)}><option value="supplier">Supplier</option><option value="dost">Dost</option><option value="other">Other</option></select>
            <input className={input} placeholder="📅 Kab tak dena hai? (optional)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <input className={`${input} col-span-2`} placeholder="📝 Kis cheez ka dena hai? * e.g. 2 iPhone liye the" value={reason} onChange={(e) => setReason(e.target.value)} />
            <input className={`${input} bg-white font-black col-span-2`} placeholder="💰 Kitna dena hai? * e.g. 50000" type="number" value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} />
          </div>
          <button onClick={() => save()} disabled={saving} className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Qarz Save Karo"}</button>
        </div>
      )}
      <div className="bg-white rounded-2xl border p-4 mt-4">
        <div className="flex gap-2">
          <button onClick={() => setFilter("all")} className={pill(filter === "all")}>Sab</button>
          <button onClick={() => setFilter("pending")} className={pill(filter === "pending")}>Dena Hai</button>
          <button onClick={() => setFilter("clear")} className={pill(filter === "clear")}>Clear ✅</button>
        </div>
        <input className="w-full bg-slate-50 border px-4 py-3 rounded-xl mt-3 outline-none text-sm" placeholder="🔍 Search naam / wajah..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="space-y-3 mt-4">
        {filtered.map((d) => (
          <div key={d.id} className="bg-white rounded-2xl border overflow-hidden">
            <div onClick={() => setExpanded(expanded === d.id ? null : d.id)} className="px-5 py-4 flex justify-between items-start cursor-pointer hover:bg-slate-50">
              <div>
                <p className="font-black">{d.person_name} <span className="text-slate-400 text-xs">#{d.id} • {d.type}</span></p>
                <p className="text-xs text-slate-500 mt-0.5">{d.reason}{d.phone ? ` • ${d.phone}` : ""}{d.due_date ? ` • Due: ${d.due_date}` : ""}</p>
                <p className="text-xs mt-1">Total Rs {d.total_amount.toLocaleString()} • Diya Rs {d.paid_amount.toLocaleString()} • <span className="text-red-600 font-bold">Baqi Rs {d.remaining.toLocaleString()}</span></p>
              </div>
              <div className="flex gap-2 items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => { setEditingPerson(d.id); setEditPersonName(d.person_name); setEditPersonPhone(d.phone || ""); setExpanded(d.id); }} className="bg-white border px-3 py-1.5 rounded-full text-xs font-bold">✏️ Edit</button>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${d.status === "clear" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{d.status === "clear" ? "✅ Clear" : "💸 Dena Hai"}</span>
              </div>
            </div>
            {expanded === d.id && (
              <div className="px-5 pb-4 border-t pt-3">
                {editingPerson === d.id && (
                  <div className="bg-slate-50 border rounded-xl p-3 mb-3 space-y-2">
                    <p className="font-black text-sm">✏️ Naam / Phone Edit Karo — Baqi hisaab same rahega</p>
                    <input value={editPersonName} onChange={(e) => setEditPersonName(e.target.value)} placeholder="👤 Naam" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                    <input value={editPersonPhone} onChange={(e) => setEditPersonPhone(e.target.value)} placeholder="📞 Phone — e.g. 03028338389" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                    <div className="flex gap-2"><button onClick={() => setEditingPerson(null)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">Cancel</button><button onClick={() => void doSavePersonEdit(d.id)} disabled={savingPersonEdit} className="flex-1 bg-blue-600 text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{savingPersonEdit ? "..." : "✅ Save"}</button></div>
                  </div>
                )}
                <div className="flex gap-2 mb-3">
                  <button onClick={() => { setEditingDebt(d.id); setEditDebtAmount(String(d.total_amount)); setEditDebtReason(d.reason); }} className="bg-white border px-3 py-1.5 rounded-lg text-xs font-bold">✏️ Qarz Edit Karo</button>
                  <button onClick={() => doDeleteDebt(d)} className="bg-white border border-red-200 text-red-600 px-3 py-1.5 rounded-lg text-xs font-bold">🗑️ Qarz Delete Karo</button>
                </div>
                {editingDebt === d.id && (
                  <div className="flex gap-1 mb-3 bg-slate-50 border rounded-lg p-2">
                    <input type="number" value={editDebtAmount} onChange={(e) => setEditDebtAmount(e.target.value)} className="w-28 bg-white border px-2 py-1.5 rounded text-xs font-bold outline-none" placeholder="Total" />
                    <input value={editDebtReason} onChange={(e) => setEditDebtReason(e.target.value)} placeholder="Wajah" className="flex-1 bg-white border px-2 py-1.5 rounded text-xs outline-none" />
                    <button onClick={() => void doSaveDebtEdit(d.id)} disabled={savingDebtEdit} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-bold disabled:opacity-50">{savingDebtEdit ? "..." : "Save"}</button>
                    <button onClick={() => setEditingDebt(null)} className="bg-white border px-2 py-1.5 rounded text-xs">Cancel</button>
                  </div>
                )}
                {d.payments.length > 0 && (
                  <div className="space-y-1 mb-3">
                    {d.payments.map((p) => {
                      const lbl = paymentLabel(p.note);
                      return (
                        <div key={p.id}>
                          <div className={`flex justify-between text-sm rounded-lg px-3 py-2 ${lbl.isAurLiya ? "bg-amber-50" : "bg-emerald-50"}`}>
                            <span className={`font-bold ${lbl.isAurLiya ? "text-amber-700" : "text-emerald-700"}`}>{p.isSynthetic ? `🟡 Pehla Qarz — Rs ${p.amount.toLocaleString()} — ${lbl.text}` : lbl.isAurLiya ? `➕ Aur Liya — Rs ${p.amount.toLocaleString()} — ${lbl.text}` : `Rs ${p.amount.toLocaleString()} diya • ${lbl.text}`}</span>
                            <span className="text-xs text-slate-500 flex items-center gap-1">{fmtDT(p.created_at)}
                              {!p.isSynthetic && (
                                <>
                                  <button onClick={() => { setEditingPayment(p.id); setEditPayAmount(String(p.amount)); setEditPayNote(lbl.isAurLiya ? p.note.replace("AUR_LIYA:", "") : p.note); }} className="bg-white border px-2 py-0.5 rounded text-[10px] font-bold ml-1">✏️</button>
                                  <button onClick={() => setPendingDeletePayment({ id: p.id, amount: p.amount })} className="bg-white border border-red-200 text-red-600 px-2 py-0.5 rounded text-[10px] font-bold">🗑️</button>
                                </>
                              )}
                            </span>
                          </div>
                          {editingPayment === p.id && !p.isSynthetic && (
                            <div className="flex gap-1 mt-1 bg-white border rounded-lg p-2">
                              <input type="number" value={editPayAmount} onChange={(e) => setEditPayAmount(e.target.value)} className="w-24 bg-slate-50 border px-2 py-1.5 rounded text-xs font-bold outline-none" />
                              <input value={editPayNote} onChange={(e) => setEditPayNote(e.target.value)} placeholder="Note" className="flex-1 bg-slate-50 border px-2 py-1.5 rounded text-xs outline-none" />
                              <button onClick={() => void doSavePayEdit(p.id)} disabled={savingPayEdit} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-bold disabled:opacity-50">{savingPayEdit ? "..." : "Save"}</button>
                              <button onClick={() => setEditingPayment(null)} className="bg-white border px-2 py-1.5 rounded text-xs">Cancel</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">
                  <p className="font-black text-sm">➕ Aur Liya — {d.person_name} se dobara liya hai?</p>
                  <input value={moreReasonDetail[d.id] || ""} onChange={(e) => setMoreReasonDetail((m) => ({ ...m, [d.id]: e.target.value }))} placeholder="📝 Reason likho — Kya liya? e.g. 1 iPhone 13 liya" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none mt-2" />
                  <div className="flex gap-2 mt-2">
                    <input type="number" placeholder="e.g. 20000" value={moreAmt[d.id] || ""} onChange={(e) => setMoreAmt((m) => ({ ...m, [d.id]: e.target.value }))} className="flex-1 bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                    <button onClick={() => void doAddMore(d)} disabled={addingMore === d.id} className="bg-amber-500 hover:bg-amber-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50 whitespace-nowrap">{addingMore === d.id ? "Saving..." : "➕ Aur Liya"}</button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">Reason khud likho — auto nahi aayega. Yehi History + Excel me jayega.</p>
                </div>
                {d.status === "pending" && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input type="number" className="flex-1 bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder={`Kitna dena hai? Baqi Rs ${d.remaining}`} value={payAmt[d.id] || ""} onChange={(e) => setPayAmt((m) => ({ ...m, [d.id]: e.target.value }))} />
                      <button onClick={() => doPay(d)} className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">💸 Paisa De Diya</button>
                      <button onClick={() => void shareMyQarzWhatsApp(d)} disabled={!waNumber(d.phone)} className="bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">💬 WhatsApp</button>
                    </div>
                    <select value={payReason[d.id] || ""} onChange={(e) => setPayReason((m) => ({ ...m, [d.id]: e.target.value }))} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none">
                      <option value="">⚠️ Reason Select Karo — Ye paisa kis cheez ka hai?</option>
                      {WUSOOL_REASONS.filter((r) => r.value !== "cash_udhar").map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                    {(payReason[d.id] === "other" || payReason[d.id] === "accessories") && (
                      <input value={payDetail[d.id] || ""} onChange={(e) => setPayDetail((m) => ({ ...m, [d.id]: e.target.value }))} placeholder={payReason[d.id] === "accessories" ? "🎧 Kya tha? e.g. Charger, Cover" : "📝 Detail likho — e.g. Charger ka paisa"} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                    )}
                    <p className="text-[11px] text-slate-500">Qarz ki wajah: {d.reason} — Agar yehi paisa hai to Phone wala Reason select karo.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (<div className="bg-white rounded-2xl border p-10 text-center"><p className="text-4xl">💸</p><p className="font-bold mt-2">Koi Qarz nahi hai — Alhamdulillah!</p><p className="text-slate-500 text-sm">Kisi ko dena hai to upar wale button se add karo.</p></div>)}
      </div>
      {pendingSave && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">💸</p><p className="font-black text-center mt-2 text-lg">{personName} ko Rs {totalAmount} dena hai?</p><p className="text-slate-500 text-sm text-center mt-1">Wajah: {reason}</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingSave(false)} disabled={saving} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doSave()} disabled={saving} className="flex-1 bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Haan, Save Karo"}</button></div></div></div>)}
      {pendingPay && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">💸</p><p className="font-black text-center mt-2 text-lg">{pendingPay.d.person_name} ko Rs {pendingPay.amt} dena hai?</p><p className="text-slate-500 text-sm text-center mt-1">Reason: {pendingPay.note}<br />Baqi Rs {pendingPay.d.remaining - pendingPay.amt} reh jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingPay(null)} disabled={paying} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doConfirmPay()} disabled={paying} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{paying ? "⏳ Saving..." : "✅ Haan, De Diya"}</button></div></div></div>)}
      {pendingDeleteDebt && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">🗑️</p><p className="font-black text-center mt-2 text-lg">{pendingDeleteDebt.name} ka Qarz delete karna hai?</p><p className="text-slate-500 text-sm text-center mt-1">Rs {pendingDeleteDebt.amount} • Ye wapas nahi aayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingDeleteDebt(null)} disabled={deletingDebt} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doConfirmDeleteDebt()} disabled={deletingDebt} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deletingDebt ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button></div></div></div>)}
      {pendingDeletePayment && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">🗑️</p><p className="font-black text-center mt-2 text-lg">Ye Payment delete karni hai?</p><p className="text-slate-500 text-sm text-center mt-1">Rs {pendingDeletePayment.amount} • Baqi hisaab auto theek ho jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingDeletePayment(null)} disabled={deletingPayment} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doConfirmDeletePayment()} disabled={deletingPayment} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deletingPayment ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button></div></div></div>)}
    </div>
  );
}