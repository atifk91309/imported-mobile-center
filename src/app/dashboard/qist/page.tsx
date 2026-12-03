"use client";
import { useEffect, useState } from "react";
import { getDb, createQistSale, payQist, deleteInstallment, SHOP, WUSOOL_REASONS, wusoolReasonLabel, type Installment, type Product } from "@/lib/db";

function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `IMEI 1: ${a} • IMEI 2: ${b}`;
  if (a) return `IMEI 1: ${a}`;
  if (b) return `IMEI 2: ${b}`;
  return "";
}

export default function QistPage() {
  const [list, setList] = useState<Installment[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "clear" | "late">("all");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [payAmt, setPayAmt] = useState<Record<number, string>>({});
  const [payReason, setPayReason] = useState<Record<number, string>>({});
  const [payDetail, setPayDetail] = useState<Record<number, string>>({});

  // ✅ NAYA — Suggestion ke liye
  const [stockList, setStockList] = useState<Product[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);

  // Form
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

  async function load() {
    const db = await getDb();
    setList(await db.select<Installment[]>("SELECT * FROM installments ORDER BY status='active' DESC, next_due_date ASC, id DESC"));
    setStockList(await db.select<Product[]>("SELECT * FROM products WHERE stock > 0 ORDER BY name ASC"));
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const qModel = phoneModel.trim().toLowerCase();
  const suggestions = !qModel ? stockList.slice(0, 5) : stockList.filter((p) =>
    p.name.toLowerCase().includes(qModel) || (p.imei || "").toLowerCase().includes(qModel) || (p.imei2 || "").toLowerCase().includes(qModel)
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

  async function save() {
    if (saving) return;
    if (!customerName.trim()) return alert("Customer naam likho");
    if (!phoneModel.trim()) return alert("Mobile model likho — e.g. iPhone 13");
    if (!totalPrice || Number(totalPrice) <= 0) return alert("Total Price likho");
    if (Number(advance || 0) >= Number(totalPrice)) return alert("Advance Total se kam hona chahiye");
    if (imei2.trim() && imei2.trim() === imei.trim()) return alert("⛔ IMEI 1 aur IMEI 2 ek jaisi nahi ho sakti!");
    const qAmt = Number(qistAmount || autoQist);
    if (!qAmt || qAmt <= 0) return alert("Qist Amount likho");
    if (!confirm(`${customerName} ko ${phoneModel} Qist pe dena hai?\nTotal Rs ${totalPrice} • Advance Rs ${advance || 0} • Baqi Rs ${remainingCalc} • Har Qist Rs ${qAmt} x ${totalQists}${imeiLabel(imei, imei2) ? `\n${imeiLabel(imei, imei2)}` : ""}`)) return;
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
      setCustomerName(""); setPhone(""); setCnic(""); setAddress(""); setGuarantorName(""); setGuarantorPhone("");
      setPhoneModel(""); setImei(""); setImei2(""); setTotalPrice(""); setAdvance(""); setQistAmount(""); setTotalQists("5");
      setShowForm(false);
      void load();
    } catch (e) { alert("Qist fail: " + String(e)); }
    finally { setSaving(false); }
  }

  async function doPayQist(inst: Installment) {
    const amt = Number(payAmt[inst.id] || inst.qist_amount || 0);
    if (!amt || amt <= 0) return alert("Qist amount likho");
    if (amt > inst.remaining) return alert(`Baqi sirf Rs ${inst.remaining} hai`);
    const reason = (payReason[inst.id] || "phone").trim() || "phone";
    const detail = (payDetail[inst.id] || "").trim();
    if (reason === "other" && !detail) return alert("Other me detail likho — e.g. Charger ka paisa");
    const reasonLabel = wusoolReasonLabel(reason);
    if (!confirm(`${inst.customer_name} ki Qist Rs ${amt} wusool karni hai?\nReason: ${reasonLabel}${detail ? ` - ${detail}` : ""}\nPhone: ${inst.phone_model}\nBaqi Rs ${inst.remaining - amt} reh jayega.`)) return;
    try {
      await payQist(inst.id, amt, reason, detail);
      alert(`✅ Qist Rs ${amt} wusool ho gayi — ${reasonLabel}`);
      setPayAmt((m) => ({ ...m, [inst.id]: "" }));
      setPayReason((m) => ({ ...m, [inst.id]: "" }));
      setPayDetail((m) => ({ ...m, [inst.id]: "" }));
      void load();
    } catch (e) { alert("Qist fail: " + String(e)); }
  }

  async function doDeleteQist(inst: Installment) {
    if (inst.remaining > 0) return alert(`Baqi Rs ${inst.remaining} hai — pehle poora Wusool karo, phir Delete hoga`);
    if (!confirm(`${inst.customer_name} ki Qist entry DELETE karni hai?\nYe wapas nahi aayegi.`)) return;
    try {
      await deleteInstallment(inst.id);
      alert("✅ Qist entry delete ho gayi");
      void load();
    } catch (e) { alert("Delete fail: " + String(e)); }
  }

  const today = new Date().toISOString().slice(0, 10);
  const q = search.trim().toLowerCase();
  const filtered = list.filter((i) => {
    if (filter === "active" && i.status !== "active") return false;
    if (filter === "clear" && i.status !== "clear") return false;
    if (filter === "late" && !(i.status === "active" && i.next_due_date && i.next_due_date < today)) return false;
    if (!q) return true;
    return i.customer_name.toLowerCase().includes(q) || i.phone_model.toLowerCase().includes(q) || (i.imei || "").toLowerCase().includes(q) || (i.imei2 || "").toLowerCase().includes(q);
  });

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
        <button onClick={() => setShowForm(!showForm)} className="bg-amber-500 hover:bg-amber-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm">{showForm ? "✕ Band Karo" : "➕ Nayi Qist Sale"}</button>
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
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pickPhone(p)}
                      className="w-full text-left px-3 py-2.5 hover:bg-amber-50 border-b last:border-b-0"
                    >
                      <p className="font-bold text-sm">{p.name}</p>
                      <p className="text-[11px] text-slate-500">Rs {Number(p.price).toLocaleString()} • Stock {p.stock} pcs {imeiLabel(p.imei, p.imei2) ? `• ${imeiLabel(p.imei, p.imei2)}` : "• IMEI nahi hai"}</p>
                    </button>
                  ))}
                </div>
              )}
              {showSuggest && qModel && suggestions.length === 0 && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border rounded-xl shadow-xl px-3 py-2.5 text-xs font-bold text-red-600">
                  ⚠️ Ye phone Stock me nahi hai — pehle Products me add karo
                </div>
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
          <button onClick={() => void save()} disabled={saving} className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{saving ? "⏳ Saving..." : "✅ Qist Sale Save Karo"}</button>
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
                    <button onClick={() => void doPayQist(i)} className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm">💰 Qist Wusool</button>
                  </div>
                  <select
                    value={reasonVal}
                    onChange={(e) => setPayReason((m) => ({ ...m, [i.id]: e.target.value }))}
                    className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-bold outline-none"
                  >
                    {WUSOOL_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                  {(reasonVal === "other" || reasonVal === "accessories") && (
                    <input
                      value={payDetail[i.id] || ""}
                      onChange={(e) => setPayDetail((m) => ({ ...m, [i.id]: e.target.value }))}
                      placeholder={reasonVal === "accessories" ? "🎧 Kya tha? e.g. Charger, Cover" : "📝 Detail likho — e.g. Charger ka paisa"}
                      className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm outline-none"
                    />
                  )}
                </div>
              )}
              {i.remaining === 0 && (
                <button onClick={() => void doDeleteQist(i)} className="w-full mt-2 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 py-2 rounded-xl font-bold text-sm">🗑️ Delete Entry</button>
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
    </div>
  );
}