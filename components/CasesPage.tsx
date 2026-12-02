"use client";

import { useRouter } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { useApp } from "@/components/AppProvider";
import { STEP_LABEL, type CaseSummary } from "@/lib/domain/types";

/** S2 사례 목록(+P1 키워드 검색). 행을 누르면 그 사례로 작업대를 연다. */
export function CasesPage() {
  const { ds, run } = useApp();
  const router = useRouter();
  const [list, setList] = useState<CaseSummary[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => { void run(() => ds.listCases()).then((l) => setList(l ?? [])); }, [ds, run]);
  const terms = q.trim().split(/\s+/).filter(Boolean);
  const shown = list.filter((c) => terms.every((t) => c.search_text.includes(t)));
  const open = (id: string) => router.push(`/?case=${id}`);

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="flex flex-col gap-3 p-3 sm:gap-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold text-gray-900">사례 목록 <span className="ml-1 text-sm font-medium text-gray-400">{shown.length}건</span></h1>
          <label htmlFor="case-q" className="sr-only">검색</label>
          <span className="relative w-full sm:ml-auto sm:w-96"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" aria-hidden /><input id="case-q" className="input h-10 pl-9" placeholder="목표 직무·조건·결과 키워드 (예: 재고관리, 서류탈락)" value={q} onChange={(e) => setQ(e.target.value)} /></span>
        </div>
        <div className="card table-scroll">
          <table className="w-full min-w-[760px] border-collapse text-sm [&_th]:whitespace-nowrap">
            <thead><tr>{["가명 ID", "현재 단계", "목표 직무", "미결 확인", "기한 초과 후속조치", "담당", "최근 수정일", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td className="td text-gray-500" colSpan={8}>사례가 없습니다.</td></tr>}
              {shown.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-brand-50" onClick={() => open(c.id)} onKeyDown={(e) => e.key === "Enter" && open(c.id)} tabIndex={0} role="link" aria-label={`${c.id} 사례 열기`}>
                  <td className="td font-bold text-brand-700">{c.id}{c.is_example && <span className="tag-neutral ml-1 text-[10px]">예제</span>}</td>
                  <td className="td">{STEP_LABEL[c.current_step]}</td>
                  <td className="td">{c.goal || <span className="text-gray-400">미기재</span>}</td>
                  <td className="td">{c.open_checks > 0 ? <span className="tag-new">{c.open_checks}건</span> : "0"}</td>
                  <td className="td">{c.overdue_followups > 0 ? <span className="tag-solid-hot">{c.overdue_followups}건</span> : "0"}</td>
                  <td className="td">{c.created_by}</td>
                  <td className="td text-xs whitespace-nowrap text-gray-500">{new Date(c.updated_at).toLocaleString("ko-KR")}</td>
                  <td className="td w-8 text-gray-300"><ChevronRight className="size-4" aria-hidden /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
