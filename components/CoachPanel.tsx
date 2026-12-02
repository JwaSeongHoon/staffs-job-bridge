"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis } from "@/lib/domain/apply";
import { AiBadge } from "./AiBadge";

/** 숙련자 코칭(FR-6): ② 단계, 최대 3개 중 2개만 먼저. [질문 넣기]/[왜?]/[닫기], 이벤트 기록. */
export function CoachPanel() {
  const { ds, config } = useApp();
  const { bundle, act } = useCase();
  const [more, setMore] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const a = latestAnalysis(bundle, "w2");
  const cards = (a?.result_json?.coach ?? []).filter((c) => !bundle.closed_coach.includes(c.k));
  const shown = more ? cards : cards.slice(0, 2);
  const title = (k: string) => config.coachCards.find((c) => c.id === k)?.title;

  return (
    <section className="card p-4" aria-labelledby="coach-h">
      <div className="mb-2 flex items-center gap-2">
        <h2 id="coach-h" className="section-title">숙련자 코칭 <span className="text-violet-brand">{cards.length}</span></h2>
        {cards.length > 0 && <AiBadge />}
      </div>
      {!a && <p className="text-xs text-gray-500">② 자료를 분석하면 IAP가 이력·준비 수준에 맞는지 점검해 필요할 때만 코칭합니다.</p>}
      {a && cards.length === 0 && <p className="rounded-md bg-green-50 px-2 py-2 text-xs text-green-800">코칭 없음 — 계획에서 보완할 신호가 없습니다(제공 자료 기준).</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((c) => (
          <li key={c.k} className="rounded-lg border border-violet-200 bg-violet-50/40 p-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="chip bg-violet-500 text-white">{c.k}</span>
              {title(c.k) && <span className="text-gray-500">{title(c.k)}</span>}
            </div>
            <p className="mt-1 text-sm">{c.t}</p>
            {why === c.k && <p className="mt-1 rounded bg-white px-2 py-1 text-xs text-gray-600">이유: {c.why}</p>}
            <div className="mt-1.5 flex gap-1">
              <button className="btn-outline btn-xs" onClick={() => act(() => ds.logCoach(bundle.case.id, a!.id, c, "adopted"), "다음 상담 질문에 넣었습니다.")}>질문 넣기</button>
              <button className="btn-ghost btn-xs" aria-expanded={why === c.k}
                onClick={() => { setWhy(why === c.k ? null : c.k); if (why !== c.k) void act(() => ds.logCoach(bundle.case.id, a!.id, c, "why")); }}>왜?</button>
              <button className="btn-ghost btn-xs ml-auto" onClick={() => act(() => ds.logCoach(bundle.case.id, a!.id, c, "closed"))}>닫기</button>
            </div>
          </li>
        ))}
      </ul>
      {cards.length > 2 && (
        <button className="btn-ghost btn-xs mt-2" onClick={() => setMore(!more)} aria-expanded={more}>{more ? "접기" : `코칭 더 보기 (${cards.length - 2})`}</button>
      )}
    </section>
  );
}
