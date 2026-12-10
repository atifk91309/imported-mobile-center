"use client";
import { useEffect, useMemo, useState } from "react";
import { getDb, processReturn, SHOP, type Sale, type SaleItem } from "@/lib/db";
import { invoke } from "@tauri-apps/api/core";

type SaleWithItems = Sale & { items: SaleItem[]; customerName: string };
type Period = "today" | "weekly" | "monthly" | "all";
type TypeFilter = "all" | "cash" | "udhar" | "qist";
type PaperSize = "80mm" | "58mm";

function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `(IMEI 1: ${a} • IMEI 2: ${b})`;
  if (a) return `(IMEI 1: ${a})`;
  if (b) return `(IMEI 2: ${b})`;
  return "";
}
// ✅ Excel helpers — same jaisa Khata / Qarz / Qist page me hai
function excelPhone(p?: string) { return (p || "").replace(/\D/g, ""); }
function excelDate(d?: string) { return (d || "").slice(0, 10); }
function cleanReason(s: string) { return (s || "").replace(/[^\x00-\x7F]/g, "").replace(/\s+/g, " ").trim(); }
async function downloadExcel(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return alert("Export ke liye koi data nahi hai");
  const headers = Object.keys(rows[0]);
  const widths: Record<string, number> = {
    "Bill #": 90, "Naam": 150, "Date": 115, "Type": 110, "Item": 220, "IMEI": 280,
    "Qty": 70, "Price": 110, "Amount": 110, "Total Bill": 120, "Cash": 110, "Change": 110, "Profit": 110, "Status": 90,
  };
  const esc = (v: string | number) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cols = headers.map((h) => `<col width="${widths[h] || 120}">`).join("");
  const head = headers.map((h) => `<th style="background:#0f172a;color:#fff;font-weight:bold;padding:6px;border:1px solid #999;text-align:left;">${esc(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${headers.map((h) => {
    const isText = h === "Date" || h === "IMEI";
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

export default function History() {
  const [sales, setSales] = useState<SaleWithItems[]>([]);
  const [udharPending, setUdharPending] = useState(0);
  const [cashBaqi, setCashBaqi] = useState(0);
  const [period, setPeriod] = useState<Period>("weekly");
  const [filter, setFilter] = useState<TypeFilter>("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [returnQty, setReturnQty] = useState<Record<string, number>>({});
  const [paperSize, setPaperSize] = useState<PaperSize>("80mm");
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pendingReturn, setPendingReturn] = useState<{ sale: SaleWithItems; item: SaleItem; qty: number } | null>(null);
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("imc-paper-size");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "58mm" || saved === "80mm") setPaperSize(saved);
    } catch { /* ignore */ }
  }, []);

  function changePaperSize(v: PaperSize) {
    setPaperSize(v);
    try { localStorage.setItem("imc-paper-size", v); } catch { /* ignore */ }
  }

  async function load() {
    const db = await getDb();
    const rows = await db.select<Sale[]>("SELECT * FROM sales ORDER BY id DESC LIMIT 500");
    const customers = await db.select<{ id: number; name: string }[]>("SELECT id, name FROM customers");
    const allItems: SaleItem[] = rows.length
      ? await db.select<SaleItem[]>(`SELECT * FROM sale_items WHERE sale_id IN (${rows.map((_, i) => `$${i + 1}`).join(",")})`, rows.map((s) => s.id))
      : [];
    const bySale = new Map<number, SaleItem[]>();
    for (const it of allItems) {
      const arr = bySale.get(it.sale_id) ?? [];
      arr.push(it);
      bySale.set(it.sale_id, arr);
    }
    setSales(rows.map((s) => ({
      ...s,
      items: bySale.get(s.id) ?? [],
      customerName: s.customer_id ? customers.find((c) => c.id === s.customer_id)?.name ?? "Unknown" : "Walk-in",
    })));
    const u = await db.select<{ t: number }[]>("SELECT COALESCE(SUM(total_udhar),0) as t FROM customers");
    setUdharPending(u[0]?.t ?? 0);
    const cashRow = await db.select<{ t: number }[]>(`
      SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0)
           - COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as t
      FROM khata WHERE reason='cash_udhar'
    `);
    setCashBaqi(Math.max(0, cashRow[0]?.t ?? 0));
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  async function handlePartialReturn(sale: SaleWithItems, item: SaleItem, qty: number) {
    if (qty <= 0 || qty > item.qty) return alert(`Sirf 1 se ${item.qty} tak return ho sakta hai`);
    setPendingReturn({ sale, item, qty });
  }

  async function doReturn() {
    if (!pendingReturn || returning) return;
    const { sale, item, qty } = pendingReturn;
    setReturning(true);
    try {
      await processReturn({
        saleId: sale.id, itemId: item.id,
        productId: item.product_id ?? null, productName: item.product_name,
        qty, itemQty: item.qty, price: item.price, cost: item.cost ?? item.price,
        saleType: sale.type, customerId: sale.customer_id,
        saleTotal: sale.total, saleProfit: sale.profit ?? 0,
        unitFactor: 1,
      });
      alert(`✅ ${item.product_name} x${qty} Return — Rs ${item.price * qty} customer ko WAPIS do`);
      setPendingReturn(null);
      setReturnQty({});
      void load();
    } catch (e) { alert("Return fail: " + String(e)); }
    finally { setReturning(false); }
  }

  async function openPrintWindow(html: string, title: string) {
    if (printing) return;
    setPrinting(true);
    await new Promise<void>((resolve) => {
      const old = document.getElementById("print-frame");
      if (old) old.remove();
      const iframe = document.createElement("iframe");
      iframe.id = "print-frame";
      iframe.title = title;
      iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
      iframe.srcdoc = html;
      document.body.appendChild(iframe);
      iframe.onload = () => {
        setTimeout(() => {
          try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch { /* ignore */ }
          setTimeout(() => { iframe.remove(); resolve(); }, 1500);
        }, 400);
      };
      setTimeout(() => { if (document.getElementById("print-frame")) { iframe.remove(); resolve(); } }, 5000);
    });
    setPrinting(false);
  }

  function printOldBill(sale: SaleWithItems) {
    const is58 = paperSize === "58mm";
    const pageW = is58 ? "58mm" : "80mm";
    const bodyW = is58 ? "46mm" : "72mm";
    const fmt = (n: number) => Number(n || 0).toFixed(2);
    const imeiHtml = (imei?: string, imei2?: string) => {
      const a = (imei || "").trim();
      const b = (imei2 || "").trim();
      if (a && b) return `<br/><span style="font-size:10px;">IMEI 1: ${a}<br/>IMEI 2: ${b}</span>`;
      if (a) return `<br/><span style="font-size:10px;">IMEI 1: ${a}</span>`;
      if (b) return `<br/><span style="font-size:10px;">IMEI 2: ${b}</span>`;
      return "";
    };
    const itemsHtml = sale.items.map((c) => `<tr><td style="border:2px solid #000; padding:3px 4px; text-align:left; font-weight:900;">${c.product_name.toUpperCase()}${imeiHtml(c.imei, c.imei2)}</td><td style="border:2px solid #000; padding:3px 4px; text-align:center; font-weight:900;">${Number(c.qty || 0)}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${fmt(Number(c.price || 0))}</td><td style="border:2px solid #000; padding:3px 4px; text-align:right; font-weight:900;">${fmt(Number(c.price || 0) * Number(c.qty || 0))}</td></tr>`).join("");
    const totalQty = sale.items.reduce((s, c) => s + Number(c.qty || 0), 0);
    const d = new Date(sale.created_at);
    const printCustomer = sale.customerName && sale.customerName !== "Walk-in" ? sale.customerName.toUpperCase() : "CASH";
    const html = `<html><head><meta charset="utf-8"><title>Bill #${sale.id} - Reprint</title><style>@page { size: ${pageW} auto; margin: 0; } * { margin:0; padding:0; box-sizing:border-box; } body { font-family: Arial; font-weight:900; width: ${bodyW}; margin: 0 auto; font-size: 13px; color:#000; background:#fff; } h1 { font-size: 20px; text-align:center; } .addr { text-align:center; font-size: 11px; line-height:1.3; margin-top:2px; } table { width:100%; border-collapse:collapse; border:2px solid #000; margin-top:6px; } th, td { border:2px solid #000; padding:3px 4px; font-weight:900; } .thanks { text-align:center; margin-top:10px; }</style></head><body><h1>${SHOP.name.toUpperCase()}</h1><div class="addr">${SHOP.address}<br/>${SHOP.owner}: ${SHOP.phone}</div><p style="margin-top:5px;">Bill #${sale.id} • ${d.toLocaleDateString("en-GB")} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><p>Customer: ${printCustomer} (REPRINT)</p><table><tr><th style="text-align:left">Item</th><th>Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Amount</th></tr>${itemsHtml}</table><table><tr><td>Sub Total</td><td style="text-align:right">${fmt(sale.total)}</td></tr><tr><td><b>Grand Total</b></td><td style="text-align:right"><b>${fmt(sale.total)}</b></td></tr><tr><td>Payment</td><td style="text-align:right">${sale.type === "udhar" ? "0.00" : fmt(sale.cash)}</td></tr><tr><td>Change</td><td style="text-align:right">${sale.type === "cash" ? fmt(sale.change_amt) : "0.00"}</td></tr></table><p style="margin-top:5px;">Items: ${totalQty} pcs</p><div class="thanks">THANK YOU<br/>FOR YOUR KIND VISIT.</div></body></html>`;
    void openPrintWindow(html, `Bill #${sale.id} - Reprint`);
  }

  const filtered = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    if (period === "today") start.setHours(0, 0, 0, 0);
    if (period === "weekly") start.setDate(now.getDate() - 7);
    if (period === "monthly") start.setMonth(now.getMonth() - 1);
    return sales.filter((s) => {
      if (period !== "all") {
        const d = new Date(s.created_at);
        if (!Number.isNaN(d.getTime()) && d < start) return false;
      }
      if (filter === "cash" && s.type !== "cash") return false;
      if (filter === "udhar" && s.type !== "udhar" && s.type !== "qist") return false;
      if (filter === "qist" && s.type !== "qist") return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const inItems = s.items.some((i) => i.product_name.toLowerCase().includes(q) || (i.imei || "").toLowerCase().includes(q) || (i.imei2 || "").toLowerCase().includes(q));
        const inCust = s.customerName.toLowerCase().includes(q);
        const inId = String(s.id).includes(q);
        if (!inItems && !inCust && !inId) return false;
      }
      return true;
    });
  }, [sales, period, filter, search]);

  // ✅ NAYA — History Excel — filtered list hi jayegi
  async function exportHistory() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: Record<string, string | number>[] = [];
      for (const s of filtered) {
        if (s.items.length === 0) {
          rows.push({ "Bill #": s.id, "Naam": s.customerName, "Date": excelDate(s.created_at), "Type": s.type, "Item": "", "IMEI": "", "Qty": 0, "Price": 0, "Amount": 0, "Total Bill": s.total, "Cash": s.cash, "Change": s.change_amt, "Profit": s.profit ?? 0, "Status": s.type });
          continue;
        }
        for (const it of s.items) {
          rows.push({ "Bill #": s.id, "Naam": s.customerName, "Date": excelDate(s.created_at), "Type": s.type, "Item": cleanReason(it.product_name), "IMEI": imeiLabel(it.imei, it.imei2), "Qty": it.qty, "Price": it.price, "Amount": it.price * it.qty, "Total Bill": s.total, "Cash": s.cash, "Change": s.change_amt, "Profit": s.profit ?? 0, "Status": s.type });
        }
      }
      await downloadExcel("Sales-History-Report", rows);
    } finally { setExporting(false); }
  }

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; sales: SaleWithItems[] }>();
    for (const s of filtered) {
      const d = new Date(s.created_at);
      const key = Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleDateString("en-CA");
      const label = Number.isNaN(d.getTime()) ? s.created_at : d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
      if (!map.has(key)) map.set(key, { label, sales: [] });
      map.get(key)!.sales.push(s);
    }
    return [...map.values()];
  }, [filtered]);

  const totalSale = filtered.reduce((a, s) => a + s.total, 0);
  const totalProfit = filtered.reduce((a, s) => a + (s.profit ?? 0), 0);
  const periodLabel = period === "today" ? "TODAY" : period === "weekly" ? "WEEKLY" : period === "monthly" ? "MONTHLY" : "ALL TIME";
  const pill = (active: boolean) =>
    `px-4 py-1.5 rounded-full text-sm font-bold transition ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`;

  return (
    <div className="p-6 max-w-5xl mx-auto w-full">
      <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-center gap-2 text-sm font-bold text-blue-800 mb-4 flex-wrap">
        <span>📒</span> Total Udhar Pending: Rs {Math.max(0, udharPending - cashBaqi).toLocaleString()} (Khata / Qist) • 💸 Cash Udhar: Rs {cashBaqi.toLocaleString()} • Total: Rs {udharPending.toLocaleString()}
      </div>

      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-2">🧾 {SHOP.name} - Sales History</h1>
          <p className="text-slate-500 text-xs font-bold mt-1 tracking-wide">
            {periodLabel} • {filtered.length} sales • Rs {totalSale.toLocaleString()} • Profit Rs {totalProfit.toLocaleString()}
          </p>
        </div>
        <div className="flex gap-2 items-center">
          <label className="bg-white border px-3 py-2 rounded-full text-xs font-bold flex items-center gap-1">🖨️ Printer:
            <select value={paperSize} onChange={(e) => changePaperSize(e.target.value as PaperSize)} className="outline-none bg-transparent font-black cursor-pointer">
              <option value="80mm">80mm</option>
              <option value="58mm">58mm</option>
            </select>
          </label>
          <button onClick={() => void exportHistory()} disabled={exporting} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-full text-sm font-bold disabled:opacity-50">{exporting ? "⏳ Saving..." : "📥 Excel"}</button>
          <a href="/dashboard/sales" className="bg-blue-600 text-white px-4 py-2 rounded-full text-sm font-bold hover:bg-blue-700">+ New Sale</a>
        </div>
      </div>

      <div className="bg-white rounded-2xl border p-4 mt-4">
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setPeriod("today")} className={pill(period === "today")}>Today</button>
          <button onClick={() => setPeriod("weekly")} className={pill(period === "weekly")}>Weekly</button>
          <button onClick={() => setPeriod("monthly")} className={pill(period === "monthly")}>Monthly</button>
          <button onClick={() => setPeriod("all")} className={pill(period === "all")}>All</button>
        </div>
        <div className="flex gap-2 mt-3 flex-wrap">
          <button onClick={() => setFilter("all")} className={pill(filter === "all")}>All</button>
          <button onClick={() => setFilter("cash")} className={pill(filter === "cash")}>Cash</button>
          <button onClick={() => setFilter("udhar")} className={pill(filter === "udhar")}>Udhar</button>
          <button onClick={() => setFilter("qist")} className={pill(filter === "qist")}>Qist</button>
        </div>
        <input
          className="w-full bg-slate-50 border px-4 py-3 rounded-xl mt-3 outline-none focus:ring-2 focus:ring-blue-500 text-sm"
          placeholder="🔍 Search mobile / customer / IMEI 1 / IMEI 2 / bill #..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="mt-4 space-y-4">
        {groups.map((g) => {
          const dayTotal = g.sales.reduce((a, s) => a + s.total, 0);
          const dayProfit = g.sales.reduce((a, s) => a + (s.profit ?? 0), 0);
          return (
            <div key={g.label} className="bg-white rounded-2xl border overflow-hidden">
              <div className="flex justify-between items-center px-5 py-3 border-b bg-slate-50/60">
                <span className="font-black text-sm">{g.label} • {g.sales.length} sales</span>
                <span className="text-xs font-bold text-slate-500">Rs {dayTotal.toLocaleString()} Profit <span className="text-emerald-600">+{dayProfit.toLocaleString()}</span></span>
              </div>
              <div className="divide-y">
                {g.sales.map((s) => (
                  <div key={s.id} className="px-5 py-3">
                    <button onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="w-full flex justify-between items-start text-left">
                      <div className="flex-1 min-w-0">
                        <div className="space-y-0.5">
                          {s.items.map((it, idx) => (
                            <p key={idx} className="font-bold text-sm truncate">• {it.product_name} {imeiLabel(it.imei, it.imei2)} <b>x{it.qty}</b> — Rs {(it.price * it.qty).toLocaleString()}</p>
                          ))}
                          {s.items.length === 0 && <p className="font-bold text-sm">Sale #{s.id}</p>}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Rs {s.total.toLocaleString()} • Profit Rs {(s.profit ?? 0).toLocaleString()} • {new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} • {s.customerName !== "Walk-in" ? `${s.customerName} • ` : ""}{s.type === "cash" ? "Cash" : s.type === "qist" ? "Qist" : "Udhar"} • {expanded === s.id ? "▲ Hide" : "▼ Return / Details"}
                        </p>
                      </div>
                      <div className="text-right shrink-0 ml-4 flex flex-col items-end gap-1">
                        <p className="font-black text-sm">Rs {s.total.toLocaleString()}</p>
                        <p className="text-[11px] text-slate-400">Bill #{s.id}</p>
                      </div>
                    </button>
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => printOldBill(s)} disabled={printing} className="flex-1 bg-slate-900 text-white py-2 rounded-xl text-xs font-bold hover:bg-black disabled:opacity-50">🖨️ Print Bill #{s.id}</button>
                      <button onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="flex-1 bg-slate-100 py-2 rounded-xl text-xs font-bold">{expanded === s.id ? "▲ Hide Details" : "▼ Return / Details"}</button>
                    </div>
                    {expanded === s.id && (
                      <div className="mt-2 bg-slate-50 rounded-xl p-3 text-xs space-y-2">
                        {s.items.map((it, idx) => {
                          const key = `${s.id}-${it.id}`;
                          const rq = returnQty[key] ?? 1;
                          return (
                            <div key={idx} className="bg-white rounded-lg p-2 border">
                              <div className="flex justify-between"><span className="font-bold">{it.product_name} {imeiLabel(it.imei, it.imei2)} x{it.qty}</span><b>Rs {(it.price * it.qty).toLocaleString()}</b></div>
                              <p className="text-slate-500">Qty {it.qty} pcs x Rs {it.price}</p>
                              <div className="flex gap-1.5 mt-1 items-center">
                                <div className="flex items-center border rounded-lg overflow-hidden"><button onClick={() => setReturnQty((m) => ({ ...m, [key]: Math.max(1, rq - 1) }))} className="px-2 py-1 bg-slate-100 font-black">-</button><span className="px-2 font-bold">{rq}/{it.qty}</span><button onClick={() => setReturnQty((m) => ({ ...m, [key]: Math.min(it.qty, rq + 1) }))} className="px-2 py-1 bg-slate-100 font-black">+</button></div>
                                <button onClick={() => void handlePartialReturn(s, it, rq)} className="flex-1 bg-blue-50 text-blue-600 py-1.5 rounded-lg font-bold">↩ Return x{rq}</button>
                                <button onClick={() => void handlePartialReturn(s, it, it.qty)} className="bg-slate-100 px-2 py-1.5 rounded-lg font-bold">All {it.qty}</button>
                              </div>
                            </div>
                          );
                        })}
                        <div className="flex justify-between pt-1 border-t font-bold"><span>Cash: Rs {s.cash.toLocaleString()} | Change: Rs {s.change_amt.toLocaleString()}</span><span>{s.type.toUpperCase()}</span></div>
                        <button onClick={() => printOldBill(s)} disabled={printing} className="w-full bg-slate-900 text-white py-2.5 rounded-xl font-bold disabled:opacity-50">{printing ? "⏳ Printing..." : `🖨️ Is Bill Ko Dobara Print Karo (${paperSize})`}</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {groups.length === 0 && (
        <div className="bg-white rounded-2xl border p-10 text-center mt-4">
          <p className="text-4xl">🧾</p>
          <p className="font-bold mt-2">No sales found</p>
          <p className="text-slate-500 text-sm">Is period me koi sale nahi hui, ya search match nahi hua.</p>
        </div>
      )}

      {pendingReturn && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">↩️</p>
            <p className="font-black text-center mt-2 text-lg">{pendingReturn.item.product_name} x{pendingReturn.qty} Return karna hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">Stock wapis ayega • Rs {(pendingReturn.item.price * pendingReturn.qty).toFixed(2)} customer ko WAPIS do</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingReturn(null)} disabled={returning} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doReturn()} disabled={returning} className="flex-1 bg-blue-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">{returning ? "⏳ Returning..." : "✅ Haan, Return Karo"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}