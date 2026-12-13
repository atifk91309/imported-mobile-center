"use client";
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { getDb, addKhataPayment, deleteCustomerKhata, addNewUdharKhata, addMoreUdharToCustomer, updateCustomer, deleteKhataEntry, updateKhataEntry, SHOP, WUSOOL_REASONS, wusoolReasonLabel, type Customer, type KhataEntry } from "@/lib/db";

type SaleRow = { id: number; total: number; customer_id: number | null; type: string; created_at: string };
type ItemRow = { sale_id: number; product_name: string; qty: number; price: number; unit_label?: string; unit_factor?: number; imei?: string; imei2?: string };
type CustomerFull = Customer & {
  sales: (SaleRow & { items: ItemRow[] })[];
  wusool: KhataEntry[];
  udharEntries: KhataEntry[];
  returns: KhataEntry[];
  totalBill: number;
  totalPaid: number;
};

function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `IMEI 1: ${a} • IMEI 2: ${b}`;
  if (a) return `IMEI 1: ${a}`;
  if (b) return `IMEI 2: ${b}`;
  return "";
}
function fmtDT(d: string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
}
function isLockedEntry(note?: string): boolean {
  const n = (note || "").trim();
  return n.startsWith("Qist Sale") || n.startsWith("Qist ") || n.startsWith("Advance") || n.startsWith("Return");
}
function canEditEntry(e: KhataEntry): boolean {
  if (isLockedEntry(e.note)) return false;
  if ((e.note || "").includes("Sale #")) return false;
  if (e.type === "udhar" && e.reason !== "purana_udhar" && e.reason !== "cash_udhar") return false;
  return true;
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
    "Total Bill": 120, "Total Wusool": 120, "Baqi": 110, "Status": 90,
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

async function shareKhataWhatsApp(c: CustomerFull) {
  const num = waNumber(c.phone);
  if (!num) return alert("Is customer ka Phone number nahi hai");
  const items = c.sales.flatMap((s) => s.items).map((it) => `• ${it.product_name} x${it.qty} — Rs ${(it.price * it.qty).toLocaleString()}`).join("\n");
  const totalReturn = c.returns.reduce((a, k) => a + k.amount, 0);
  const msg = `Assalam-o-Alaikum ${c.name} — ${SHOP.name}\n📒 Aapka Khata:\n\n${items || "Udhar Khata"}\n\nTotal Bill: Rs ${c.totalBill.toLocaleString()}\nTotal Wusool: Rs ${c.totalPaid.toLocaleString()}${totalReturn > 0 ? `\nTotal Return: Rs ${totalReturn.toLocaleString()}` : ""}\n*Baqi Udhar: Rs ${c.total_udhar.toLocaleString()}*\n\nShukriya — ${SHOP.owner} (${SHOP.phone})`;
  try { await openUrl(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`); }
  catch (e) { alert("WhatsApp nahi khula: " + String(e)); }
}

export default function CustomersPage() {
  const [list, setList] = useState<CustomerFull[]>([]);
  const [pay, setPay] = useState<Record<number, string>>({});
  const [payReason, setPayReason] = useState<Record<number, string>>({});
  const [payDetail, setPayDetail] = useState<Record<number, string>>({});
  const [expanded, setExpanded] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [printing, setPrinting] = useState(false);
  const [paying, setPaying] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newCnic, setNewCnic] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newGuarantor, setNewGuarantor] = useState("");
  const [newGuarantorPhone, setNewGuarantorPhone] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newNote, setNewNote] = useState("");
  const [newDate, setNewDate] = useState("");
  const [savingNew, setSavingNew] = useState(false);
  const [pendingNew, setPendingNew] = useState(false);
  const [editingCust, setEditingCust] = useState<number | null>(null);
  const [editCustName, setEditCustName] = useState("");
  const [editCustPhone, setEditCustPhone] = useState("");
  const [editCustCnic, setEditCustCnic] = useState("");
  const [editCustAddress, setEditCustAddress] = useState("");
  const [editCustGuarantor, setEditCustGuarantor] = useState("");
  const [editCustGuarantorPhone, setEditCustGuarantorPhone] = useState("");
  const [savingCustEdit, setSavingCustEdit] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<{ id: number; amount: number; note?: string } | null>(null);
  const [deletingEntry, setDeletingEntry] = useState(false);
  const [pendingPayment, setPendingPayment] = useState<{ id: number; amount: number; current: number; reason: string; detail: string; label: string } | null>(null);
  const [pendingDeleteCustomer, setPendingDeleteCustomer] = useState<{ id: number; name: string } | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  // ✅ NAYA — Aur Udhar: Isi customer me
  const [moreUdharCust, setMoreUdharCust] = useState<number | null>(null);
  const [moreUdharAmount, setMoreUdharAmount] = useState("");
  const [moreUdharNote, setMoreUdharNote] = useState("");
  const [moreUdharDate, setMoreUdharDate] = useState("");
  const [savingMore, setSavingMore] = useState(false);
  const [pendingMore, setPendingMore] = useState<{ c: CustomerFull; amount: number; note: string; date: string } | null>(null);

  async function load() {
    const db = await getDb();
    const custs = await db.select<Customer[]>("SELECT * FROM customers ORDER BY total_udhar DESC, id DESC");
    const sales = await db.select<SaleRow[]>("SELECT * FROM sales WHERE customer_id IS NOT NULL AND type != 'cash' ORDER BY id DESC");
    const saleIds = sales.map((s) => s.id);
    const items: ItemRow[] = [];
    for (let i = 0; i < saleIds.length; i += 900) {
      const chunk = saleIds.slice(i, i + 900);
      const rows = await db.select<ItemRow[]>(`SELECT * FROM sale_items WHERE sale_id IN (${chunk.map((_, j) => `$${j + 1}`).join(",")})`, chunk);
      items.push(...rows);
    }
    const khata = await db.select<KhataEntry[]>("SELECT * FROM khata ORDER BY id DESC");
    const itemsBySale = new Map<number, ItemRow[]>();
    for (const it of items) { const arr = itemsBySale.get(it.sale_id) ?? []; arr.push(it); itemsBySale.set(it.sale_id, arr); }
    const salesByCust = new Map<number, (SaleRow & { items: ItemRow[] })[]>();
    for (const s of sales) {
      if (s.customer_id == null) continue;
      const arr = salesByCust.get(s.customer_id) ?? [];
      arr.push({ ...s, items: itemsBySale.get(s.id) ?? [] });
      salesByCust.set(s.customer_id, arr);
    }
    const khataByCust = new Map<number, KhataEntry[]>();
    for (const k of khata) { const arr = khataByCust.get(k.customer_id) ?? []; arr.push(k); khataByCust.set(k.customer_id, arr); }
    const full: CustomerFull[] = custs.map((c) => {
      const mySales = salesByCust.get(c.id) ?? [];
      const myKhata = (khataByCust.get(c.id) ?? []).filter((k) => k.reason !== "cash_udhar");
      const totalBill = myKhata.filter((k) => k.type === "udhar").reduce((a, k) => a + k.amount, 0);
      const myWusool = myKhata.filter((k) => (k.type === "paid" || k.type === "wusool") && !k.note?.startsWith("Return"));
      const udharEntries = myKhata.filter((k) => k.type === "udhar");
      const myReturns = myKhata.filter((k) => k.note?.startsWith("Return"));
      const totalPaid = myWusool.reduce((a, k) => a + k.amount, 0);
      const allPaid = myKhata.filter((k) => k.type === "paid" || k.type === "wusool").reduce((a, k) => a + k.amount, 0);
      const khataUdhar = Math.max(0, totalBill - allPaid);
      return { ...c, total_udhar: khataUdhar, sales: mySales, wusool: myWusool, returns: myReturns, udharEntries, totalBill, totalPaid };
    }).filter((c) => c.udharEntries.length > 0 || c.wusool.length > 0 || c.returns.length > 0);
    setList(full);
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const totalUdhar = list.reduce((s, c) => s + c.total_udhar, 0);
  const pendingCount = list.filter((c) => c.total_udhar > 0).length;
  const paidCount = list.filter((c) => c.total_udhar <= 0 && c.totalBill > 0).length;
  const q = search.trim().toLowerCase();
  const filtered = !q ? list : list.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || "").includes(q) || (c.cnic || "").includes(q) || String(c.id).includes(q) || c.sales.some((s) => s.items.some((it) => (it.imei || "").toLowerCase().includes(q) || (it.imei2 || "").toLowerCase().includes(q) || it.product_name.toLowerCase().includes(q))));

  async function exportKhata() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: Record<string, string | number>[] = [];
      for (const c of filtered) {
        for (const u of c.udharEntries) {
          rows.push({ "Naam": c.name, "Phone": excelPhone(c.phone), "CNIC": excelPhone(c.cnic), "Date": excelDate(u.created_at), "Type": "Udhar", "Reason / Wajah": cleanReason(`${wusoolReasonLabel(u.reason)}${u.note ? ` - ${u.note}` : ""}`), "Amount": u.amount, "Total Bill": c.totalBill, "Total Wusool": c.totalPaid, "Baqi": c.total_udhar, "Status": c.total_udhar <= 0 ? "clear" : "pending" });
        }
        for (const w of c.wusool) {
          const noteText = (w.note || "").replace("Payment Received - ", "").replace("Payment Received", "").trim();
          rows.push({ "Naam": c.name, "Phone": excelPhone(c.phone), "CNIC": excelPhone(c.cnic), "Date": excelDate(w.created_at), "Type": "Wusool", "Reason / Wajah": cleanReason(`${wusoolReasonLabel(w.reason)}${noteText ? ` - ${noteText}` : ""}`), "Amount": w.amount, "Total Bill": c.totalBill, "Total Wusool": c.totalPaid, "Baqi": c.total_udhar, "Status": c.total_udhar <= 0 ? "clear" : "pending" });
        }
        for (const r of c.returns) {
          rows.push({ "Naam": c.name, "Phone": excelPhone(c.phone), "CNIC": excelPhone(c.cnic), "Date": excelDate(r.created_at), "Type": "Return", "Reason / Wajah": cleanReason(r.note || ""), "Amount": -r.amount, "Total Bill": c.totalBill, "Total Wusool": c.totalPaid, "Baqi": c.total_udhar, "Status": c.total_udhar <= 0 ? "clear" : "pending" });
        }
        if (c.udharEntries.length === 0 && c.wusool.length === 0 && c.returns.length === 0) {
          rows.push({ "Naam": c.name, "Phone": excelPhone(c.phone), "CNIC": excelPhone(c.cnic), "Date": "", "Type": "Khata Summary", "Reason / Wajah": "", "Amount": 0, "Total Bill": c.totalBill, "Total Wusool": c.totalPaid, "Baqi": c.total_udhar, "Status": c.total_udhar <= 0 ? "clear" : "pending" });
        }
      }
      await downloadExcel("Khata-Report", rows);
    } finally { setExporting(false); }
  }

  function addNewKhata() {
    if (savingNew) return;
    if (!newName.trim()) return alert("Naam likho");
    if (!newAmount || Number(newAmount) <= 0) return alert("Udhar ki rakam likho");
    setPendingNew(true);
  }
  async function doAddNewKhata() {
    if (!pendingNew || savingNew) return;
    setSavingNew(true);
    try {
      const extra = [newCnic ? `CNIC: ${newCnic}` : "", newAddress ? `Address: ${newAddress}` : "", newGuarantor ? `Guarantor: ${newGuarantor} (${newGuarantorPhone})` : "", newNote].filter(Boolean).join(" | ");
      await addNewUdharKhata(newName, newPhone, Number(newAmount), extra || "Naya Udhar Khata", { cnic: newCnic, address: newAddress, guarantor_name: newGuarantor, guarantor_phone: newGuarantorPhone }, newDate);
      alert(`✅ ${newName} ka Rs ${newAmount} naya udhar khata add ho gaya`);
      setPendingNew(false);
      setNewName(""); setNewPhone(""); setNewCnic(""); setNewAddress(""); setNewGuarantor(""); setNewGuarantorPhone(""); setNewAmount(""); setNewNote(""); setNewDate(""); setShowNew(false);
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingNew(false); }
  }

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
  function startCustEdit(c: CustomerFull) {
    setEditingCust(c.id);
    setEditCustName(c.name);
    setEditCustPhone(c.phone || "");
    setEditCustCnic(c.cnic || "");
    setEditCustAddress(c.address || "");
    setEditCustGuarantor(c.guarantor_name || "");
    setEditCustGuarantorPhone(c.guarantor_phone || "");
  }

  // ✅ NAYA — Aur Udhar: Isi customer me, ID se
  function askAddMoreUdhar(c: CustomerFull) {
    if (savingMore) return;
    if (!moreUdharAmount || Number(moreUdharAmount) <= 0) return alert("Udhar ki rakam likho — e.g. 50000");
    if (!moreUdharNote.trim()) return alert("Reason / Note likho — e.g. Phone liya tha");
    setPendingMore({ c, amount: Number(moreUdharAmount), note: moreUdharNote.trim(), date: moreUdharDate });
  }
  async function doAddMoreUdhar() {
    if (!pendingMore || savingMore) return;
    setSavingMore(true);
    try {
      await addMoreUdharToCustomer(pendingMore.c.id, pendingMore.amount, pendingMore.note, pendingMore.date || undefined);
      alert(`✅ ${pendingMore.c.name} ko Rs ${pendingMore.amount} aur udhar add ho gaya`);
      setPendingMore(null); setMoreUdharCust(null); setMoreUdharAmount(""); setMoreUdharNote(""); setMoreUdharDate("");
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingMore(false); }
  }

  function handleDeleteEntry(entry: KhataEntry) {
    if (!canEditEntry(entry)) return alert("🔒 Ye Sale / Qist / Advance / Return ki entry hai — is ko Khata se Edit / Delete nahi kar sakte.");
    setPendingDeleteEntry({ id: entry.id, amount: entry.amount, note: entry.note });
  }
  async function doDeleteEntry() {
    if (!pendingDeleteEntry || deletingEntry) return;
    setDeletingEntry(true);
    try { await deleteKhataEntry(pendingDeleteEntry.id); setPendingDeleteEntry(null); alert("✅ Entry delete ho gayi"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setDeletingEntry(false); }
  }
  async function handleSaveEdit(id: number) {
    if (savingEdit) return;
    if (!editAmount || Number(editAmount) <= 0) return alert("Sahi amount likho");
    setSavingEdit(true);
    try { await updateKhataEntry(id, Number(editAmount), editNote); setEditingId(null); alert("✅ Edit ho gaya — Baqi auto theek ho gaya"); void load(); }
    catch (e) { alert("Fail: " + String(e)); }
    finally { setSavingEdit(false); }
  }
  function startEdit(entry: KhataEntry) {
    if (!canEditEntry(entry)) return alert("🔒 Ye Sale / Qist wali entry hai — is ko yahan se edit nahi kar sakte.");
    setEditingId(entry.id); setEditAmount(String(entry.amount)); setEditNote(entry.note || "");
  }
  function addPayment(id: number, amount: number, current: number) {
  if (paying !== null) return;
  if (!amount || amount <= 0) return alert("Wusool amount likho");
  const reason = (payReason[id] || "").trim();
  if (!reason) return alert("⚠️ Reason select karo — Ye paisa Phone ka hai ya Accessories ka?");
  if (reason === "cash_udhar") return alert("💸 Cash Udhar ka Wusool Cash Udhar wale page se karo — yahan se nahi.");
  if (reason === "phone" && amount > current) return alert(`Payment more than Udhar! Baqi Rs ${current} hai`);
  const detail = (payDetail[id] || "").trim();
  if (reason === "other" && !detail) return alert("Other me detail likho — e.g. Charger ka paisa");
  setPendingPayment({ id, amount, current, reason, detail, label: wusoolReasonLabel(reason) });
  }
  async function doAddPayment() {
    if (!pendingPayment || paying !== null) return;
    const { id, amount, reason, detail, label } = pendingPayment;
    setPaying(id);
    try {
      const remaining = await addKhataPayment(id, amount, reason, detail);
      setPendingPayment(null);
      setPay((prev) => ({ ...prev, [id]: "" })); setPayReason((prev) => ({ ...prev, [id]: "" })); setPayDetail((prev) => ({ ...prev, [id]: "" }));
      alert(`✅ Rs ${amount} Wusool ho gaya — ${label} — Baqi Rs ${remaining}`);
      void load();
    } catch (e) { alert("Wusool fail: " + String(e)); }
    finally { setPaying(null); }
  }
  function handleDeleteCustomer(id: number, name: string) { setPendingDeleteCustomer({ id, name }); }
  async function doDeleteCustomer() {
    if (!pendingDeleteCustomer || deletingCustomer) return;
    setDeletingCustomer(true);
    try { await deleteCustomerKhata(pendingDeleteCustomer.id); alert(`✅ ${pendingDeleteCustomer.name} ka Khata delete ho gaya`); setPendingDeleteCustomer(null); void load(); }
    catch (err) { alert("Delete failed: " + String(err)); }
    finally { setDeletingCustomer(false); }
  }
  async function printCustomer(c: CustomerFull) {
    if (printing) return;
    setPrinting(true);
    const imeiPrint = (imei?: string, imei2?: string) => {
      const a = (imei || "").trim(); const b = (imei2 || "").trim();
      if (a && b) return ` (IMEI 1: ${a} / IMEI 2: ${b})`;
      if (a) return ` (IMEI 1: ${a})`;
      if (b) return ` (IMEI 2: ${b})`;
      return "";
    };
    const itemsHtml = c.sales.flatMap((s) => s.items).map((it) => `<tr><td style="border:2px solid #000; padding:3px 4px; text-align:left; font-weight:900;">${it.product_name.toUpperCase()}${imeiPrint(it.imei, it.imei2)}</td><td style="border:2px solid #000; padding:3px 4px; text-align:center; font-weight:900;">${Number(it.qty)}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${Number(it.price).toFixed(2)}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${(it.price * it.qty).toFixed(2)}</td></tr>`).join("");
    const wusoolHtml = c.wusool.map((w) => {
      const noteText = (w.note || "").replace("Payment Received - ", "").replace("Payment Received", "");
      const detail = noteText && noteText !== "Payment Received" ? ` - ${noteText}` : "";
      return `<tr><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">${new Date(w.created_at).toLocaleDateString("en-GB")}</td><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">WUSOOL - ${wusoolReasonLabel(w.reason)}${detail}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${Number(w.amount).toFixed(2)}</td></tr>`;
    }).join("");
    const returnHtml = c.returns.map((w) => `<tr><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">${new Date(w.created_at).toLocaleDateString("en-GB")}</td><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">RETURN - ${w.note?.replace("Return ", "") ?? ""}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">-${Number(w.amount).toFixed(2)}</td></tr>`).join("");
    const udharHtml = c.udharEntries.map((u) => `<tr><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">${new Date(u.created_at).toLocaleDateString("en-GB")}</td><td style="border:2px solid #000; padding:3px 4px; font-weight:900;">UDHAR - ${wusoolReasonLabel(u.reason)} - ${u.note || ""}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${Number(u.amount).toFixed(2)}</td></tr>`).join("");
    const totalReturn = c.returns.reduce((a, k) => a + k.amount, 0);
    const html = `<html><head><meta charset="utf-8"><title>Khata #${c.id}</title><style>@page { size: 80mm auto; margin: 0; } * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; } body { font-family: Arial, Helvetica, sans-serif; font-weight:900; width:72mm; margin:0 auto; font-size:13px; color:#000; background:#fff; } h1 { font-size:22px; text-align:center; font-weight:900; } .center { text-align:center; font-weight:900; line-height:1.4; margin-top:3px; } table { width:100%; border-collapse:collapse; border:2px solid #000; margin-top:6px; } th, td { border:2px solid #000; padding:3px 4px; font-weight:900; } .tot { margin-top:6px; font-weight:900; font-size:14px; line-height:1.6; } .thanks { text-align:center; font-weight:900; margin-top:10px; }</style></head><body><h1>${SHOP.name.toUpperCase()}</h1><p class="center">${SHOP.address}<br/>${SHOP.owner}: ${SHOP.phone}<br/>KHATA SLIP<br/>Customer: ${c.name.toUpperCase()} (#${c.id})<br/>Phone: ${c.phone || "-"}${c.cnic ? `<br/>CNIC: ${c.cnic}` : ""}${c.address ? `<br/>Address: ${c.address}` : ""}${c.guarantor_name ? `<br/>Guarantor: ${c.guarantor_name} ${c.guarantor_phone || ""}` : ""}<br/>Date: ${new Date().toLocaleDateString("en-GB")}</p><div class="tot">Total Bill: Rs ${c.totalBill.toFixed(2)}<br/>Total Wusool: Rs ${c.totalPaid.toFixed(2)}<br/>Total Return: Rs ${totalReturn.toFixed(2)}<br/><b>Remaining Udhar: Rs ${c.total_udhar.toFixed(2)}</b></div><table><tr><th style="text-align:left">Item</th><th>Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Amount</th></tr>${itemsHtml || `<tr><td colspan="4" style="text-align:center">Koi item nahi</td></tr>`}</table>${c.udharEntries.length > 0 || c.wusool.length > 0 || c.returns.length > 0 ? `<table><tr><th>Date</th><th style="text-align:left">Detail</th><th style="text-align:right">Amount</th></tr>${udharHtml}${wusoolHtml}${returnHtml}</table>` : ""}<p class="thanks">THANK YOU</p></body></html>`;
    await new Promise<void>((resolve) => {
      const old = document.getElementById("print-frame");
      if (old) old.remove();
      const iframe = document.createElement("iframe");
      iframe.id = "print-frame"; iframe.title = `Khata #${c.id}`;
      iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
      iframe.srcdoc = html; document.body.appendChild(iframe);
      iframe.onload = () => { setTimeout(() => { try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch {} setTimeout(() => { iframe.remove(); resolve(); }, 1500); }, 400); };
      setTimeout(() => { if (document.getElementById("print-frame")) { iframe.remove(); resolve(); } }, 5000);
    });
    setPrinting(false);
  }

  return (
    <div className="p-6 max-w-4xl mx-auto w-full">
      <div className="bg-white rounded-2xl border px-5 py-4 flex justify-between items-center">
        <div><h1 className="font-black flex items-center gap-2">📒 {SHOP.name} - Khata - Lena Hai</h1><p className="text-xs text-slate-500 mt-0.5">{pendingCount} pending • {paidCount} paid • Total {list.length}</p></div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-black text-blue-500">Rs {totalUdhar.toLocaleString()}</span>
          <button onClick={() => void exportKhata()} disabled={exporting} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{exporting ? "⏳ Saving..." : "📥 Excel"}</button>
        </div>
      </div>
      <input className="w-full bg-white border px-4 py-3 rounded-xl mt-3 outline-none focus:ring-2 focus:ring-blue-500 text-sm" placeholder="🔍 Search customer / CNIC / phone / IMEI 1 / IMEI 2 / mobile..." value={search} onChange={(e) => setSearch(e.target.value)} />
      <button onClick={() => setShowNew(!showNew)} className="w-full bg-amber-500 hover:bg-amber-600 text-white py-3 rounded-xl font-black mt-3 text-sm">{showNew ? "✕ Band Karo" : "➕ Naya Udhar Khata Add Karo"}</button>
      {showNew && (
        <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl mt-2 space-y-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="👤 Naam — e.g. Ali Shewa" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" />
          <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="📞 Phone — e.g. 03028338389" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" />
          <input value={newCnic} onChange={(e) => setNewCnic(e.target.value)} placeholder="🪪 CNIC — e.g. 16202-1234567-1" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" />
          <input value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="🏠 Address — Gaon / Mohalla" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" />
          <div className="grid grid-cols-2 gap-2"><input value={newGuarantor} onChange={(e) => setNewGuarantor(e.target.value)} placeholder="👤 Guarantor Naam" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" /><input value={newGuarantorPhone} onChange={(e) => setNewGuarantorPhone(e.target.value)} placeholder="📞 Guarantor Phone" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" /></div>
          {newName.trim() && list.filter(c => c.name.toLowerCase().includes(newName.trim().toLowerCase())).slice(0, 3).map(c => (<p key={c.id} className="text-xs bg-yellow-100 px-2 py-1.5 rounded font-bold">⚠️ Ye pehle se hai: {c.name} — {c.phone || "No Phone"} — Baqi Rs {c.total_udhar.toLocaleString()} — Isi me jayega, naya nahi banega</p>))}
          {newPhone.trim().length >= 9 && list.filter(c => (c.phone || "").replace(/[\s-]/g, "").endsWith(newPhone.trim().replace(/[\s-]/g, "").slice(-9))).slice(0, 3).map(c => (<p key={c.id} className="text-xs bg-yellow-100 px-2 py-1.5 rounded font-bold">📞 Is number pe pehle se hai: {c.name} — Baqi Rs {c.total_udhar.toLocaleString()}</p>))}
          <label className="block text-xs font-bold text-slate-600">📅 Udhar kab ka hai? — Date select karo</label>
          <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm font-bold" />
          <input type="number" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} placeholder="💰 Kitna Udhar hai? e.g. 5000" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm font-black" />
          <input value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="📝 Note — e.g. Phone liya tha" className="w-full bg-white px-3 py-2.5 rounded-lg border outline-none text-sm" />
          <button onClick={() => addNewKhata()} disabled={savingNew} className="w-full bg-slate-900 text-white py-3 rounded-lg font-black text-sm disabled:opacity-50">{savingNew ? "⏳ Saving..." : "✅ Save Naya Udhar Khata"}</button>
        </div>
      )}
      <div className="space-y-3 mt-3">
        {filtered.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl border overflow-hidden">
            <div onClick={() => setExpanded(expanded === c.id ? null : c.id)} className="w-full px-5 py-4 flex justify-between items-start text-left cursor-pointer hover:bg-slate-50">
              <div><p className="font-black text-sm">{c.name} <span className="text-slate-400 font-bold text-xs">#{c.id}</span></p><p className="text-[11px] text-slate-500 mt-0.5">{c.phone || "No Phone"}{c.cnic ? ` • CNIC ${c.cnic}` : ""} • {c.sales.length} Bills</p>{c.address && <p className="text-[11px] text-slate-500">🏠 {c.address}</p>}{c.guarantor_name && <p className="text-[11px] text-amber-600 font-bold">Guarantor: {c.guarantor_name} {c.guarantor_phone || ""}</p>}<p className="text-xs mt-1"><span className="text-blue-500 font-bold">Rs {c.total_udhar.toLocaleString()}</span> <span className="text-slate-500">Bill Rs {c.totalBill.toLocaleString()} Paid Rs {c.totalPaid.toLocaleString()}{c.returns.length > 0 ? ` Return Rs ${c.returns.reduce((a, k) => a + k.amount, 0).toLocaleString()}` : ""}</span></p></div>
              <div className="flex gap-2 items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => startCustEdit(c)} className="bg-white border px-3 py-2 rounded-full text-xs font-bold">✏️ Edit</button>
                {c.total_udhar <= 0 ? (<><span className="px-4 py-2 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">✅ Clear</span><button onClick={() => handleDeleteCustomer(c.id, c.name)} className="bg-blue-50 text-blue-600 border border-blue-200 px-3 py-2 rounded-full text-xs font-bold hover:bg-blue-600 hover:text-white transition">🗑️ Delete</button></>) : (<span className="px-4 py-2 rounded-full text-xs font-bold bg-blue-600 text-white">Wusool</span>)}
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
                {c.udharEntries.length > 0 && (
                  <div className="mt-1 mb-3">
                    <p className="font-black text-sm">📒 Udhar History - {c.name}</p>
                    <div className="space-y-1 mt-2">
                      {c.udharEntries.map((u) => (
                        <div key={u.id}>
                          <div className="flex justify-between text-sm bg-amber-50 rounded-lg px-3 py-2">
                            <span className="text-amber-800 font-bold">Rs {u.amount.toLocaleString()} • {wusoolReasonLabel(u.reason)}{u.note ? <span className="block text-[11px] font-bold text-slate-600">📝 {u.note}</span> : null}
                              {!canEditEntry(u) && <span className="block text-[10px] font-bold text-slate-500">🔒 Sale / Qist wala Udhar — yahan se edit nahi hoga</span>}
                            </span>
                            <span className="text-xs text-slate-500 shrink-0 ml-2 text-right">{fmtDT(u.created_at)}
                              {canEditEntry(u) && (
                                <span className="flex gap-1 mt-1 justify-end">
                                  <button onClick={() => startEdit(u)} className="bg-white border px-2 py-0.5 rounded text-[10px] font-bold">✏️</button>
                                  <button onClick={() => handleDeleteEntry(u)} className="bg-white border border-red-200 text-red-600 px-2 py-0.5 rounded text-[10px] font-bold">🗑️</button>
                                </span>
                              )}
                            </span>
                          </div>
                          {editingId === u.id && (
                            <div className="flex gap-1 mt-1 bg-white border rounded-lg p-2"><input type="number" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="w-24 bg-slate-50 border px-2 py-1.5 rounded text-xs font-bold outline-none" /><input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Note" className="flex-1 bg-slate-50 border px-2 py-1.5 rounded text-xs outline-none" /><button onClick={() => void handleSaveEdit(u.id)} disabled={savingEdit} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-bold disabled:opacity-50">{savingEdit ? "..." : "Save"}</button><button onClick={() => setEditingId(null)} className="bg-white border px-2 py-1.5 rounded text-xs">Cancel</button></div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {/* ✅ NAYA — Aur Udhar: Isi customer me */}
                <div className="mt-2 mb-3">
                  {moreUdharCust === c.id ? (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-2 space-y-2">
                      <p className="font-black text-sm">➕ {c.name} ko Aur Udhar Do</p>
                      <input type="number" value={moreUdharAmount} onChange={(e) => setMoreUdharAmount(e.target.value)} placeholder="💰 Kitna aur Udhar? e.g. 50000" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-black outline-none" />
                      <input value={moreUdharNote} onChange={(e) => setMoreUdharNote(e.target.value)} placeholder="📝 Reason / Note — e.g. Phone liya tha / Charger liya" className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none" />
                      <label className="block text-xs font-bold text-slate-600">📅 Date — khaali chhoro to aaj ki date</label>
                      <input type="date" value={moreUdharDate} onChange={(e) => setMoreUdharDate(e.target.value)} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none" />
                      <div className="flex gap-2">
                        <button onClick={() => { setMoreUdharCust(null); setMoreUdharAmount(""); setMoreUdharNote(""); setMoreUdharDate(""); }} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">Cancel</button>
                        <button onClick={() => askAddMoreUdhar(c)} disabled={savingMore} className="flex-1 bg-amber-500 text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{savingMore ? "..." : "✅ Save Aur Udhar"}</button>
                      </div>
                    </div>
                  ) : (
                    <button onClick={() => { setMoreUdharCust(c.id); setMoreUdharAmount(""); setMoreUdharNote(""); setMoreUdharDate(""); }} className="w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl font-black text-sm">➕ Aur Udhar Add Karo — Isi Customer Ko</button>
                  )}
                </div>
                <p className="font-black text-sm">🛒 Items Bought ({c.sales.reduce((a, s) => a + s.items.length, 0)})</p>
                <div className="space-y-2 mt-2">
                  {c.sales.flatMap((s) => s.items).map((it, idx) => (
                    <div key={idx} className="flex justify-between items-center bg-slate-50 rounded-xl px-3 py-2"><div><p className="font-bold text-sm">{it.product_name} {imeiLabel(it.imei, it.imei2) ? <span className="text-[10px] bg-yellow-100 px-1.5 py-0.5 rounded font-bold">{imeiLabel(it.imei, it.imei2)}</span> : null}</p><p className="text-[11px] text-slate-500">Qty {Number(it.qty)} pcs • Rs {it.price} • Bill #{it.sale_id}</p></div><b className="text-sm">Rs {(it.price * it.qty).toFixed(2)}</b></div>
                  ))}
                  {c.sales.length === 0 && <p className="text-slate-400 text-sm">Koi sale record nahi — Udhar Khata tha</p>}
                </div>
                <div className="mt-4">
                  <p className="font-bold text-sm">Wusool History - {c.name}</p>
                  <div className="space-y-1 mt-2">
                    {c.wusool.map((w) => {
                      const noteText = (w.note || "").replace("Payment Received - ", "").replace("Payment Received", "").trim();
                      return (
                        <div key={w.id}>
                          <div className="flex justify-between text-sm bg-emerald-50 rounded-lg px-3 py-2">
                            <span className="text-emerald-700 font-bold">Rs {w.amount.toLocaleString()} <span className="text-[11px] bg-white px-1.5 py-0.5 rounded font-bold text-slate-600">{wusoolReasonLabel(w.reason)}{noteText ? ` - ${noteText}` : ""}</span>{isLockedEntry(w.note) && <span className="block text-[10px] font-bold text-slate-500">🔒 Qist / Advance — yahan se edit nahi hoga</span>}</span>
                            <span className="text-xs text-slate-500 shrink-0 ml-2 text-right">{fmtDT(w.created_at)}<span className="flex gap-1 mt-1 justify-end"><button onClick={() => void printCustomer(c)} disabled={printing} className="bg-slate-900 text-white px-2 py-0.5 rounded text-[10px] disabled:opacity-50">Print</button>{canEditEntry(w) && (<><button onClick={() => startEdit(w)} className="bg-white border px-2 py-0.5 rounded text-[10px] font-bold">✏️</button><button onClick={() => handleDeleteEntry(w)} className="bg-white border border-red-200 text-red-600 px-2 py-0.5 rounded text-[10px] font-bold">🗑️</button></>)}</span></span>
                          </div>
                          {editingId === w.id && (
                            <div className="flex gap-1 mt-1 bg-white border rounded-lg p-2"><input type="number" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="w-24 bg-slate-50 border px-2 py-1.5 rounded text-xs font-bold outline-none" /><input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Note" className="flex-1 bg-slate-50 border px-2 py-1.5 rounded text-xs outline-none" /><button onClick={() => void handleSaveEdit(w.id)} disabled={savingEdit} className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-bold disabled:opacity-50">{savingEdit ? "..." : "Save"}</button><button onClick={() => setEditingId(null)} className="bg-white border px-2 py-1.5 rounded text-xs">Cancel</button></div>
                          )}
                        </div>
                      );
                    })}
                    {c.wusool.length === 0 && <p className="text-slate-400 text-sm">Abhi tak koi Wusool nahi hua</p>}
                  </div>
                </div>
                {c.returns.length > 0 && (
                  <div className="mt-3"><p className="font-bold text-sm">↩️ Return History</p><div className="space-y-1 mt-2">{c.returns.map((w) => (<div key={w.id} className="flex justify-between text-sm bg-blue-50 rounded-lg px-3 py-2"><span className="text-blue-700 font-bold">- Rs {w.amount.toLocaleString()} • {w.note}</span><span className="text-xs text-slate-500">{fmtDT(w.created_at)}</span></div>))}</div></div>
                )}
                <div className="flex gap-2 mt-4"><input className="flex-1 bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500" placeholder="Wusool Amount — e.g 100" type="number" value={pay[c.id] || ""} onChange={(e) => setPay((prev) => ({ ...prev, [c.id]: e.target.value }))} /><button onClick={() => addPayment(c.id, Number(pay[c.id] || 0), c.total_udhar)} disabled={paying === c.id} className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">{paying === c.id ? "Saving..." : "Wusool"}</button><button onClick={() => void printCustomer(c)} disabled={printing} className="bg-slate-100 px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">🖨️ Print</button><button onClick={() => void shareKhataWhatsApp(c)} disabled={!waNumber(c.phone)} className="bg-emerald-600 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">💬 WhatsApp</button></div>
                <div className="flex gap-2 mt-2"><select value={payReason[c.id] || ""} onChange={(e) => setPayReason((prev) => ({ ...prev, [c.id]: e.target.value }))} className="flex-1 bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none"><option value="">⚠️ Reason Select Karo — Ye paisa kis cheez ka hai?</option>{WUSOOL_REASONS.filter((r) => r.value !== "cash_udhar").map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></div>
                {(payReason[c.id] === "other" || payReason[c.id] === "accessories") && (<input value={payDetail[c.id] || ""} onChange={(e) => setPayDetail((prev) => ({ ...prev, [c.id]: e.target.value }))} placeholder={payReason[c.id] === "accessories" ? "🎧 Kya liya tha? e.g. Charger, Cover, Handsfree" : "📝 Detail likho — e.g. Charger ka paisa"} className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 mt-2" />)}
                <div className="flex justify-between text-sm mt-3"><span className="font-bold">Total Paid: Rs {c.totalPaid.toLocaleString()}</span><span className="font-bold text-blue-500">Remaining: Rs {c.total_udhar.toLocaleString()}</span></div>
                {c.total_udhar <= 0 && (<div className="mt-4 bg-blue-50 border border-blue-100 rounded-xl p-3 flex justify-between items-center"><p className="text-xs text-blue-600 font-bold">Udhar Clear hai — Khata rakhna hai ya delete karna hai?</p><div className="flex gap-2"><button onClick={() => setExpanded(null)} className="bg-white border px-3 py-2 rounded-xl font-bold text-xs">Keep as it is</button><button onClick={() => handleDeleteCustomer(c.id, c.name)} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-xl font-bold text-xs">🗑️ Delete Khata</button></div></div>)}
              </div>
            )}
          </div>
        ))}
      </div>
      {filtered.length === 0 && (<div className="bg-white rounded-2xl border p-10 text-center mt-3"><p className="text-4xl">📒</p><p className="font-bold mt-2">Koi Khata nahi mila</p><p className="text-slate-500 text-sm">Naya Udhar Khata upar wale button se add karo, ya Sale Page → Udhar → Naam likh ke Sale karo — Yahan auto Khata ban jayega.</p><a href="/dashboard/sales" className="inline-block bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm mt-3">→ POS Sale pe jao</a></div>)}
      {pendingNew && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">📒</p><p className="font-black text-center mt-2 text-lg">{newName} ka Rs {newAmount} naya udhar khata add karna hai?</p><p className="text-slate-500 text-sm text-center mt-1">{newPhone ? `Phone: ${newPhone}` : ""} {newNote ? `• ${newNote}` : ""}</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingNew(false)} disabled={savingNew} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doAddNewKhata()} disabled={savingNew} className="flex-1 bg-amber-500 text-white py-3 rounded-xl font-bold disabled:opacity-50">{savingNew ? "⏳ Saving..." : "✅ Haan, Add Karo"}</button></div></div></div>)}
      {pendingMore && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">➕</p><p className="font-black text-center mt-2 text-lg">{pendingMore.c.name} ko Rs {pendingMore.amount} aur udhar dena hai?</p><p className="text-slate-500 text-sm text-center mt-1">{pendingMore.note}{pendingMore.date ? ` • Date: ${pendingMore.date}` : ""}</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingMore(null)} disabled={savingMore} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doAddMoreUdhar()} disabled={savingMore} className="flex-1 bg-amber-500 text-white py-3 rounded-xl font-bold disabled:opacity-50">{savingMore ? "⏳ Saving..." : "✅ Haan, Add Karo"}</button></div></div></div>)}
      {pendingDeleteEntry && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">⚠️</p><p className="font-black text-center mt-2 text-lg">Ye Wusool entry delete karni hai?</p><p className="text-slate-500 text-sm text-center mt-1">Rs {pendingDeleteEntry.amount} • Baqi hisaab auto theek ho jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingDeleteEntry(null)} disabled={deletingEntry} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doDeleteEntry()} disabled={deletingEntry} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deletingEntry ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button></div></div></div>)}
      {pendingPayment && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">💰</p><p className="font-black text-center mt-2 text-lg">Rs {pendingPayment.amount} Wusool karna hai?</p><p className="text-slate-500 text-sm text-center mt-1">Reason: {pendingPayment.label}{pendingPayment.detail ? ` - ${pendingPayment.detail}` : ""}<br />Baqi Rs {pendingPayment.current - pendingPayment.amount} reh jayega</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingPayment(null)} disabled={paying !== null} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doAddPayment()} disabled={paying !== null} className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{paying !== null ? "⏳ Saving..." : "✅ Haan, Wusool Karo"}</button></div></div></div>)}
      {pendingDeleteCustomer && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4"><p className="text-4xl text-center">⚠️</p><p className="font-black text-center mt-2 text-lg">{pendingDeleteCustomer.name} ka Khata DELETE karna hai?</p><p className="text-slate-500 text-sm text-center mt-1">Customer + Khata History delete ho jayega. Sales History (Bills) delete NAHI hogi. Pakka?</p><div className="flex gap-2 mt-4"><button onClick={() => setPendingDeleteCustomer(null)} disabled={deletingCustomer} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button><button onClick={() => void doDeleteCustomer()} disabled={deletingCustomer} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{deletingCustomer ? "⏳ Deleting..." : "🗑️ Haan, Delete Karo"}</button></div></div></div>)}
    </div>
  );
}