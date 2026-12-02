"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { CORE_QUESTIONS } from "@/lib/config";
import { coreSummary } from "@/lib/domain/core-questions";
import type { Ledger } from "@/lib/domain/types";
import { useCase } from "./CaseContext";

const CERT_STYLE: Record<string, string> = {
  잠정: "bg-gray-100 text-gray-700", 합의: "bg-brand-50 text-brand-700", 필수: "bg-red-50 text-red-700",
  선호: "bg-violet-50 text-violet-700", 협의: "bg-orange-50 text-orange-700", 미확인: "bg-yellow-50 text-yellow-800",
};

export function ledgerText(l: Ledger, coreLine: string, unresolved: number): string {
  return [
    `[케이스 원장]`,
    `목표 직무: ${l.goal || "미기재"}`,
    `동일직무 범위: ${l.scope || "미기재"}`,
    `조건: ${l.conds.map(([i, v, c]) => `${i} ${v}[${c}]`).join(" / ") || "미기재"}`,
    `운전: ${l.driving || "미기재"}`,
    `제외 업무: ${l.excluded.join(", ") || "없음(기록 없음)"}`,
    `알선 희망: ${l.consent || "미기재"}`,
    `6대 핵심 질문: ${coreLine}`,
    `미결: 확인 필요 ${unresolved}건${l.pending ? ` · ${l.pending}` : ""}`,
    ...(l.confirmed.length ? [`확인 결과: ${l.confirmed.map(([t, n]) => `${t} → ${n}`).join(" / ")}`] : []),
  ].join("\n");
}

export function LedgerBar() {
  const { ds, notify } = useApp();
  const { bundle, act } = useCase();
  const l = bundle.ledger;
  const coreLine = coreSummary(CORE_QUESTIONS.questions, bundle.core_answers);
  const unresolved = bundle.checks.filter((c) => c.status !== "ok").length;
  const [open, setOpen] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(ledgerText(l, coreLine, unresolved));
    notify("원장 요약을 복사했습니다.", "ok");
  }
  async function clear() {
    if (!confirm(`${bundle.case.id} 사례의 원장을 비웁니다. 계속할까요?`)) return;
    await act(() => ds.saveLedger(bundle.case.id, { ...l, goal: "", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [] }), "원장을 비웠습니다.");
  }

  return (
    <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-4" aria-label="케이스 원장">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs md:flex-nowrap">
        <span className="shrink-0 font-bold text-brand-700">케이스 원장 · {bundle.case.id}</span>
        {/* 좁은 화면: 접힌 상태에서는 목표·미결만 한 줄로 */}
        {!open && (
          <span className="min-w-0 flex-1 truncate md:hidden">
            <b>목표</b> {l.goal || <em className="text-gray-400">미기재</em>} · <b>미결</b> {unresolved}건
          </span>
        )}
        <button className="btn-ghost btn-xs ml-auto shrink-0 md:hidden" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "접기 ▾" : "펼치기 ▴"}
        </button>
        <div className={`${open ? "flex" : "hidden"} max-h-[45vh] w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 overflow-y-auto md:flex md:max-h-none md:w-auto md:flex-1 md:overflow-visible`}>
          <span><b>목표</b> {l.goal || <em className="text-gray-400">미기재</em>}</span>
          {l.scope && <span><b>범위</b> {l.scope}</span>}
          {l.conds.map(([i, v, c]) => (
            <span key={i} className="inline-flex items-center gap-1">
              {i} {v}<span className={`chip ${CERT_STYLE[c]}`}>{c}</span>
            </span>
          ))}
          {l.driving && <span><b>운전</b> {l.driving}</span>}
          {l.excluded.length > 0 && <span><b>제외</b> {l.excluded.join(", ")}</span>}
          <span><b>알선 희망</b> {l.consent || <em className="text-gray-400">미기재</em>}</span>
          <span><b>6대 질문</b> {coreLine}</span>
          <span><b>미결</b> {unresolved}건{l.pending ? ` · ${l.pending}` : ""}</span>
        </div>
        <div className={`${open ? "flex" : "hidden"} shrink-0 gap-1 md:flex md:gap-3`}>
          <button className="btn-secondary btn-xs shrink-0" onClick={copy}>요약 복사</button>
          <button className="btn-ghost btn-xs shrink-0" onClick={clear}>비우기</button>
        </div>
      </div>
    </footer>
  );
}
