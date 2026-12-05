"use client";
import { useEffect, useState } from "react";
import { getDb, addMyDebt, payMyDebt, SHOP, WUSOOL_REASONS, wusoolReasonLabel, type MyDebt } from "@/lib/db";

type DebtWithPayments = MyDebt & { payments: { id: number; amount: number; note: string; created_at: string }[] };

// ✅ CHECKED + FIXED — Time 12-hour me: 09:13:47 PM (24-hour nahi: 21:13:47)
function fmtDT(d: string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleString("en-GB", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: true,
  });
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

  // ✅ NAYA — Tauri me confirm() kaam nahi karta, is liye 2 apne popup:
  const [pendingSave, setPendingSave] = useState(false);
  const [pendingPay, setPendingPay] = useState<{ d: MyDebt; amt: number; note: string; label: string } | null>(null);
  const [paying, setPaying] = useState(false);

  async function load() {
    const db = await getDb();
    const debts = await db.select<MyDebt[]>("SELECT * FROM my_debts ORDER BY status='pending' DESC, due_date ASC, id DESC");
    const payments = await db.select<{ id: number; debt_id: number; amount: number; note: string; created_at: string }[]>("SELECT * FROM debt_payments ORDER BY id DESC");
    setList(debts.map((d) => ({ ...d, payments: payments.filter((p) => p.debt_id === d.id) })));
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  // ✅ NAYA — Qarz Save: pehle popup, YES pe asli save:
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
      setShowForm(false);
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setSaving(false); }
  }

  // ✅ NAYA — Qarz Payment: pehle popup, YES pe asli payment:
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
      setPayAmt((m) => ({ ...m, [d.id]: "" }));
      setPayReason((m) => ({ ...m, [d.id]: "" }));
      setPayDetail((m) => ({ ...m, [d.id]: "" }));
      void load();
    } catch (e) { alert("Fail: " + String(e)); }
    finally { setPaying(false); }
  }

  const q = search.trim().toLowerCase();
  const filtered = list.filter((d) => {
    if (filter !== "all" && d.status !== filter) return false;
    if (!q) return true;
    return d.person_name.toLowerCase().includes(q) || d.reason.toLowerCase().includes(q) || (d.phone || "").includes(q);
  });

  const totalDena = list.filter((d) => d.status === "pending").reduce((a, d) => a + d.remaining, 0);
  const totalPaid = list.reduce((a, d) => a + d.paid_amount, 0);
  const pill = (active: boolean) => `px-4 py-1.5 rounded-full text-sm font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`;
  const input = "bg-white border px-3 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-red-500 w-full text-sm";

  return (
    <div className="p-6 max-w-4xl mx-auto w-full">
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-black">💸 Mera Qarz - Dena Hai — {SHOP.name}</h1>
          <p className="text-xs text-slate-500 mt-1">Total Dena Hai: <span className="text-red-600 font-black">Rs {totalDena.toLocaleString()}</span> • De diya: Rs {totalPaid.toLocaleString()} • Total {list.length}</p>
        </div>
        <button onClick={() => setShowForm(!showForm)} className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">{showForm ? "✕ Band Karo" : "➕ Naya Qarz Add Karo"}</button>
      </div>

      {showForm && (
        <div className="bg-red-50 border border-red-200 p-4 rounded-2xl mt-4 space-y-3">
          <h3 className="font-black">➕ Naya Qarz — Kisko Dena Hai?</h3>
          <div className="grid grid-cols-2 gap-3">
            <input className={input} placeholder="👤 Naam * — e.g. Lahore Supplier" value={personName} onChange={(e) => setPersonName(e.target.value)} />
            <input className={input} placeholder="📞 Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <select className={input} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="supplier">Supplier</option>
              <option value="dost">Dost</option>
              <option value="other">Other</option>
            </select>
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
              <span className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${d.status === "clear" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{d.status === "clear" ? "✅ Clear" : "💸 Dena Hai"}</span>
            </div>
            {expanded === d.id && (
              <div className="px-5 pb-4 border-t pt-3">
                {d.payments.length > 0 && (
                  <div className="space-y-1 mb-3">
                    {d.payments.map((p) => (
                      <div key={p.id} className="flex justify-between text-sm bg-emerald-50 rounded-lg px-3 py-2">
                        <span className="text-emerald-700 font-bold">Rs {p.amount.toLocaleString()} diya • {p.note === "Payment diya" ? "📒 Purana - Reason nahi likha tha" : p.note}</span>
                        <span className="text-xs text-slate-500">{fmtDT(p.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {d.status === "pending" && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input type="number" className="flex-1 bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder={`Kitna dena hai? Baqi Rs ${d.remaining}`} value={payAmt[d.id] || ""} onChange={(e) => setPayAmt((m) => ({ ...m, [d.id]: e.target.value }))} />
                      <button onClick={() => doPay(d)} className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">💸 Paisa De Diya</button>
                    </div>
                    <select
                      value={payReason[d.id] || ""}
                      onChange={(e) => setPayReason((m) => ({ ...m, [d.id]: e.target.value }))}
                      className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none"
                    >
                      <option value="">⚠️ Reason Select Karo — Ye paisa kis cheez ka hai?</option>
                      {WUSOOL_REASONS.filter((r) => r.value !== "cash_udhar").map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                    {(payReason[d.id] === "other" || payReason[d.id] === "accessories") && (
                      <input
                        value={payDetail[d.id] || ""}
                        onChange={(e) => setPayDetail((m) => ({ ...m, [d.id]: e.target.value }))}
                        placeholder={payReason[d.id] === "accessories" ? "🎧 Kya tha? e.g. Charger, Cover" : "📝 Detail likho — e.g. Charger ka paisa"}
                        className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none"
                      />
                    )}
                    <p className="text-[11px] text-slate-500">Qarz ki wajah: {d.reason} — Agar yehi paisa hai to Phone wala Reason select karo.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border p-10 text-center">
            <p className="text-4xl">💸</p>
            <p className="font-bold mt-2">Koi Qarz nahi hai — Alhamdulillah!</p>
            <p className="text-slate-500 text-sm">Kisi ko dena hai to upar wale button se add karo.</p>
          </div>
        )}
      </div>

      {/* ✅ NAYA — Qarz Save Confirm Popup */}
      {pendingSave && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">💸</p>
            <p className="font-black text-center mt-2 text-lg">{personName} ko Rs {totalAmount} dena hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Wajah: {reason}</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingSave(false)} disabled={saving} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doSave()} disabled={saving} className="flex-1 bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Haan, Save Karo"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ✅ NAYA — Qarz Payment Confirm Popup */}
      {pendingPay && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">💸</p>
            <p className="font-black text-center mt-2 text-lg">{pendingPay.d.person_name} ko Rs {pendingPay.amt} dena hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Reason: {pendingPay.note}<br />Baqi Rs {pendingPay.d.remaining - pendingPay.amt} reh jayega</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingPay(null)} disabled={paying} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doConfirmPay()} disabled={paying} className="flex-1 bg-red-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{paying ? "⏳ Saving..." : "✅ Haan, De Diya"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}