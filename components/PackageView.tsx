"use client";

import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis, latestIap } from "@/lib/domain/apply";
import { AiBadge } from "./AiBadge";

/** 알선 기준 패키지: IAP 확정본에서 만들어지며 ③ 대조 기준이 된다. */
export function PackageView() {
  const { bundle } = useCase();
  const iap = latestIap(bundle);
  const cards = latestAnalysis(bundle, "w2")?.result_json?.cards ?? [];
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="rounded-lg border border-brand-200 p-3">
        <h3 className="mb-2 text-sm font-bold text-brand-700">
          확정된 알선 기준 패키지 {iap ? `(IAP v${iap.version}, ${iap.created_at.slice(0, 10)} ${iap.created_by})` : ""}
        </h3>
        {!iap ? (
          <p className="text-sm text-gray-500">IAP를 확정하면 목표·범위·필수 조건·협의 조건·제외 업무가 여기에 만들어집니다.</p>
        ) : (
          <dl className="grid grid-cols-[90px_1fr] gap-y-1.5 text-sm">
            <dt className="font-semibold text-gray-600">목표</dt><dd>{iap.package.goal || "—"}</dd>
            <dt className="font-semibold text-gray-600">범위</dt><dd>{iap.package.scope || "—"}</dd>
            <dt className="font-semibold text-gray-600">필수 조건</dt><dd>{iap.package.required.length ? <ul className="list-disc pl-4">{iap.package.required.map((x) => <li key={x}>{x}</li>)}</ul> : "—"}</dd>
            <dt className="font-semibold text-gray-600">협의 조건</dt><dd>{iap.package.negotiable.length ? <ul className="list-disc pl-4">{iap.package.negotiable.map((x) => <li key={x}>{x}</li>)}</ul> : "—"}</dd>
            <dt className="font-semibold text-gray-600">제외 업무</dt><dd>{iap.package.excluded.join(", ") || "—"}</dd>
            <dt className="font-semibold text-gray-600">필요한 도움</dt><dd>{iap.support_needs.join(", ") || "—"}{iap.support_note ? ` (${iap.support_note})` : ""}</dd>
          </dl>
        )}
        <p className="mt-2 text-xs text-gray-400">6대 질문 04가 ‘조정 가능’이어도 필수 조건을 자동으로 바꾸지 않습니다.</p>
      </div>
      <div className="rounded-lg border border-gray-200 p-3">
        <div className="mb-2 flex items-center gap-2"><h3 className="text-sm font-bold">AI 초안 카드</h3>{cards.length > 0 && <AiBadge />}</div>
        {cards.length === 0 && <p className="text-sm text-gray-500">② 분석 결과가 없습니다.</p>}
        {cards.map((c) => (
          <div key={c.t} className="mb-2">
            <div className="text-xs font-semibold text-gray-600">{c.t}</div>
            <ul className="text-sm">{c.items.map(([t, s]) => <li key={t} className="flex justify-between gap-2 border-b border-gray-100 py-0.5"><span>{t}</span><span className="tag-neutral">{s}</span></li>)}</ul>
          </div>
        ))}
      </div>
    </div>
  );
}
