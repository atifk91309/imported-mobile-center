"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import LicenseScreen from "@/components/LicenseScreen";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: "📦" },
  { href: "/dashboard/sales", label: "POS Sale", icon: "🛒" },
  { href: "/dashboard/products", label: "Products", icon: "📱" },
  { href: "/dashboard/customers", label: "Khata - Lena Hai", icon: "📒" },
  { href: "/dashboard/cash-udhar", label: "Naya Udhar - Cash Diya", icon: "💵" },
  { href: "/dashboard/qist", label: "Qist / Installment", icon: "📅" },
  { href: "/dashboard/my-debts", label: "Mera Qarz - Dena Hai", icon: "💸" },
  { href: "/dashboard/history", label: "Sales History", icon: "📜" },
  { href: "/dashboard/top-selling", label: "Top Selling", icon: "🏆" },
  { href: "/dashboard/barcodes", label: "Barcode Print", icon: "🏷️" },
];

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const searchParams = useSearchParams();

  // 🔒 LICENSE GATE - Poore dashboard ke liye
  const [licenseOk, setLicenseOk] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const check = async () => {
      const saved = localStorage.getItem("license_key");
      if (!saved) { setChecking(false); return; }
      try {
        await invoke("verify_license", { key: saved });
        setLicenseOk(true);
      } catch {
        setLicenseOk(false);
      }
      setChecking(false);
    };
    check();
  }, []);

  // ✅ CLEAN POS: /dashboard/sales?clean=1 ho to sidebar gayab
  const isCleanPOS = path === "/dashboard/sales" && searchParams.get("clean") === "1";

  const isActive = (href: string) => {
    if (href === "/dashboard") return path === "/dashboard" || path === "/dashboard/";
    return path === href || path.startsWith(href + "/");
  };

  // 🔵 BLUE THEME — pehle bg-red-600 tha
  const linkCls = (href: string) =>
    `flex items-center gap-3 px-4 py-2.5 rounded-xl font-bold text-sm transition ${
      isActive(href) ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"
    }`;

  if (checking) {
    return <div className="min-h-screen flex items-center justify-center">Loading IMPORTED Mobile Center...</div>;
  }

  if (!licenseOk) {
    return <LicenseScreen onUnlock={() => setLicenseOk(true)} />;
  }

  return (
    <div className="flex min-h-screen bg-slate-100">
      {!isCleanPOS && (
        <aside className="w-60 shrink-0 bg-slate-900 text-white p-4 flex flex-col sticky top-0 h-screen">
          <div className="px-2 pb-4 border-b border-white/10">
            <p className="font-black text-lg leading-tight">📱 <span className="text-yellow-400">IMPORTED</span> <span className="text-white">Mobile Center</span></p>
            <p className="text-[11px] text-slate-400">Shewa Adda Chowk, Swabi • Offline</p>
            <p className="text-[11px] text-yellow-400 font-bold mt-1">0302-8338389 • Roohul Amin</p>
          </div>
          <nav className="space-y-1 mt-4">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={linkCls(l.href)} aria-current={isActive(l.href) ? "page" : undefined}>
                <span>{l.icon}</span> {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto pt-4 border-t border-white/10">
            <p className="text-[11px] text-slate-400 px-2">IMPORTED Mobile Center<br />Shop No. B10, Haji Abdul Sattar Plaza<br />Mardan Road, Shewa Adda Chowk, Swabi<br /><span className="text-yellow-400 font-bold">0302-8338389</span></p>
          </div>
        </aside>
      )}
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen bg-slate-100"><div className="flex-1 min-w-0">{children}</div></div>}>
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </Suspense>
  );
}