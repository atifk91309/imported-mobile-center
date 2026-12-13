"use client";
import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getDb, searchProductsFast, getOrCreateCustomer, saveSaleAtomic, processReturn, SHOP, type Product, type Customer } from "@/lib/db";
import { openUrl } from "@tauri-apps/plugin-opener";

type CartItem = { p: Product; qty: number | ""; price: number | ""; unit_label: string; unit_factor: number; unit_cost: number; imei: string; imei2: string };
type Receipt = { id: number; items: CartItem[]; total: number; cash: number; change: number; type: string; customerName: string; customerPhone?: string; date: string; advance?: number; baqi?: number };
type SaleRow = { id: number; total: number; cash: number; change_amt: number; customer_id: number | null; type: string; profit: number; created_at: string };
type ItemRow = { id: number; sale_id: number; product_id: number | null; product_name: string; qty: number; price: number; cost: number; unit_label?: string; unit_factor?: number; imei?: string; imei2?: string };
type RecentSale = SaleRow & { items: ItemRow[]; customerName: string };
type Period = "today" | "weekly" | "monthly" | "all";
type PaperSize = "80mm" | "58mm";
const PAGE_SIZE = 12;

function waNumber(phone?: string): string {
  let p = (phone || "").replace(/\D/g, "");
  if (!p) return "";
  if (p.startsWith("0")) p = "92" + p.slice(1);
  if (p.length === 10) return "92" + p;
  return p;
}

function normalizeBarcode(v: string): string {
  return v.trim().toUpperCase().replace(/[\s-]/g, "");
}
function barcodesMatch(a: string, b: string): boolean {
  const x = normalizeBarcode(a);
  const y = normalizeBarcode(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const xNoZero = x.replace(/^0+/, "");
  const yNoZero = y.replace(/^0+/, "");
  return xNoZero !== "" && xNoZero === yNoZero;
}
function cleanScan(v: string): string {
  const q = v.trim();
  if (/^\d{15}$/.test(q)) return q;
  if (/^\d+$/.test(q) && q.length > 13) return q.slice(-13);
  if (q.length > 6 && q.length % 2 === 0) {
    const half = q.slice(0, q.length / 2);
    if (q === half + half) return half;
  }
  return q;
}
function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `IMEI 1: ${a} • IMEI 2: ${b}`;
  if (a) return `IMEI 1: ${a}`;
  if (b) return `IMEI 2: ${b}`;
  return "";
}

function SalesPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cleanMode = searchParams.get("clean") === "1";
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [qtyMap, setQtyMap] = useState<Record<number, string>>({});
  const [priceMap, setPriceMap] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [lastScanned, setLastScanned] = useState<Product | null>(null);
  const [paid, setPaid] = useState("");
  const [saleType, setSaleType] = useState<"cash" | "udhar">("cash");
  const [udharName, setUdharName] = useState("");
  const [udharPhone, setUdharPhone] = useState("");
  const [udharCnic, setUdharCnic] = useState("");
  // ✅ NAYA — Udhar Advance
  const [advance, setAdvance] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [recent, setRecent] = useState<RecentSale[]>([]);
  const [period, setPeriod] = useState<Period>("today");
  const [todaySale, setTodaySale] = useState(0);
  const [todayProfit, setTodayProfit] = useState(0);
  const [expandedSale, setExpandedSale] = useState<number | null>(null);
  const [returnQty, setReturnQty] = useState<Record<string, number>>({});
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [paperSize, setPaperSize] = useState<PaperSize>("80mm");
  const [printing, setPrinting] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [pendingReturn, setPendingReturn] = useState<{ sale: RecentSale; item: ItemRow; qty: number } | null>(null);
  const [returning, setReturning] = useState(false);
  const displayedProducts = products.slice(0, visibleCount);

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

  function getSelectedUnit(p: Product): { label: string; factor: number; price: number; cost: number } {
    return { label: "pcs", factor: 1, price: p.price, cost: p.cost };
  }

  async function load() {
    try {
      const db = await getDb();
      setProducts(await searchProductsFast("", 200));
      setCustomers(await db.select<Customer[]>("SELECT * FROM customers"));
      void loadRecent(period);
      const t = await db.select<{ s: number; p: number }[]>("SELECT COALESCE(SUM(total),0) as s, COALESCE(SUM(profit),0) as p FROM sales WHERE date(created_at) = date('now','localtime')");
      setTodaySale(t[0]?.s ?? 0);
      setTodayProfit(t[0]?.p ?? 0);
    } catch (e) { console.error(e); }
  }
  async function loadRecent(p: Period) {
    try {
      const db = await getDb();
      let where = "";
      if (p === "today") where = "WHERE date(created_at) = date('now','localtime')";
      if (p === "weekly") where = "WHERE date(created_at) >= date('now','localtime','-7 days')";
      if (p === "monthly") where = "WHERE date(created_at) >= date('now','localtime','-1 month')";
      const rows = await db.select<SaleRow[]>(`SELECT * FROM sales ${where} ORDER BY id DESC LIMIT 20`);
      const custs = await db.select<Customer[]>("SELECT * FROM customers");
      const allItems: ItemRow[] = rows.length
        ? await db.select<ItemRow[]>(`SELECT * FROM sale_items WHERE sale_id IN (${rows.map((_, i) => `$${i + 1}`).join(",")})`, rows.map((s) => s.id))
        : [];
      const bySale = new Map<number, ItemRow[]>();
      for (const it of allItems) {
        const arr = bySale.get(it.sale_id) ?? [];
        arr.push(it);
        bySale.set(it.sale_id, arr);
      }
      setRecent(rows.map((s) => ({
        ...s,
        items: bySale.get(s.id) ?? [],
        customerName: s.customer_id ? custs.find((c) => c.id === s.customer_id)?.name ?? "Unknown" : "Walk-in",
      })));
    } catch (e) { console.error(e); }
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  []);
  useEffect(() => { void loadRecent(period); }, [period]);

  async function searchProducts(q: string) {
    q = cleanScan(q);
    setSearch(q);
    setVisibleCount(PAGE_SIZE);
    const all = await searchProductsFast(q, 200);
    if (normalizeBarcode(q)) {
      setProducts([...all].sort((a, b) => (barcodesMatch(a.barcode || "", q) ? 0 : 1) - (barcodesMatch(b.barcode || "", q) ? 0 : 1)));
      return;
    }
    setProducts(all);
  }

    function findByBarcode(q: string, list: Product[]): Product | null {
      const exact = list.find((p) => barcodesMatch(p.barcode || "", q));
      if (exact) return exact;
      const byImei = list.find((p) => (p.imei || "").trim() === q || (p.imei2 || "").trim() === q);
      if (byImei) return byImei;
      return list.find((p) => normalizeBarcode(p.barcode || "").includes(normalizeBarcode(q)) && normalizeBarcode(q).length >= 4) || null;
    }

  async function handleSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const q = cleanScan(search.trim());
    if (!q) return;
    const isBarcode = /^\d+$/.test(q) || /^[A-Z0-9]+(-[A-Z0-9]+)+$/i.test(q);
    const results = await searchProductsFast(q, 20);
    const db = await getDb();
    const byBarcode = await db.select<Product[]>("SELECT * FROM products WHERE REPLACE(UPPER(TRIM(barcode)), '-', '') = $1 LIMIT 5", [normalizeBarcode(q)]);
    const byImei = /^\d{14,15}$/.test(q)
      ? await db.select<Product[]>("SELECT * FROM products WHERE imei = $1 OR imei2 = $1 LIMIT 5", [q])
      : [];
    const combined = [...byBarcode, ...byImei, ...results.filter((r) => ![...byBarcode, ...byImei].some((b) => b.id === r.id))];
    const exact = findByBarcode(q, combined);
    if (isBarcode && exact) {
      if (exact.stock <= 0) return alert(`⛔ ${exact.name} Out of Stock hai`);
      add(exact, numQty(exact.id) || 1);
      setLastScanned(exact);
      setSearch("");
      setProducts([exact]);
      setTimeout(() => document.getElementById("pos-search")?.focus(), 0);
      return;
    }
    if (!isBarcode) { setLastScanned(null); setProducts(results); return; }
    if (isBarcode && (results.length === 0 || !exact)) {
      alert(`⛔ Barcode "${q}" nahi mila`);
      setSearch(""); setLastScanned(null);
      setProducts(await searchProductsFast("", 200));
      return;
    }
    setProducts(results);
  }

  const getQtyText = (id: number) => qtyMap[id] ?? "1";
  const getPriceText = (p: Product) => priceMap[p.id] ?? String(p.price);
  const numQty = (id: number) => Number(qtyMap[id] ?? 1) || 0;
  const numPrice = (p: Product) => Number(priceMap[p.id] ?? p.price) || 0;

  const getQuickWeights = () => [1, 2, 5, 10];

  const bumpQty = (p: Product, d: number) => {
    const cur = Number(qtyMap[p.id] ?? 1) || 1;
    const next = Math.max(1, cur + d);
    setQtyMap((m) => ({ ...m, [p.id]: String(next) }));
  };

  const add = (p: Product, qty = 1) => {
    if (p.stock <= 0) return alert(`⛔ ${p.name} Out of Stock hai — Pehle Stock Add karo`);
    const q = qty || 1;
    const sel = getSelectedUnit(p);
    const price = numPrice(p) || sel.price;
    const inCart = cart.filter((c) => c.p.id === p.id).reduce((s, c) => s + Number(c.qty || 0), 0);
    if (inCart + q > p.stock) return alert(`⛔ ${p.name} ka sirf ${p.stock - inCart} pcs bacha hai`);
    const f = cart.find((c) => c.p.id === p.id);
    if (f) setCart(cart.map((c) => (c.p.id === p.id ? { ...c, qty: Number(c.qty || 0) + q, price } : c)));
    else setCart([...cart, { p, qty: q, price, unit_label: "pcs", unit_factor: 1, unit_cost: sel.cost, imei: p.imei || "", imei2: p.imei2 || "" }]);
  };

  const removeOne = (c: CartItem) => {
    setCart(cart.map((x) => (x.p.id === c.p.id ? { ...x, qty: Number(x.qty || 0) - 1 } : x)).filter((x) => Number(x.qty || 0) > 0));
  };
  const removeAll = (id: number) => setCart(cart.filter((c) => c.p.id !== id));
  const setCartPrice = (id: number, v: string) => setCart(cart.map((c) => (c.p.id === id ? { ...c, price: v === "" ? "" : Number(v) } : c)));
  const setCartQty = (id: number, v: string) => setCart(cart.map((c) => (c.p.id === id ? { ...c, qty: v === "" ? "" : Math.max(1, Number(v) || 1) } : c)));

  const total = Math.round(cart.reduce((s, c) => s + Number(c.price || 0) * Number(c.qty || 0), 0) * 100) / 100;
  const profit = Math.round(cart.reduce((s, c) => s + (Number(c.price || 0) - c.unit_cost) * Number(c.qty || 0), 0) * 100) / 100;
  const change = Number(paid || 0) === 0 ? 0 : Number(paid || 0) - total;
  // ✅ NAYA — Udhar Advance hisaab
  const advanceVal = saleType === "udhar" ? Math.max(0, Number(advance || 0) || 0) : 0;
  const baqiUdhar = saleType === "udhar" ? Math.max(0, total - advanceVal) : 0;

  function pickCustomer(name: string) {
    setUdharName(name);
    const found = customers.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    if (found) {
      setUdharPhone(found.phone || "");
      if (found.cnic) setUdharCnic(found.cnic);
    }
  }

  async function checkout() {
    if (checkingOut) return;
    if (cart.length === 0) return alert("Cart empty");
    if (cart.some((c) => Number(c.qty || 0) <= 0 || Number(c.price || 0) <= 0)) return alert("Cart me Qty / Price khaali hai — pehle likho");
    const finalUdharName = udharName.trim() || udharPhone.trim();
    if (saleType === "udhar" && !finalUdharName) return alert("Udhar ke liye Customer Name likho - UPAR wale box me");
    if (saleType === "cash" && Number(paid || 0) > 0 && Number(paid) < total) return alert("Cash kam hai! Cash Total se zyada ya barabar hona chahiye");
    // ✅ NAYA — Advance validation
    if (saleType === "udhar" && advanceVal < 0) return alert("Advance minus me nahi ho sakta");
    if (saleType === "udhar" && advanceVal >= total) return alert(`Advance Total se kam hona chahiye — Total Rs ${total} hai, Advance Rs ${advanceVal} hai. Agar poora paisa mil gaya hai to Cash pe sale karo.`);
    setCheckingOut(true);
    try {
      // ✅ NAYA — Udhar pe cash = Advance, Cash pe cash = paid
      const cashVal = saleType === "cash" ? (Number(paid || 0) === 0 ? total : Number(paid)) : advanceVal;
      const changeVal = saleType === "cash" ? Math.max(0, cashVal - total) : 0;
      let custId: number | null = null;
      let custName = "Walk-in Customer";
      if (udharName.trim() || udharPhone.trim()) {
        const nameToSave = udharName.trim() || `Customer ${udharPhone.trim()}`;
        custId = await getOrCreateCustomer(nameToSave, udharPhone.trim(), { cnic: udharCnic });
        custName = nameToSave;
        setCustomers(await (await getDb()).select<Customer[]>("SELECT * FROM customers"));
      }
      const accWords = ["accessories", "accessory", "charger", "cover", "handsfree", "glass", "cable", "headphone"];
      const hasAcc = cart.some((c) => accWords.some((w) => (c.p.category || "").toLowerCase().includes(w) || c.p.name.toLowerCase().includes(w)));
      const hasPhone = cart.some((c) => (c.p.category || "").trim().toLowerCase() !== "accessories");
      const autoReason = !hasPhone && hasAcc ? "accessories" : "phone";
      const autoNote = saleType === "udhar"
        ? `Sale - ${custName}${hasPhone && hasAcc ? " - Phone + Accessories" : hasAcc ? " - Accessories" : " - Phone"}${advanceVal > 0 ? ` - Advance ${advanceVal}` : ""}`
        : "";
      const saleId = await saveSaleAtomic({
        items: cart.map((c) => ({
          product_id: c.p.id,
          product_name: c.p.name,
          qty: Number(c.qty || 0),
          price: Number(c.price || 0),
          cost: c.unit_cost,
          unit_label: "pcs",
          unit_factor: 1,
          imei: c.imei || c.p.imei || "",
          imei2: c.imei2 || c.p.imei2 || "",
        })),
        total,
        cash: cashVal,
        change_amt: changeVal,
        customer_id: custId,
        type: saleType,
        profit,
        khataAmount: saleType === "udhar" ? baqiUdhar : 0,
        khataNote: autoNote,
        khataReason: saleType === "udhar" ? autoReason : "",
        imei: cart[0]?.imei || "",
        imei2: cart[0]?.imei2 || "",
      });
      setReceipt({ id: saleId, items: [...cart], total, cash: cashVal, change: changeVal, type: saleType, customerName: custName, customerPhone: udharPhone.trim(), date: new Date().toLocaleString(), advance: advanceVal, baqi: baqiUdhar });
      setCart([]); setPaid(""); setAdvance(""); setUdharName(""); setUdharPhone(""); setUdharCnic(""); setQtyMap({}); setPriceMap({}); setLastScanned(null);
      void load();
    } catch (e) {
      alert("Sale fail ho gayi: " + String(e));
    } finally {
      setCheckingOut(false);
    }
  }

  function handlePartialReturn(sale: RecentSale, item: ItemRow, qty: number) {
    if (qty <= 0) return alert("Return Qty 0 se zyada likho");
    if (qty > item.qty) return alert(`Sirf ${item.qty} hi return ho sakta hai`);
    setPendingReturn({ sale, item, qty });
  }

  async function doReturn() {
    if (!pendingReturn || returning) return;
    const { sale, item, qty } = pendingReturn;
    setReturning(true);
    try {
      await processReturn({
        saleId: sale.id, itemId: item.id,
        productId: item.product_id, productName: item.product_name,
        qty, itemQty: item.qty, price: item.price, cost: item.cost ?? item.price,
        saleType: sale.type, customerId: sale.customer_id,
        saleTotal: sale.total, saleProfit: sale.profit,
        unitFactor: 1,
      });
      alert(`✅ ${item.product_name} x${qty} Return ho gaya — Rs ${(item.price * qty).toFixed(2)} customer ko WAPIS do`);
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

  function buildReceiptHtml(receiptData: { id: number; items: { name: string; qty: number; price: number; imei?: string; imei2?: string }[]; total: number; cash: number; change: number; type: string; customerName: string; date: string; isReprint?: boolean; advance?: number; baqi?: number }) {
  const is58 = paperSize === "58mm";
  const pageW = is58 ? "58mm" : "80mm";
  const bodyW = is58 ? "48mm" : "72mm";
  const fontSize = is58 ? "11px" : "13px";
  const pad = is58 ? "2px 2px" : "3px 4px";
  const amtLabel = is58 ? "Amt" : "Amount";
  const fmt = (n: number) => is58 ? String(Math.round(Number(n || 0))) : Number(n || 0).toFixed(2);
  const imeiHtml = (imei?: string, imei2?: string) => {
    const a = (imei || "").trim();
    const b = (imei2 || "").trim();
    if (a && b) return `<br/><span style="font-size:9px;">IMEI 1: ${a}<br/>IMEI 2: ${b}</span>`;
    if (a) return `<br/><span style="font-size:9px;">IMEI 1: ${a}</span>`;
    if (b) return `<br/><span style="font-size:9px;">IMEI 2: ${b}</span>`;
    return "";
  };
  const itemsHtml = receiptData.items.map((c) => `<tr><td style="border:2px solid #000; padding:${pad}; text-align:left; font-weight:900; word-break:break-word;">${c.name.toUpperCase()}${imeiHtml(c.imei, c.imei2)}</td><td style="border:2px solid #000; padding:${pad}; text-align:center; font-weight:900;">${Number(c.qty || 0)}</td><td style="border:2px solid #000; padding:${pad}; text-align:right; font-weight:900;">${fmt(Number(c.price || 0))}</td><td style="border:2px solid #000; padding:${pad}; text-align:right; font-weight:900;">${fmt(Number(c.price || 0) * Number(c.qty || 0))}</td></tr>`).join("");
  const totalQty = receiptData.items.reduce((s, c) => s + Number(c.qty || 0), 0);
  const d = new Date(receiptData.date);
  const adv = receiptData.type === "udhar" ? (receiptData.advance ?? receiptData.cash ?? 0) : 0;
  const baqi = receiptData.type === "udhar" ? (receiptData.baqi ?? Math.max(0, receiptData.total - adv)) : 0;
  return `<html><head><meta charset="utf-8"><title>Bill #${receiptData.id}</title><style>@page { size: ${pageW} auto; margin: 0; } * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; } body { font-family: Arial; font-weight:900; width: ${bodyW}; margin: 0 auto; font-size: ${fontSize}; color:#000; background:#fff; } h1 { font-size: ${is58 ? "16px" : "20px"}; text-align:center; } .addr { text-align:center; font-size: ${is58 ? "9px" : "11px"}; line-height:1.3; margin-top:2px; } table { width:100%; border-collapse:collapse; border:2px solid #000; margin-top:6px; table-layout:fixed; } th, td { border:2px solid #000; padding:${pad}; font-weight:900; overflow:hidden; } th { font-size: ${is58 ? "10px" : "13px"}; } th:nth-child(1), td:nth-child(1) { width:36%; } th:nth-child(2), td:nth-child(2) { width:12%; } th:nth-child(3), td:nth-child(3) { width:24%; } th:nth-child(4), td:nth-child(4) { width:28%; } .thanks { text-align:center; margin-top:10px; }</style></head><body><h1>${SHOP.name.toUpperCase()}</h1><div class="addr">${SHOP.address}<br/>${SHOP.owner}: ${SHOP.phone}</div><p style="margin-top:5px;">Bill #${receiptData.id} • ${d.toLocaleDateString("en-GB")} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><p>Customer: ${receiptData.customerName && receiptData.customerName !== "Walk-in Customer" ? receiptData.customerName.toUpperCase() : "CASH"}</p><table><tr><th style="text-align:left">Item</th><th>Qty</th><th style="text-align:right">Price</th><th style="text-align:right">${amtLabel}</th></tr>${itemsHtml}</table><table><tr><td>Sub Total</td><td style="text-align:right">${fmt(receiptData.total)}</td></tr><tr><td><b>Grand Total</b></td><td style="text-align:right"><b>${fmt(receiptData.total)}</b></td></tr>${receiptData.type === "udhar" ? `<tr><td>Advance</td><td style="text-align:right">${fmt(adv)}</td></tr><tr><td><b>Baqi Udhar</b></td><td style="text-align:right"><b>${fmt(baqi)}</b></td></tr>` : `<tr><td>Payment</td><td style="text-align:right">${fmt(receiptData.cash)}</td></tr><tr><td>Change</td><td style="text-align:right">${fmt(receiptData.change)}</td></tr>`}</table><p style="margin-top:5px;">Items: ${totalQty} pcs</p><div class="thanks">THANK YOU<br/>FOR YOUR KIND VISIT.</div></body></html>`;
}

  function printReceipt() {
    if (!receipt) return;
    const html = buildReceiptHtml({ id: receipt.id, items: receipt.items.map((c) => ({ name: c.p.name, qty: Number(c.qty || 0), price: Number(c.price || 0), imei: c.imei, imei2: c.imei2 })), total: receipt.total, cash: receipt.cash, change: receipt.change, type: receipt.type, customerName: receipt.customerName, date: receipt.date, advance: receipt.advance, baqi: receipt.baqi });
    void openPrintWindow(html, `Bill #${receipt.id}`);
  }

  function printOldBill(sale: RecentSale) {
    const html = buildReceiptHtml({ id: sale.id, items: sale.items.map((c) => ({ name: c.product_name, qty: Number(c.qty || 0), price: Number(c.price || 0), imei: c.imei, imei2: c.imei2 })), total: sale.total, cash: sale.cash, change: sale.change_amt, type: sale.type, customerName: sale.customerName, date: sale.created_at, isReprint: true, advance: sale.type === "udhar" ? sale.cash : 0, baqi: sale.type === "udhar" ? Math.max(0, sale.total - sale.cash) : 0 });
    void openPrintWindow(html, `Bill #${sale.id} - Reprint`);
  }

  async function shareBillWhatsApp(id: number, totalAmount: number, customerName: string, phone: string | undefined, type: string) {
  const num = waNumber(phone);
  if (!num) return alert("Is customer ka Phone number nahi hai");
  const msg =
`Assalam-o-Alaikum ${customerName} — ${SHOP.name}
🧾 Aapka Bill #${id}

Total: Rs ${totalAmount.toLocaleString()}
Payment: ${type === "udhar" ? "Udhar — Baqi Khata me likh diya" : "Cash — Paid ✅"}

Shukriya — ${SHOP.owner} (${SHOP.phone})`;
  try { await openUrl(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`); }
  catch (e) { alert("WhatsApp nahi khula: " + String(e)); }
}

  const periodPill = (active: boolean) => `px-3 py-1 rounded-full text-xs font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`;

  function QuickWeights({ p, small }: { p: Product; small?: boolean }) {
    return (
      <div className={`flex gap-1 mt-1 flex-wrap ${small ? "justify-center" : ""}`}>
        {getQuickWeights().map((w) => (
          <button key={w} type="button" onClick={() => setQtyMap((m) => ({ ...m, [p.id]: String(w) }))} className={`${small ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]"} rounded font-bold ${numQty(p.id) === w ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700"}`}>
            {w} pcs
          </button>
        ))}
      </div>
    );
  }

  return (
    <>
      {cleanMode && <style>{`aside{display:none !important;}`}</style>}
      <div className="p-4 flex gap-4 no-print">
        <div className="flex-2">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-xl font-black tracking-tight flex items-center gap-2">📱 {SHOP.name} - POS</h2>
            <div className="flex gap-2 items-center">
              <label className="bg-white border px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1">🖨️ Printer:
                <select value={paperSize} onChange={(e) => changePaperSize(e.target.value as PaperSize)} className="outline-none bg-transparent font-black cursor-pointer">
                  <option value="80mm">80mm</option>
                  <option value="58mm">58mm</option>
                </select>
              </label>
              <span className="bg-slate-900 text-white px-3 py-1.5 rounded-full text-xs font-bold">Sale Rs {todaySale.toLocaleString()} &nbsp; Profit Rs {todayProfit.toLocaleString()}</span>
            </div>
          </div>
          <div className="flex gap-2 mb-2">
            <div className="relative flex-1">
              <input
                id="pos-search"
                className="w-full bg-white border px-4 py-3 pr-10 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                placeholder="🔍 Scan barcode / IMEI / naam - IMPORTED Mobile Center"
                value={search}
                onChange={(e) => {
                  setLastScanned(null);
                  void searchProducts(e.target.value);
                }}
                onKeyDown={handleSearchKey}
                autoFocus
              />
              {search && (
                <button type="button" onClick={() => { setLastScanned(null); void searchProducts(""); setTimeout(() => document.getElementById("pos-search")?.focus(), 0); }} className="absolute right-2 top-1/2 -translate-y-1/2 bg-slate-100 w-6 h-6 rounded-full text-xs font-black hover:bg-slate-200">✕</button>
              )}
            </div>
            <button type="button" onClick={() => router.push(cleanMode ? "/dashboard/sales" : "/dashboard/sales?clean=1")} className="bg-slate-900 text-white px-4 py-3 rounded-xl font-black text-sm whitespace-nowrap shrink-0">{cleanMode ? "⬅️ Full POS" : "🧹 Clean POS"}</button>
          </div>
          <p className="text-xs text-slate-500 mb-3">📍 {SHOP.name}, {SHOP.address} — {paperSize} Bill — 100% Offline • Phone + Accessories dono Cash / Udhar pe bik sakte hain — Qist (kiston) ke liye Qist Page hai</p>

          {cleanMode && (
            <div className="bg-white rounded-2xl border overflow-hidden mt-1">
              {!search.trim() && !lastScanned ? (
                <div className="p-8 text-center"><p className="text-4xl">📷</p><p className="font-black mt-2 text-lg">Scan ya Search karo</p><p className="text-sm text-slate-500">Upar naam / IMEI / barcode likho — neeche table me mobile aa jayega, phir Add dabao</p></div>
              ) : !lastScanned && displayedProducts.length === 0 ? (
                <p className="p-8 text-center text-slate-400 text-sm">Koi mobile nahi mila — naam / IMEI / barcode dobara likho</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="bg-slate-900 text-white text-left"><th className="px-3 py-3">Mobile</th><th className="px-3 py-3 text-center w-20">Stock</th><th className="px-3 py-3 text-center w-24">Price</th><th className="px-3 py-3 text-center w-20">Qty</th><th className="px-3 py-3 text-center w-24"></th></tr></thead>
                  <tbody className="divide-y">
                    {(lastScanned ? [lastScanned] : displayedProducts).slice(0, 20).map((p) => {
                      const outOfStock = p.stock < 1;
                      return (
                        <tr key={p.id} className={outOfStock ? "opacity-50" : ""}>
                          <td className="px-3 py-3"><p className="font-black">{p.name}</p><p className="text-[11px] text-slate-500">{p.category || "iPhone"} • {p.condition || "Used"}{imeiLabel(p.imei, p.imei2) ? ` • ${imeiLabel(p.imei, p.imei2)}` : ""}{p.barcode ? ` • 🏷️ ${p.barcode}` : ""}</p></td>
                          <td className="px-3 py-3 text-center font-bold">{outOfStock ? <span className="text-blue-600 text-xs">OUT</span> : `${p.stock} pcs`}</td>
                          <td className="px-3 py-3 text-center"><input type="number" value={getPriceText(p)} onChange={(e) => setPriceMap((m) => ({ ...m, [p.id]: e.target.value }))} onFocus={(e) => e.target.select()} className="bg-amber-100 w-20 text-center px-2 py-1.5 rounded-lg font-black outline-none" /></td>
                          <td className="px-3 py-3 text-center">
                            <div className="flex items-center justify-center gap-1"><button onClick={() => bumpQty(p, -1)} className="bg-slate-100 w-7 h-7 rounded font-black">-</button><input type="number" min={1} step="1" value={getQtyText(p.id)} onChange={(e) => setQtyMap((m) => ({ ...m, [p.id]: e.target.value }))} onFocus={(e) => e.target.select()} className="w-16 text-center border rounded py-1 font-bold outline-none" /><button onClick={() => bumpQty(p, 1)} className="bg-slate-100 w-7 h-7 rounded font-black">+</button></div>
                            <QuickWeights p={p} small />
                          </td>
                          <td className="px-3 py-3 text-center"><button onClick={() => add(p, numQty(p.id) || 1)} disabled={outOfStock} className={`px-4 py-2 rounded-lg font-black text-sm ${outOfStock ? "bg-slate-200 text-slate-400" : "bg-slate-900 text-white"}`}>{outOfStock ? "Out" : "➕ Add"}</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {!cleanMode && (
            <>
              <p className="text-xs text-slate-500 mb-2">Showing {displayedProducts.length} of {products.length}</p>
              <div className="grid grid-cols-2 gap-3">
                {displayedProducts.map((p) => {
                  const outOfStock = p.stock < 1;
                  const cartQty = cart.filter((c) => c.p.id === p.id).reduce((s, c) => s + Number(c.qty || 0), 0);
                  const left = p.stock - cartQty;
                  const disabled = outOfStock || numQty(p.id) > Math.max(0, left) || numPrice(p) <= 0;
                  const curPrice = numPrice(p);
                  return (
                    <div key={p.id} className={`bg-white p-4 rounded-2xl border ${outOfStock ? "opacity-60" : ""}`}>
                      <div className="flex justify-between"><b className="text-sm">{p.name}</b><span className="text-[11px] text-slate-400">{p.category || "iPhone"}</span></div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{p.company || p.category || "iPhone"} • {p.condition || "Used"}{p.warranty_days ? ` • ${p.warranty_days} din warranty` : ""} • Stock {p.stock} pcs {p.stock <= 5 && p.stock > 0 ? "(Low)" : ""} • Buy {p.cost}/pcs</p>
                      {imeiLabel(p.imei, p.imei2) && <p className="text-[11px] text-slate-500 mt-0.5">📱 <span className="font-mono font-bold text-slate-700">{imeiLabel(p.imei, p.imei2)}</span></p>}
                      {p.barcode && <p className="text-[11px] text-slate-500 mt-0.5">🏷️ Barcode: <span className="font-mono font-bold text-slate-700">{p.barcode}</span></p>}
                      {outOfStock ? (<p className="text-[11px] font-black text-blue-600 bg-blue-50 px-2 py-1 rounded mt-1 inline-block">⛔ OUT OF STOCK</p>) : left <= 5 ? (<p className="text-[11px] font-bold text-amber-600 mt-1">⚠️ Sirf {left} pcs bacha hai</p>) : null}
                      <div className="flex justify-between items-center mt-2 gap-2">
                        <span className="text-xs text-slate-500">Unit: <span className="text-[11px] bg-slate-100 px-2 py-1 rounded font-bold">pcs</span></span>
                        <span className="text-xs text-slate-500">Sell Rs. <input type="number" value={getPriceText(p)} onChange={(e) => setPriceMap((m) => ({ ...m, [p.id]: e.target.value }))} onFocus={(e) => e.target.select()} className="bg-amber-100 px-2 py-1 rounded font-black text-slate-900 w-20 text-center outline-none" /></span>
                        <span className={`text-xs font-bold ${curPrice - p.cost < 0 ? "text-blue-600" : "text-emerald-600"}`}>Profit {curPrice - p.cost}</span>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <div className="flex items-center border rounded-lg overflow-hidden">
                          <button onClick={() => bumpQty(p, -1)} disabled={outOfStock} className="px-2 py-1.5 bg-slate-100 font-black disabled:opacity-40">-</button>
                          <input type="number" min={1} step="1" value={getQtyText(p.id)} onChange={(e) => setQtyMap((m) => ({ ...m, [p.id]: e.target.value }))} onFocus={(e) => e.target.select()} className="w-14 text-center text-sm font-bold outline-none bg-white py-1.5" />
                          <button onClick={() => bumpQty(p, 1)} disabled={outOfStock} className="px-2 py-1.5 bg-slate-100 font-black disabled:opacity-40">+</button>
                        </div>
                        <button onClick={() => add(p, numQty(p.id) || 1)} disabled={disabled} className={`flex-1 py-2 rounded-lg text-sm font-bold ${disabled ? "bg-slate-300 text-slate-500" : "bg-slate-900 text-white"}`}>{outOfStock ? "Out of Stock" : `Add Rs.${curPrice * (numQty(p.id) || 0)}`}</button>
                      </div>
                      <QuickWeights p={p} />
                    </div>
                  );
                })}
              </div>
              {products.length === 0 && <p className="text-center text-slate-400 mt-10">No mobile found — try different naam / IMEI / barcode</p>}
              {visibleCount < products.length && (<button onClick={() => setVisibleCount((v) => v + PAGE_SIZE)} className="w-full bg-white border-2 border-dashed border-slate-300 py-3.5 rounded-2xl font-black text-sm mt-4">↓ Load More — {products.length - visibleCount} aur mobiles hain</button>)}
            </>
          )}
        </div>

        <div className="w-95 shrink-0 space-y-3">
          <div className="bg-white p-4 rounded-2xl border">
            <div className="flex justify-between items-center mb-2">
              <h3 className="font-black">🛒 Cart ({cart.length}) - Rs.{total.toLocaleString()}</h3>
              <span className="bg-slate-900 text-white px-2 py-1 rounded text-[11px] font-bold">Print {paperSize}</span>
            </div>
            <p className="text-[11px] text-slate-400 mb-2">Scan barcode / IMEI to add - {SHOP.name}</p>
            <div className="space-y-2 mb-2">
              <input
                className={`w-full border px-3 py-2.5 rounded-xl text-sm outline-none ${saleType === "udhar" ? "bg-amber-50 border-amber-200" : "bg-slate-50"}`}
                placeholder={saleType === "udhar" ? "👤 ① Naam likho * (Udhar ke liye zaroori)" : "👤 Customer Naam (optional — khaali chhoro to Walk-in)"}
                value={udharName}
                onChange={(e) => pickCustomer(e.target.value)}
                list="pos-customers"
              />
              <datalist id="pos-customers">{customers.map((c) => <option key={c.id} value={c.name}>{`${c.phone || ""} - Baqi ${c.total_udhar}`}</option>)}</datalist>
              <input className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder={saleType === "udhar" ? "📞 ② Phone * (Udhar ke liye)" : "📞 Phone (optional)"} value={udharPhone} onChange={(e) => setUdharPhone(e.target.value)} />
              {saleType === "udhar" && (
                <>
                  <input className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-sm outline-none" placeholder="🪪 ③ CNIC (optional)" value={udharCnic} onChange={(e) => setUdharCnic(e.target.value)} />
                  <p className="text-[11px] text-slate-500">Udhar = poora paisa baqi • Kiston me dena hai to Qist Page se sale karo</p>
                </>
              )}
              {saleType === "cash" && udharName.trim() && (
                <p className="text-[11px] text-emerald-600 font-bold">✅ Bill pe naam aayega: {udharName.trim().toUpperCase()} — Khata me Udhar nahi jayega, sirf naam record hoga</p>
              )}
              {saleType === "cash" && !udharName.trim() && (
                <p className="text-[11px] text-slate-400">Khaali chhoro to bill pe CASH / Walk-in aayega</p>
              )}
            </div>
            <div className="flex gap-2 mb-3">
              <button onClick={() => { setSaleType("cash"); setAdvance(""); }} className={`flex-1 py-2 rounded-xl font-bold text-sm ${saleType === "cash" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>Cash</button>
              <button onClick={() => setSaleType("udhar")} className={`flex-1 py-2 rounded-xl font-bold text-sm ${saleType === "udhar" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>Udhar</button>
            </div>
            <div className="max-h-45 overflow-y-auto divide-y">
              {cart.map((c) => (
                <div key={`${c.p.id}`} className="flex justify-between items-center py-2 text-sm gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{c.p.name}</p>
                    {imeiLabel(c.imei, c.imei2) && <p className="text-[10px] text-slate-500 font-mono">{imeiLabel(c.imei, c.imei2)}</p>}
                    <p className="text-[11px] text-slate-500">Qty <input type="number" min={1} step="1" value={c.qty} onChange={(e) => setCartQty(c.p.id, e.target.value)} onFocus={(e) => e.target.select()} className="w-12 text-center border rounded outline-none font-bold" /> @ Rs <input type="number" value={c.price} onChange={(e) => setCartPrice(c.p.id, e.target.value)} onFocus={(e) => e.target.select()} className="w-16 text-center border rounded outline-none font-bold" /></p>
                  </div>
                  <span className="flex gap-1 items-center shrink-0"><b>Rs {(Number(c.price || 0) * Number(c.qty || 0)).toFixed(2)}</b><button onClick={() => removeOne(c)} className="bg-blue-100 text-blue-600 px-2 rounded">-</button><button onClick={() => removeAll(c.p.id)} className="text-slate-400 text-xs">✕</button></span>
                </div>
              ))}
              {cart.length === 0 && <p className="text-slate-400 text-center py-4 text-sm">Cart empty</p>}
            </div>
            {saleType === "cash" && (<><input className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl mt-2 text-sm" placeholder="Cash Received" type="number" value={paid} onChange={(e) => setPaid(e.target.value)} /><p className="mt-1 text-sm font-bold">Change: <span className={change >= 0 ? "text-emerald-600" : "text-blue-500"}>Rs {change}</span> • Profit: Rs {profit}</p></>)}
            {saleType === "udhar" && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mt-2 space-y-2">
                <p className="font-black text-sm">💵 Advance / Abhi Mila</p>
                <input className="w-full bg-white border px-3 py-2.5 rounded-xl text-sm font-black outline-none" placeholder="Advance — e.g. 10000 (khaali = 0)" type="number" value={advance} onChange={(e) => setAdvance(e.target.value)} />
                <div className="flex justify-between text-sm"><span>Total: <b>Rs {total.toLocaleString()}</b></span><span>Advance: <b className="text-emerald-600">Rs {advanceVal.toLocaleString()}</b></span></div>
                <p className="text-sm font-black">Baqi Udhar: <span className="text-blue-600">Rs {baqiUdhar.toLocaleString()}</span></p>
                <p className="text-[11px] text-slate-500">Advance Khata me Wusool ho jayega, Baqi Khata me Udhar — Khata page jaane ki zaroorat nahi</p>
              </div>
            )}
            <button onClick={() => void checkout()} disabled={checkingOut} className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-black mt-2 text-sm disabled:opacity-50">{checkingOut ? "⏳ Saving..." : saleType === "udhar" ? `Sell Udhar Rs ${baqiUdhar} • Advance Rs ${advanceVal} • Profit ${profit} • Print` : `Sell Rs ${total} • Profit ${profit} • Print`}</button>
            <button onClick={() => setCart([])} className="w-full bg-slate-100 py-2 rounded-xl mt-2 text-sm font-bold">Clear Cart</button>
            <a href="/dashboard/qist" className="block text-center w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl mt-2 text-sm font-bold">📅 Qist Pe Bechna Hai? → Qist Page</a>
          </div>
          {!cleanMode && (
            <div className="bg-white p-4 rounded-2xl border">
              <div className="flex gap-1 mb-3">
                <button onClick={() => setPeriod("today")} className={periodPill(period === "today")}>Today</button>
                <button onClick={() => setPeriod("weekly")} className={periodPill(period === "weekly")}>Weekly</button>
                <button onClick={() => setPeriod("monthly")} className={periodPill(period === "monthly")}>Monthly</button>
                <button onClick={() => setPeriod("all")} className={periodPill(period === "all")}>All</button>
              </div>
              <div className="space-y-3 max-h-100 overflow-y-auto">
                {recent.map((s) => (
                  <div key={s.id} className="border rounded-xl overflow-hidden">
                    <div onClick={() => setExpandedSale(expandedSale === s.id ? null : s.id)} className="w-full flex justify-between items-center px-3 py-2 text-left bg-slate-50 cursor-pointer">
                      <div><p className="font-black text-xs">Bill #{s.id} • {new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><p className="text-[11px] text-slate-500">Profit {s.profit} • {s.type === "udhar" ? s.customerName : s.customerName !== "Walk-in" ? s.customerName : "Paid"}</p></div>
                      <div className="text-right flex items-center gap-2">
                        <div><p className="font-black text-xs">Rs {s.total}</p><p className="text-[11px] text-slate-400">{expandedSale === s.id ? "▲ Hide" : "▼ Items"}</p></div>
                        <button onClick={(e) => { e.stopPropagation(); printOldBill(s); }} disabled={printing} className="bg-slate-900 text-white px-2 py-1.5 rounded-lg text-[11px] font-bold shrink-0 disabled:opacity-50">🖨️ Print</button>
                      </div>
                    </div>
                    {expandedSale === s.id && (<div className="divide-y">{s.items.map((it, idx) => { const key = `${s.id}-${it.product_name}`; const rq = returnQty[key] ?? 1; return (<div key={idx} className="px-3 py-2"><div className="flex justify-between items-center"><div><p className="font-bold text-xs">{it.product_name} {imeiLabel(it.imei, it.imei2) ? `(${imeiLabel(it.imei, it.imei2)})` : ""}</p><p className="text-[11px] text-slate-500">Qty {it.qty} x Rs {it.price} = Rs {(it.qty * it.price).toFixed(2)}</p></div><b className="text-xs">Rs {(it.qty * it.price).toFixed(2)}</b></div><div className="flex gap-1.5 mt-2 items-center"><div className="flex items-center border rounded-lg overflow-hidden"><button onClick={() => setReturnQty((m) => ({ ...m, [key]: Math.max(1, rq - 1) }))} className="px-2 py-1 bg-slate-100 font-black text-xs">-</button><span className="px-2 text-xs font-bold">{rq} / {it.qty}</span><button onClick={() => setReturnQty((m) => ({ ...m, [key]: Math.min(it.qty, rq + 1) }))} className="px-2 py-1 bg-slate-100 font-black text-xs">+</button></div><button onClick={() => handlePartialReturn(s, it, rq)} className="flex-1 bg-blue-50 text-blue-600 py-1.5 rounded-lg text-[11px] font-bold">↩ Return x{rq}</button><button onClick={() => handlePartialReturn(s, it, it.qty)} className="bg-slate-100 px-2 py-1.5 rounded-lg text-[11px] font-bold">All {it.qty}</button></div></div>); })}</div>)}
                    {expandedSale !== s.id && (<div className="px-3 py-2 space-y-0.5">{s.items.map((it, idx) => (<p key={idx} className="text-xs text-slate-600">• {it.product_name} {imeiLabel(it.imei, it.imei2) ? `(${imeiLabel(it.imei, it.imei2)})` : ""} <b>x{it.qty}</b> — Rs {(it.qty * it.price).toFixed(2)}</p>))}</div>)}
                  </div>
                ))}
                {recent.length === 0 && <p className="text-slate-400 text-center text-sm py-4">No recent sales</p>}
              </div>
            </div>
          )}
        </div>
      </div>

      {pendingReturn && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 no-print">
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

      {receipt && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 no-print">
          <div className="bg-white rounded-2xl p-2 max-w-sm w-full">
            <div className="bg-white p-2 text-black font-mono text-[11px] leading-tight w-70 mx-auto whitespace-nowrap overflow-hidden">
              <h2 className="text-[20px] font-black text-center leading-none whitespace-nowrap">{SHOP.name.toUpperCase()}</h2>
              <p className="text-[10.5px] text-center mt-1 leading-tight whitespace-nowrap font-bold">{SHOP.address}<br />{SHOP.owner}: {SHOP.phone}</p>
              <table className="w-full border-[1.2px] border-black border-collapse mt-2 text-center table-fixed"><tbody><tr className="font-black"><td className="border-[1.2px] border-black p-1">Date</td><td className="border-[1.2px] border-black p-1">Time</td><td className="border-[1.2px] border-black p-1">Bill #</td><td className="border-[1.2px] border-black p-1">Counter</td></tr><tr><td className="border-[1.2px] border-black p-1">{new Date(receipt.date).toLocaleDateString("en-GB")}</td><td className="border-[1.2px] border-black p-1">{new Date(receipt.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td><td className="border-[1.2px] border-black p-1">{receipt.id}</td><td className="border-[1.2px] border-black p-1">1</td></tr></tbody></table>
              <p className="mt-1 font-bold">Customer: {receipt.customerName && receipt.customerName !== "Walk-in Customer" ? receipt.customerName.toUpperCase() : "CASH"}</p>
              <table className="w-full border-[1.2px] border-black border-collapse mt-1 table-fixed"><thead><tr><th className="border-[1.2px] border-black text-left p-1">Description</th><th className="border-[1.2px] border-black text-center p-1">Qty</th><th className="border-[1.2px] border-black text-right p-1">Price</th><th className="border-[1.2px] border-black text-right p-1">Amount</th></tr></thead><tbody>{receipt.items.map((c, i) => (<tr key={i}><td className="border-[1.2px] border-black p-1 uppercase truncate">{c.p.name} {imeiLabel(c.imei, c.imei2) ? `(${imeiLabel(c.imei, c.imei2)})` : ""}</td><td className="border-[1.2px] border-black p-1 text-center">{Number(c.qty || 0)}</td><td className="border-[1.2px] border-black p-1 text-right">{Number(c.price || 0).toFixed(2)}</td><td className="border-[1.2px] border-black p-1 text-right">{(Number(c.price || 0) * Number(c.qty || 0)).toFixed(2)}</td></tr>))}</tbody></table>
              <table className="w-full border-[1.2px] border-black border-t-0 border-collapse table-fixed"><tbody><tr><td className="border-[1.2px] border-black p-1 font-bold">Sub Total</td><td className="border-[1.2px] border-black p-1 text-right font-bold">{receipt.total.toFixed(2)}</td></tr><tr><td className="border-[1.2px] border-black p-1 font-black">Grand Total</td><td className="border-[1.2px] border-black p-1 text-right font-black">{receipt.total.toFixed(2)}</td></tr>{receipt.type === "udhar" ? (<><tr><td className="border-[1.2px] border-black p-1 font-bold">Advance</td><td className="border-[1.2px] border-black p-1 text-right font-bold">{(receipt.advance ?? 0).toFixed(2)}</td></tr><tr><td className="border-[1.2px] border-black p-1 font-black">Baqi Udhar</td><td className="border-[1.2px] border-black p-1 text-right font-black">{(receipt.baqi ?? 0).toFixed(2)}</td></tr></>) : (<><tr><td className="border-[1.2px] border-black p-1 font-bold">Payment</td><td className="border-[1.2px] border-black p-1 text-right font-bold">{receipt.cash.toFixed(2)}</td></tr><tr><td className="border-[1.2px] border-black p-1 font-bold">Change</td><td className="border-[1.2px] border-black p-1 text-right font-bold">{receipt.change.toFixed(2)}</td></tr></>)}</tbody></table>
              <p className="font-black mt-1">Items : {receipt.items.reduce((s, c) => s + Number(c.qty || 0), 0)} pcs</p>
              <p className="text-center font-black mt-2 text-[13px] leading-tight">THANK YOU<br />FOR YOUR<br />KIND VISIT.</p>
            </div>
            <div className="flex gap-2 p-2">
              <button onClick={printReceipt} disabled={printing} className="flex-1 bg-slate-900 text-white py-3 rounded-xl font-bold disabled:opacity-50">{printing ? "⏳ Printing..." : `🖨️ Print (${paperSize})`}</button><button onClick={() => { setReceipt(null); setTimeout(() => void load(), 100); }} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold">✅ Done</button>
              <button onClick={() => void shareBillWhatsApp(receipt.id, receipt.total, receipt.customerName, receipt.customerPhone, receipt.type)} disabled={!waNumber(receipt.customerPhone)} className="flex-1 bg-emerald-600 text-white py-3 rounded-xl font-bold disabled:opacity-50">💬 WhatsApp Bill</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function SalesPage() {
  return (
    <Suspense fallback={<div className="p-4 font-bold">Loading POS...</div>}>
      <SalesPageInner />
    </Suspense>
  );
}