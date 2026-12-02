"use client";

import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis, latestIap } from "@/lib/domain/apply";
import { applySafetyRule } from "@/lib/domain/rules";
import { AiBadge } from "./AiBadge";

const STATE: Record<string, string> = {
  "추천 후보": "bg-green-600 text-white", 조건부: "bg-orange-50 text-orange-600", 보류: "bg-gray-100 text-gray-600",
};

/** 후보표(FR-8). 안전 규칙: 연결된 P0 확인 필요가 open·hold면 추천 후보 → 조건부로 내림(코드로 강제). 선택은 상담사만. */
export function CandidateTable() {
  const { ds } = useApp();
  const { bundle, act } = useCase();
  const a = latestAnalysis(bundle, "w3");
  const iap = latestIap(bundle);
  if (!a?.result_json?.cands.length)
    return <p className="text-sm text-gray-500">③ 자료(공고·알선 이력)를 분석하면 후보표가 만들어집니다. 목 모드에서는 예제 자료만 분석합니다.</p>;
  const cands = applySafetyRule(a.result_json.cands, bundle.checks);
  const sel = (pid: string) => bundle.matches.find((m) => m.posting_id === pid)?.selected ?? false;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <AiBadge />
        대조 기준: {iap ? `IAP v${iap.version} 알선 기준 패키지(목표 ${iap.package.goal})` : `원장(목표 ${bundle.ledger.goal || "미기재"}) — IAP 미확정`}
      </div>
      <div className="table-scroll">
      <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
        <colgroup><col className="w-[18%]" /><col className="w-20" /><col className="w-24" /><col /><col className="w-[24%]" /><col className="w-28" /></colgroup>
        <thead><tr><th className="th">공고</th><th className="th">IAP 목표</th><th className="th">상태</th><th className="th">대조 근거</th><th className="th">상태 이유</th><th className="th"></th></tr></thead>
        <tbody>
          {cands.map((c) => (
            <tr key={c.job} className={sel(c.posting_id) ? "bg-brand-50" : ""}>
              <td className="td font-semibold">{c.job}</td>
              <td className="td"><span className={`chip ${c.iap === "일치" ? "bg-brand-50 text-brand-700" : c.iap === "다름" ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-700"}`}>{c.iap}</span></td>
              <td className="td">
                <span className={`chip ${STATE[c.state]}`}>{c.state}</span>
                {c.downgraded && <div className="mt-0.5 text-[11px] text-red-600">추천 후보 → 조건부(안전 규칙)</div>}
              </td>
              <td className="td text-xs">{c.basis}</td>
              <td className="td text-xs">{c.reason}</td>
              <td className="td">
                <button className={sel(c.posting_id) ? "btn-primary btn-xs" : "btn-outline btn-xs"} aria-pressed={sel(c.posting_id)}
                  onClick={() => act(() => ds.selectMatch(bundle.case.id, c.posting_id))}>
                  {sel(c.posting_id) ? "✓ 선택됨" : "알선 후보로 선택"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">필수요건 불충족·미확인 공고는 추천 후보로 확정하지 않습니다. 우대요건 미충족으로는 배제하지 않습니다. 선택한 공고로 안내문·알선일지가 이어집니다.</p>
    </div>
  );
}
