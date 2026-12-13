"use client";
import { useEffect, useMemo, useState } from "react";
import { getDb, checkpointDb, restoreBackup, getBackupData, getMobileDashboard, getPhoneVsAccessoriesSale, type BackupData, type Product, type Customer, type Sale } from "@/lib/db";
import { invoke } from "@tauri-apps/api/core";
import Link from "next/link";

type Stats = { products: number; stockValue: number; stockSellValue: number; todaySale: number; todayProfit: number; monthSale: number; monthProfit: number; yearSale: number; yearProfit: number; lowStock: number; udhar: number; cashBaqi: number; khataBaqi: number; denaHai: number; asalBachat: number; todayQistDue: number; lateQist: number; todayBills: number; monthBills: number; yearBills: number; phonesCount: number; phonesQty: number; phonesBuy: number; phonesSell: number; accCount: number; accQty: number; accBuy: number; accSell: number; todayCashSale: number; todayUdharSale: number; monthCashSale: number; monthUdharSale: number; yearCashSale: number; yearUdharSale: number };
type ItemRow = { sale_id: number; product_name: string; qty: number; price: number; unit_label?: string; unit_factor?: number; imei?: string; imei2?: string };
type RecentSale = Sale & { items: ItemRow[]; customerName: string };
type TopItem = { name: string; qty: number; baseQty: number; total: number; base_unit: string };
type Period = "today" | "weekly" | "monthly" | "all";
type SalePeriod = "today" | "week" | "month" | "year";

function imeiLabel(imei?: string, imei2?: string): string {
  const a = (imei || "").trim();
  const b = (imei2 || "").trim();
  if (a && b) return `(IMEI 1: ${a} • IMEI 2: ${b})`;
  if (a) return `(IMEI 1: ${a})`;
  if (b) return `(IMEI 2: ${b})`;
  return "";
}

