"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, FolderOpen, RotateCcw, CalendarCheck, CalendarDays, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { ACTORS } from "@/lib/domain/schemas";
import { loadHealth, type Health } from "@/lib/health";
import type { Actor } from "@/lib/domain/types";
import { useApp } from "./AppProvider";

const NAV = [
  { href: "/", label: "상담 작업대", short: "작업대", icon: ClipboardList },
  { href: "/cases", label: "사례 목록", short: "사례", icon: FolderOpen },
  { href: "/followups", label: "후속조치·사후관리", short: "후속·사후관리", icon: CalendarCheck },
];

/** STAFFS 워드마크: 'A'를 가로획 없는 Λ로 표현 */
function StaffsLogo() {
  return (
    <span className="select-none text-[22px] font-extrabold leading-none tracking-[-0.02em] text-brand-600" aria-label="STAFFS">
      ST<span className="inline-block scale-x-110">Λ</span>FFS
    </span>
  );
}

export function AppHeader({ children }: { children?: React.ReactNode }) {
  const { ds, prefs, setPrefs, run, today, bump } = useApp();
  const path = usePathname();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { if (ds.mode === "api") void loadHealth().then(setHealth); }, [ds.mode]);
  const what = ds.mode === "mock" ? "목 데이터" : "서버 데이터";

  async function reset() {
    if (!confirm(`${what}를 시드 상태로 초기화합니다. 지금까지 입력한 내용이 모두 사라집니다${ds.mode === "api" ? "(다른 사용자 포함)" : ""}. 계속할까요?`)) return;
    const done = await run(async () => { await ds.resetAll(); return true; }, `${what}를 초기화했습니다.`);
    if (!done) return;
    bump();
    window.location.href = "/";
  }

  const nav = (mobile: boolean) => NAV.map((n) => {
    const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
    const Icon = n.icon;
    return (
      <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} title={n.label}
        className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm whitespace-nowrap transition-colors ${mobile ? "flex-1 justify-center px-2" : ""} ${active ? "bg-brand-50 font-bold text-brand-600" : "font-medium text-gray-600 hover:bg-gray-100"}`}>
        <Icon className="size-4 shrink-0" strokeWidth={active ? 2.4 : 2} aria-hidden />
        {mobile ? n.short : <><span className="hidden xl:inline">{n.label}</span><span className="xl:hidden">{n.short}</span></>}
      </Link>
    );
  });

  return (
    // 휴대폰에서는 화면을 덜 가리도록 헤더를 고정하지 않는다(md 이상에서만 sticky)
    <header className="z-30 border-b border-gray-200 bg-white/95 backdrop-blur md:sticky md:top-0">
      <div className="flex h-14 items-center gap-3 px-3 sm:px-5 lg:gap-5">
        <Link href="/" className="flex shrink-0 items-center gap-2 sm:gap-3" aria-label="STEP-UP 홈">
          <StaffsLogo />
          <span className="h-5 w-px bg-gray-300" aria-hidden />
          <span className="text-sm font-bold text-gray-800">STEP-UP <span className="hidden font-medium text-gray-500 lg:inline">상담 실무 지원</span></span>
        </Link>
        <nav className="hidden gap-1 md:flex" aria-label="주 메뉴">{nav(false)}</nav>
        <div className="ml-auto flex items-center gap-2 lg:gap-3">
          <span className="hidden items-center gap-1 text-xs whitespace-nowrap text-gray-500 sm:flex" title="기준일(?today=YYYY-MM-DD로 고정 가능)">
            <CalendarDays className="size-3.5" aria-hidden /><span className="hidden lg:inline">기준일</span> <b className="font-semibold text-gray-700">{today}</b>
          </span>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">
            <UserRound className="size-3.5" aria-hidden />
            <span className="sr-only">역할</span>
            <select className="input h-8 w-auto py-0 text-xs" value={prefs.role} onChange={(e) => setPrefs({ role: e.target.value as Actor })} aria-label="역할">
              {ACTORS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
          {ds.mode === "mock" && <span className="tag-new max-lg:hidden">목 데이터</span>}
          {ds.mode === "api" && (
            <span className="tag-new max-lg:hidden" title="서버 상태(/api/health)">
              {health ? `${health.db ? "서버 저장" : "서버 저장 연결 안 됨"} · ${{ mock: "AI 예제", claude: "AI 연결", off: "AI 꺼짐" }[health.ai]}` : "서버 저장"}
            </span>
          )}
          <button className="btn-ghost btn-xs" onClick={reset} title={`${what} 초기화(시드로 되돌림)`} aria-label={`${what} 초기화`}>
            <RotateCcw className="size-3.5" aria-hidden /><span className="hidden xl:inline">{what} 초기화</span>
          </button>
        </div>
      </div>
      <nav className="flex gap-1 border-t border-gray-100 px-2 py-1.5 md:hidden" aria-label="주 메뉴">{nav(true)}</nav>
      {children}
    </header>
  );
}