export default function Dashboard() {
  const [s, setS] = useState<Stats>({ products: 0, stockValue: 0, stockSellValue: 0, todaySale: 0, todayProfit: 0, monthSale: 0, monthProfit: 0, yearSale: 0, yearProfit: 0, lowStock: 0, udhar: 0, cashBaqi: 0, khataBaqi: 0, denaHai: 0, asalBachat: 0, todayQistDue: 0, lateQist: 0, todayBills: 0, monthBills: 0, yearBills: 0, phonesCount: 0, phonesQty: 0, phonesBuy: 0, phonesSell: 0, accCount: 0, accQty: 0, accBuy: 0, accSell: 0, todayCashSale: 0, todayUdharSale: 0, monthCashSale: 0, monthUdharSale: 0, yearCashSale: 0, yearUdharSale: 0 });
  const [low, setLow] = useState<Product[]>([]);
  const [recent, setRecent] = useState<RecentSale[]>([]);
  const [top, setTop] = useState<TopItem[]>([]);
  const [topPeriod, setTopPeriod] = useState<Period>("monthly");
  const [expandedSale, setExpandedSale] = useState<number | null>(null);
  const [backupMsg, setBackupMsg] = useState("");
  const [lastBackup, setLastBackup] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ data: BackupData; fileName: string } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [salePeriod, setSalePeriod] = useState<SalePeriod>("today");
  const [phoneSale, setPhoneSale] = useState({ sale: 0, profit: 0, bills: 0, qty: 0 });
  const [accSale, setAccSale] = useState({ sale: 0, profit: 0, bills: 0, qty: 0 });

  const todayLabel = useMemo(
    () => new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    []
  );

  async function load() {
    const db = await getDb();
    const stats = await db.select<{
      products: number; stockValue: number; stockSellValue: number;
      todaySale: number; todayProfit: number; todayBills: number;
      monthSale: number; monthProfit: number; monthBills: number;
      yearSale: number; yearProfit: number; yearBills: number;
      lowStock: number; udhar: number;
      phonesCount: number; phonesQty: number; phonesBuy: number; phonesSell: number;
      accCount: number; accQty: number; accBuy: number; accSell: number;
      todayCashSale: number; todayUdharSale: number;
      monthCashSale: number; monthUdharSale: number;
      yearCashSale: number; yearUdharSale: number;
    }[]>(`
      SELECT
        (SELECT COUNT(*) FROM products) as products,
        (SELECT COALESCE(SUM(cost * MAX(stock, 0)), 0) FROM products) as stockValue,
        (SELECT COALESCE(SUM(price * MAX(stock, 0)), 0) FROM products) as stockSellValue,
        (SELECT COALESCE(SUM(total), 0) FROM sales WHERE date(created_at) = date('now','localtime')) as todaySale,
        (SELECT COALESCE(SUM(profit), 0) FROM sales WHERE date(created_at) = date('now','localtime')) as todayProfit,
        (SELECT COUNT(*) FROM sales WHERE date(created_at) = date('now','localtime')) as todayBills,
        (SELECT COALESCE(SUM(total), 0) FROM sales WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime')) as monthSale,
        (SELECT COALESCE(SUM(profit), 0) FROM sales WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime')) as monthProfit,
        (SELECT COUNT(*) FROM sales WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime')) as monthBills,
        (SELECT COALESCE(SUM(total), 0) FROM sales WHERE strftime('%Y', created_at) = strftime('%Y','now','localtime')) as yearSale,
        (SELECT COALESCE(SUM(profit), 0) FROM sales WHERE strftime('%Y', created_at) = strftime('%Y','now','localtime')) as yearProfit,
        (SELECT COUNT(*) FROM sales WHERE strftime('%Y', created_at) = strftime('%Y','now','localtime')) as yearBills,
        (SELECT COUNT(*) FROM products WHERE stock <= 5) as lowStock,
        (SELECT COALESCE(SUM(total_udhar), 0) FROM customers) as udhar,
        (SELECT COUNT(*) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) != 'accessories') as phonesCount,
        (SELECT COALESCE(SUM(MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) != 'accessories') as phonesQty,
        (SELECT COALESCE(SUM(cost * MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) != 'accessories') as phonesBuy,
        (SELECT COALESCE(SUM(price * MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) != 'accessories') as phonesSell,
        (SELECT COUNT(*) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) = 'accessories') as accCount,
        (SELECT COALESCE(SUM(MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) = 'accessories') as accQty,
        (SELECT COALESCE(SUM(cost * MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) = 'accessories') as accBuy,
        (SELECT COALESCE(SUM(price * MAX(stock, 0)), 0) FROM products WHERE LOWER(TRIM(COALESCE(category,''))) = 'accessories') as accSell,
        (SELECT COALESCE(SUM(CASE WHEN type = 'cash' THEN total ELSE COALESCE(cash,0) END), 0) FROM sales WHERE date(created_at) = date('now','localtime')) as todayCashSale,
        (SELECT COALESCE(SUM(CASE WHEN type IN ('udhar','qist') THEN total - COALESCE(cash,0) ELSE 0 END), 0) FROM sales WHERE date(created_at) = date('now','localtime')) as todayUdharSale,
        (SELECT COALESCE(SUM(CASE WHEN type = 'cash' THEN total ELSE COALESCE(cash,0) END), 0) FROM sales WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime')) as monthCashSale,
        (SELECT COALESCE(SUM(CASE WHEN type IN ('udhar','qist') THEN total - COALESCE(cash,0) ELSE 0 END), 0) FROM sales WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m','now','localtime')) as monthUdharSale,
        (SELECT COALESCE(SUM(CASE WHEN type = 'cash' THEN total ELSE COALESCE(cash,0) END), 0) FROM sales WHERE strftime('%Y', created_at) = strftime('%Y','now','localtime')) as yearCashSale,
        (SELECT COALESCE(SUM(CASE WHEN type IN ('udhar','qist') THEN total - COALESCE(cash,0) ELSE 0 END), 0) FROM sales WHERE strftime('%Y', created_at) = strftime('%Y','now','localtime')) as yearUdharSale
    `);
    const row = stats[0];
    const cashRow = await db.select<{ cashBaqi: number }[]>(`
      SELECT COALESCE(SUM(CASE WHEN type='udhar' THEN amount ELSE 0 END),0)
           - COALESCE(SUM(CASE WHEN type='paid' THEN amount ELSE 0 END),0) as cashBaqi
      FROM khata WHERE reason='cash_udhar'
    `);
    const cashBaqi = Math.max(0, cashRow[0]?.cashBaqi ?? 0);
    const khataBaqi = Math.max(0, row.udhar - cashBaqi);
    const mobile = await getMobileDashboard().catch(() => ({ lenaHai: row.udhar, denaHai: 0, asalBachat: row.udhar, todayQistDue: 0, lateQist: 0, todaySale: row.todaySale }));
    setS({
      products: row.products,
      stockValue: row.stockValue,
      stockSellValue: row.stockSellValue,
      todaySale: row.todaySale,
      todayProfit: row.todayProfit,
      monthSale: row.monthSale,
      monthProfit: row.monthProfit,
      yearSale: row.yearSale,
      yearProfit: row.yearProfit,
      lowStock: row.lowStock,
      udhar: row.udhar,
      cashBaqi,
      khataBaqi,
      denaHai: mobile.denaHai,
      asalBachat: mobile.asalBachat,
      todayQistDue: mobile.todayQistDue,
      lateQist: mobile.lateQist,
      todayBills: row.todayBills,
      monthBills: row.monthBills,
      yearBills: row.yearBills,
      phonesCount: row.phonesCount,
      phonesQty: row.phonesQty,
      phonesBuy: row.phonesBuy,
      phonesSell: row.phonesSell,
      accCount: row.accCount,
      accQty: row.accQty,
      accBuy: row.accBuy,
      accSell: row.accSell,
      todayCashSale: row.todayCashSale,
      todayUdharSale: row.todayUdharSale,
      monthCashSale: row.monthCashSale,
      monthUdharSale: row.monthUdharSale,
      yearCashSale: row.yearCashSale,
      yearUdharSale: row.yearUdharSale,
    });
    setLow(await db.select<Product[]>(
      "SELECT * FROM products WHERE stock <= 5 ORDER BY stock ASC LIMIT 5"
    ));
    const customers = await db.select<Customer[]>("SELECT id, name FROM customers");
    const rows = await db.select<Sale[]>(
      "SELECT * FROM sales WHERE date(created_at) = date('now','localtime') ORDER BY id DESC LIMIT 10"
    );
    const list: RecentSale[] = [];
    for (const sale of rows) {
      const items = await db.select<ItemRow[]>(
        "SELECT * FROM sale_items WHERE sale_id=$1",
        [sale.id]
      );
      list.push({
        ...sale,
        items,
        customerName: sale.customer_id
          ? customers.find((x) => x.id === sale.customer_id)?.name ?? "Unknown"
          : "Walk-in",
      });
    }
    setRecent(list);
  }

  async function loadTop(p: Period) {
    const db = await getDb();
    let where = "";
    if (p === "today") where = "WHERE date(s.created_at) = date('now','localtime')";
    if (p === "weekly") where = "WHERE date(s.created_at) >= date('now','localtime','-7 days')";
    if (p === "monthly") where = "WHERE strftime('%Y-%m', s.created_at) = strftime('%Y-%m','now','localtime')";
    const rows = await db.select<TopItem[]>(`SELECT si.product_name as name, SUM(si.qty) as qty, SUM(si.qty * COALESCE(si.unit_factor, 1)) as baseQty, SUM(si.qty * si.price) as total, COALESCE(MAX(pr.base_unit), 'pcs') as base_unit FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN products pr ON pr.id = si.product_id ${where} GROUP BY si.product_name ORDER BY baseQty DESC LIMIT 5`);
    setTop(rows);
  }

  function markBackupDone(label: string) {
    const now = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    setLastBackup(now);
    try { localStorage.setItem("imc-last-backup", now); } catch { /* ignore */ }
    setBackupMsg(`✅ ${label} — Sambhal ke rakho`);
    setTimeout(() => setBackupMsg(""), 5000);
  }

  async function handleNativeBackup() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      await checkpointDb();
      await new Promise(r => setTimeout(r, 500));
      await checkpointDb();
      await new Promise(r => setTimeout(r, 500));
      const path = await invoke<string>("backup_db");
      markBackupDone(`DB Backup ho gaya: ${path}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err ?? "");
      if (!msg.includes("Cancelled")) {
        alert("DB Backup failed: " + msg);
      }
    } finally {
      setBackupBusy(false);
    }
  }

  async function exportBackupJSON() {
    try {
      await checkpointDb();
      const data = await getBackupData();
      const backup = {
        app: "IMPORTED Mobile Center",
        version: 3,
        exportedAt: new Date().toISOString(),
        ...data,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `imported-mobile-center-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      markBackupDone("JSON Backup Download ho gaya — History samet");
    } catch (err) { alert("Backup failed: " + String(err)); }
  }

  async function handleBackupRestore(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as BackupData;
      setPendingRestore({ data, fileName: file.name });
    } catch (err) { alert("Restore failed: File sahi JSON nahi hai — " + String(err)); }
  }

  async function doConfirmRestore() {
    if (!pendingRestore || restoring) return;
    setRestoring(true);
    try {
      const res = await restoreBackup(pendingRestore.data);
      setPendingRestore(null);
      alert(`✅ Restore ho gaya!\nProducts checked: ${res.pCount}\nSales nayi aayi: ${res.sCount} (baaki pehle se thi)\nKhata nayi aayi: ${res.kCount}, Duplicate skip ki: ${res.skippedKhata}\n\nUdhar Khata se dobara calculate kar diya hai.`);
      window.location.reload();
    } catch (err) { alert("Restore failed: " + String(err)); }
    finally { setRestoring(false); }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { setLastBackup(localStorage.getItem("imc-last-backup") || ""); } catch {}
    void load();
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTop(topPeriod);
  }, [topPeriod]);

  useEffect(() => { 
    void getPhoneVsAccessoriesSale(salePeriod).then((r) => {
      setPhoneSale(r.phone);
      setAccSale(r.accessories);
    }).catch(() => {});
  }, [salePeriod]);

  const card = "bg-white p-5 rounded-2xl border shadow-sm";
  const cards = [
    { label: "Today Sale", value: `Rs ${s.todaySale.toLocaleString()}`, sub: `${s.todayBills} bills today`, icon: "💰", color: "text-emerald-600 bg-emerald-50" },
    { label: "Today Profit", value: `Rs ${s.todayProfit.toLocaleString()}`, sub: "Profit on today's sales", icon: "📈", color: "text-blue-600 bg-blue-50" },
    { label: "Month Sale", value: `Rs ${s.monthSale.toLocaleString()}`, sub: `${s.monthBills} bills • Profit Rs ${s.monthProfit.toLocaleString()}`, icon: "📅", color: "text-indigo-600 bg-indigo-50" },
    { label: "This Year Sale", value: `Rs ${s.yearSale.toLocaleString()}`, sub: `${s.yearBills} bills • Profit Rs ${s.yearProfit.toLocaleString()}`, icon: "🏆", color: "text-violet-600 bg-violet-50" },
    { label: "Lena Hai - Khata / Qist", value: `Rs ${s.khataBaqi.toLocaleString()}`, sub: "Khata + Qist — Cash is me nahi hai", icon: "📒", color: "text-blue-600 bg-blue-50" },
    { label: "Lena Hai - Cash Udhar", value: `Rs ${s.cashBaqi.toLocaleString()}`, sub: "Cash diya hua wapas lena hai", icon: "💸", color: "text-blue-600 bg-blue-50" },
    { label: "Dena Hai - Mera Qarz", value: `Rs ${s.denaHai.toLocaleString()}`, sub: "Supplier / Dost ko dena hai", icon: "💸", color: "text-red-600 bg-red-50" },
    { label: "Asal Bachat", value: `Rs ${s.asalBachat.toLocaleString()}`, sub: "Lena - Dena = Asal", icon: "🧮", color: "text-emerald-600 bg-emerald-50" },
    { label: "Qist Due", value: `${s.todayQistDue} aaj • ${s.lateQist} late`, sub: "Aaj wali + Late qistein", icon: "📅", color: "text-amber-600 bg-amber-50" },
    { label: "Total Products", value: `${s.products}`, sub: `${s.lowStock} low stock items`, icon: "📱", color: "text-slate-700 bg-slate-100" },
    { label: "Stock Value (Buy)", value: `Rs ${s.stockValue.toLocaleString()}`, sub: `Sell Rs ${s.stockSellValue.toLocaleString()} • Profit Rs ${(s.stockSellValue - s.stockValue).toLocaleString()}`, icon: "🏪", color: "text-purple-600 bg-purple-50" },
    { label: "Low Stock Alert", value: `${s.lowStock} items`, sub: "Stock 5 or less", icon: "⚠️", color: "text-amber-600 bg-amber-50" },
  ];
  // ✅ NAYE 6 CARDS — Cash vs Udhar, purane cards ke neeche alag section me
  const splitCards = [
    { label: "Today Cash Sale", value: `Rs ${s.todayCashSale.toLocaleString()}`, sub: "Cash + Advance — aaj ka cash", icon: "💵", color: "text-emerald-600 bg-emerald-50" },
    { label: "Today Udhar Sale", value: `Rs ${s.todayUdharSale.toLocaleString()}`, sub: "Sirf Baqi Udhar — aaj ka udhar", icon: "📒", color: "text-blue-600 bg-blue-50" },
    { label: "Month Cash Sale", value: `Rs ${s.monthCashSale.toLocaleString()}`, sub: "Cash + Advance — is mahinay ka cash", icon: "💵", color: "text-emerald-600 bg-emerald-50" },
    { label: "Month Udhar Sale", value: `Rs ${s.monthUdharSale.toLocaleString()}`, sub: "Sirf Baqi Udhar — is mahinay ka udhar", icon: "📒", color: "text-blue-600 bg-blue-50" },
    { label: "Year Cash Sale", value: `Rs ${s.yearCashSale.toLocaleString()}`, sub: "Cash + Advance — is saal ka cash", icon: "💵", color: "text-emerald-600 bg-emerald-50" },
    { label: "Year Udhar Sale", value: `Rs ${s.yearUdharSale.toLocaleString()}`, sub: "Sirf Baqi Udhar — is saal ka udhar", icon: "📒", color: "text-blue-600 bg-blue-50" },
  ];
  const pill = (active: boolean) => `px-3 py-1 rounded-full text-xs font-bold ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`;
  const salePill = (active: boolean) => `px-3 py-1 rounded-full text-xs font-bold ${active ? "bg-slate-900 text-white" : "bg-white text-slate-600"}`;
  const salePeriodLabel = salePeriod === "today" ? "Aaj" : salePeriod === "week" ? "Is Haftay" : salePeriod === "month" ? "Is Mahinay" : "Is Saal";

  const yearSaleCost = Math.max(0, s.yearSale - s.yearProfit);
  const saleProfitPct = s.yearSale > 0 ? Math.round((s.yearProfit / s.yearSale) * 100) : 0;
  const saleCostPct = 100 - saleProfitPct;
  const stockProfit = Math.max(0, s.stockSellValue - s.stockValue);
  const stockBuyPct = s.stockSellValue > 0 ? Math.round((s.stockValue / s.stockSellValue) * 100) : 0;
  const stockProfitPct = 100 - stockBuyPct;

  return (
    <div className="p-7">
      <div className="flex justify-between items-end">
        <div><h2 className="text-3xl font-black tracking-tight">Dashboard</h2><p className="text-slate-500 mt-1">IMPORTED Mobile Center • Shewa Adda Chowk, Swabi — Today Overview • {todayLabel}</p></div>
        <Link href="/dashboard/sales" className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl font-bold">+ New Sale →</Link>
      </div>
      <div className="grid grid-cols-3 gap-4 mt-6">
        {cards.map((c) => (
          <div key={c.label} className={card}>
            <div className="flex justify-between"><p className="text-slate-500 text-sm font-medium">{c.label}</p><span className={`w-9 h-9 rounded-xl flex items-center justify-center ${c.color}`}>{c.icon}</span></div>
            <p className="text-3xl font-black mt-2 tracking-tight">{c.value}</p>
            <p className="text-slate-400 text-xs mt-1">{c.sub}</p>
          </div>
        ))}
      </div>

      {/* ✅ NAYA — Cash vs Udhar Breakdown — 6 naye cards */}
      <div className="mt-6">
        <h3 className="font-black text-lg">💵📒 Cash vs Udhar — Breakdown</h3>
        <p className="text-slate-500 text-xs mt-0.5">Cash = Cash sale + Advance • Udhar = Sirf Baqi • Cash + Udhar = Total Sale</p>
        <div className="grid grid-cols-3 gap-4 mt-3">
          {splitCards.map((c) => (
            <div key={c.label} className={card}>
              <div className="flex justify-between"><p className="text-slate-500 text-sm font-medium">{c.label}</p><span className={`w-9 h-9 rounded-xl flex items-center justify-center ${c.color}`}>{c.icon}</span></div>
              <p className="text-3xl font-black mt-2 tracking-tight">{c.value}</p>
              <p className="text-slate-400 text-xs mt-1">{c.sub}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
        <Link href="/dashboard/products?cat=Phones" className="bg-blue-600 hover:bg-blue-700 text-white p-5 rounded-2xl flex justify-between items-center transition">
          <div>
            <p className="text-blue-100 text-sm font-medium">📱 Phones Stock</p>
            <p className="text-3xl font-black mt-1">Rs {s.phonesBuy.toLocaleString()}</p>
            <p className="text-blue-100 text-xs mt-1">{s.phonesCount} models • {s.phonesQty} pcs in stock</p>
            <p className="text-xs mt-1 font-bold">Sell Rs {s.phonesSell.toLocaleString()} • Profit Rs {(s.phonesSell - s.phonesBuy).toLocaleString()}</p>
          </div>
          <span className="text-5xl">📱</span>
        </Link>
        <Link href="/dashboard/products?cat=Accessories" className="bg-amber-500 hover:bg-amber-600 text-white p-5 rounded-2xl flex justify-between items-center transition">
          <div>
            <p className="text-amber-100 text-sm font-medium">🎧 Accessories Stock</p>
            <p className="text-3xl font-black mt-1">Rs {s.accBuy.toLocaleString()}</p>
            <p className="text-amber-100 text-xs mt-1">{s.accCount} items • {s.accQty} pcs in stock</p>
            <p className="text-xs mt-1 font-bold">Sell Rs {s.accSell.toLocaleString()} • Profit Rs {(s.accSell - s.accBuy).toLocaleString()}</p>
          </div>
          <span className="text-5xl">🎧</span>
        </Link>
      </div>

      <div className="flex justify-between items-center mt-6 mb-2 flex-wrap gap-2">
        <h2 className="font-black text-lg">📊 Phone vs Accessories Sale</h2>
        <div className="flex gap-1 bg-slate-100 p-1 rounded-full">
          <button onClick={() => setSalePeriod("today")} className={salePill(salePeriod === "today")}>Aaj</button>
          <button onClick={() => setSalePeriod("week")} className={salePill(salePeriod === "week")}>Is Haftay</button>
          <button onClick={() => setSalePeriod("month")} className={salePill(salePeriod === "month")}>Is Mahinay</button>
          <button onClick={() => setSalePeriod("year")} className={salePill(salePeriod === "year")}>Is Saal</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-blue-600 text-white rounded-2xl p-5">
          <p className="text-sm opacity-80">📱 Phone Selling — {salePeriodLabel}</p>
          <p className="text-3xl font-black mt-1">Rs {phoneSale.sale.toLocaleString()}</p>
          <p className="text-xs mt-1 opacity-90">{phoneSale.bills} bills • {phoneSale.qty} pcs beche</p>
          <p className="text-xs font-bold mt-2 bg-white/20 inline-block px-2 py-1 rounded">Profit Rs {phoneSale.profit.toLocaleString()}</p>
        </div>
        <div className="bg-orange-500 text-white rounded-2xl p-5">
          <p className="text-sm opacity-80">🎧 Accessories Selling — {salePeriodLabel}</p>
          <p className="text-3xl font-black mt-1">Rs {accSale.sale.toLocaleString()}</p>
          <p className="text-xs mt-1 opacity-90">{accSale.bills} bills • {accSale.qty} pcs beche</p>
          <p className="text-xs font-bold mt-2 bg-white/20 inline-block px-2 py-1 rounded">Profit Rs {accSale.profit.toLocaleString()}</p>
        </div>
      </div>

      <div className="bg-slate-900 text-white p-5 rounded-2xl mt-4 flex justify-between items-center gap-4 flex-wrap">
        <div>
          <h3 className="font-black text-lg">💾 Data Backup — Safe Rakho</h3>
          <p className="text-slate-400 text-sm mt-1">Har hafte Backup le lo — PC kharab / Windows dobara ho to bhi data wapis aa jayega</p>
          <p className="text-emerald-400 text-xs font-bold mt-1">Backup me: Products + Customers + Sales + Khata + Qist + Mera Qarz + Product History — Sab kuch {lastBackup ? `• Last Backup: ${lastBackup}` : ""}</p>
          {backupMsg && <p className="text-emerald-400 font-bold text-sm mt-1">{backupMsg}</p>}
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap">
          <button onClick={() => void handleNativeBackup()} disabled={backupBusy} className="bg-blue-500 disabled:opacity-50 px-5 py-3 rounded-xl font-bold text-sm">{backupBusy ? "⏳ Backup ho raha..." : "💾 DB Backup (.db)"}</button>
          <button onClick={() => void exportBackupJSON()} className="bg-blue-600 hover:bg-blue-700 px-5 py-3 rounded-xl font-bold text-sm">📄 JSON Backup</button>
          <label className="bg-yellow-400 text-black px-5 py-3 rounded-xl font-bold text-sm cursor-pointer">♻️ Restore Backup
            <input type="file" accept=".json" className="hidden" onChange={handleBackupRestore} />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
        <div className="bg-white rounded-2xl border p-5 flex items-center gap-5">
          <div
            className="w-28 h-28 rounded-full shrink-0 flex items-center justify-center"
            style={{ background: `conic-gradient(#2563eb 0% ${saleProfitPct}%, #0f172a ${saleProfitPct}% 100%)` }}
          >
            <div className="w-16 h-16 bg-white rounded-full flex flex-col items-center justify-center text-center px-1">
              <b className="text-xs leading-tight">Rs {s.yearSale.toLocaleString()}</b>
              <span className="text-[10px] text-slate-400">Year Sale</span>
            </div>
          </div>
          <div className="flex-1">
            <h3 className="font-black">🍩 Sales Breakdown</h3>
            <p className="text-xs text-slate-400">Is saal ki total sale ka %</p>
            <p className="text-xs mt-2 flex items-center gap-2"><span className="w-3 h-3 bg-blue-600 rounded-full inline-block shrink-0"></span> Profit — Rs {s.yearProfit.toLocaleString()} ({saleProfitPct}%)</p>
            <p className="text-xs mt-1 flex items-center gap-2"><span className="w-3 h-3 bg-slate-900 rounded-full inline-block shrink-0"></span> Cost — Rs {yearSaleCost.toLocaleString()} ({saleCostPct}%)</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border p-5 flex items-center gap-5">
          <div
            className="w-28 h-28 rounded-full shrink-0 flex items-center justify-center"
            style={{ background: `conic-gradient(#22c55e 0% ${stockProfitPct}%, #7c3aed ${stockProfitPct}% 100%)` }}
          >
            <div className="w-16 h-16 bg-white rounded-full flex flex-col items-center justify-center text-center px-1">
              <b className="text-xs leading-tight">Rs {s.stockSellValue.toLocaleString()}</b>
              <span className="text-[10px] text-slate-400">Sell Value</span>
            </div>
          </div>
          <div className="flex-1">
            <h3 className="font-black">🍩 Stock Breakdown</h3>
            <p className="text-xs text-slate-400">Poore stock ka % — Kitna laga, kitna bachega</p>
            <p className="text-xs mt-2 flex items-center gap-2"><span className="w-3 h-3 bg-purple-600 rounded-full inline-block shrink-0"></span> Buy Cost — Rs {s.stockValue.toLocaleString()} ({stockBuyPct}%)</p>
            <p className="text-xs mt-1 flex items-center gap-2"><span className="w-3 h-3 bg-green-500 rounded-full inline-block shrink-0"></span> Profit — Rs {stockProfit.toLocaleString()} ({stockProfitPct}%)</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
        <Link href="/dashboard/sales" className="bg-blue-600 hover:bg-blue-700 text-white p-7 rounded-2xl flex items-center gap-4 transition"><span className="text-5xl">🛒</span><span><span className="block text-2xl font-black">Start New Sale</span><span className="text-blue-100 text-sm">Cash & Qist • Print Receipt</span></span></Link>
        <Link href="/dashboard/products" className="bg-slate-900 hover:bg-slate-800 text-white p-7 rounded-2xl flex items-center gap-4 transition"><span className="text-5xl">📱</span><span><span className="block text-2xl font-black">Manage Products</span><span className="text-slate-400 text-sm">Add • Edit • Stock • IMEI • Barcode</span></span></Link>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
        <Link href="/dashboard/qist" className="bg-amber-500 hover:bg-amber-600 text-white p-7 rounded-2xl flex items-center gap-4 transition"><span className="text-5xl">📅</span><span><span className="block text-2xl font-black">Qist / Installment</span><span className="text-amber-100 text-sm">Advance + Har Mahine Qist • {s.todayQistDue} Aaj Due • {s.lateQist} Late</span></span></Link>
        <Link href="/dashboard/my-debts" className="bg-red-600 hover:bg-red-700 text-white p-7 rounded-2xl flex items-center gap-4 transition"><span className="text-5xl">💸</span><span><span className="block text-2xl font-black">Mera Qarz - Dena Hai</span><span className="text-red-100 text-sm">Supplier / Dost ko dena hai • Rs {s.denaHai.toLocaleString()}</span></span></Link>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
        <div className="bg-white rounded-2xl border p-5">
          <div className="flex justify-between items-center"><h3 className="font-black text-lg">Today Recent Sales</h3><span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-[11px] font-bold">{s.todayBills} today</span></div>
          <div className="space-y-3 mt-3 max-h-105 overflow-y-auto">
            {recent.map((sale) => (
              <div key={sale.id} className="border rounded-xl overflow-hidden">
                <button onClick={() => setExpandedSale(expandedSale === sale.id ? null : sale.id)} className="w-full flex justify-between px-3 py-2 bg-slate-50 text-left">
                  <div><p className="font-black text-xs">Bill #{sale.id} • {new Date(sale.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><p className="text-[11px] text-slate-500">Profit {sale.profit ?? 0} • {sale.customerName !== "Walk-in" ? sale.customerName : sale.type === "udhar" ? sale.customerName : "Paid"}</p></div>
                  <div className="text-right"><p className="font-black text-xs">Rs {sale.total}</p><p className="text-[11px] text-slate-400">{expandedSale === sale.id ? "▲ Hide" : "▼ Items"}</p></div>
                </button>
                {expandedSale === sale.id && (
                  <div className="px-3 py-2 space-y-0.5">
                    {sale.items.map((it, idx) => (
                      <p key={idx} className="text-xs text-slate-600">
                        - {it.product_name} {imeiLabel(it.imei, it.imei2)} <b>x{it.qty}</b> — Rs {it.qty * it.price}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {recent.length === 0 && <p className="text-slate-400 py-4 text-sm">Aaj koi sale nahi</p>}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white rounded-2xl border p-5">
            <div className="flex justify-between items-center"><h3 className="font-black text-lg">⚠️ Low Stock — Needs Restock</h3><Link href="/dashboard/products" className="text-xs font-bold bg-slate-100 px-2 py-1 rounded">Manage</Link></div>
            {low.length === 0 ? <p className="text-slate-400 py-4 text-sm">All products have good stock ✅</p> : low.map((p) => (
              <div key={p.id} className="flex justify-between py-2.5 border-b last:border-0"><span className="font-medium">{p.name}</span><span className={`font-bold ${p.stock <= 0 ? "text-blue-600" : "text-amber-600"}`}>{p.stock <= 0 ? "Out of Stock" : `Only ${p.stock} pcs left`} • Rs {p.price}</span></div>
            ))}
            <Link href="/dashboard/products" className="text-blue-600 font-bold text-sm">View all products →</Link>
          </div>
          <div className="bg-white rounded-2xl border p-5">
            <div className="flex justify-between items-center"><h3 className="font-black text-lg">🏆 Top Selling</h3><div className="flex gap-1"><button onClick={() => setTopPeriod("today")} className={pill(topPeriod === "today")}>Today</button><button onClick={() => setTopPeriod("weekly")} className={pill(topPeriod === "weekly")}>Weekly</button><button onClick={() => setTopPeriod("monthly")} className={pill(topPeriod === "monthly")}>Monthly</button><button onClick={() => setTopPeriod("all")} className={pill(topPeriod === "all")}>All</button></div></div>
            <div className="space-y-2 mt-3">
              {top.map((t, i) => (<div key={`${t.name}-${i}`} className="flex justify-between text-sm"><p className="font-bold text-xs">{i + 1}. {t.name} • {t.baseQty.toLocaleString()} {t.base_unit || "pcs"}</p><b className="text-xs">Rs.{t.total.toLocaleString()}</b></div>))}
              {top.length === 0 && <p className="text-slate-400 text-sm">Is period me koi sale nahi</p>}
            </div>
          </div>
        </div>
      </div>

      {pendingRestore && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
            <p className="text-4xl text-center">♻️</p>
            <p className="font-black text-center mt-2 text-lg">Restore karna hai?</p>
            <p className="text-slate-500 text-sm text-center mt-1">File: {pendingRestore.fileName}<br />Backup ka data merge hoga. Jo pehle se hai wo dobara nahi aayega, Udhar overwrite nahi hoga.<br />Pehle apna aaj ka Backup le lo — phir Restore karo.</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setPendingRestore(null)} disabled={restoring} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold disabled:opacity-50">❌ Cancel</button>
              <button onClick={() => void doConfirmRestore()} disabled={restoring} className="flex-1 bg-yellow-400 text-black py-3 rounded-xl font-bold disabled:opacity-50">{restoring ? "⏳ Restoring..." : "✅ Haan, Restore Karo"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}