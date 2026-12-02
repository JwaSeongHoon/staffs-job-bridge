"use client";

import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis } from "@/lib/domain/apply";
import { AiBadge } from "./AiBadge";
import { EvidenceQuote } from "./EvidenceQuote";

const CERT: Record<string, string> = {
  "기록 있음": "bg-brand-50 text-brand-700", "증빙 가능": "bg-green-50 text-green-700",
  "본인 진술": "bg-orange-50 text-orange-700", 미기재: "bg-gray-100 text-gray-500",
};

/** 구직역량 목록(FR-2): data/competencies.csv의 항목을 그대로 표로 그린다. 결과에 없는 항목은 미기재. */
export function CompetencyTable() {
  const { config } = useApp();
  const { bundle, focusQuote } = useCase();
  const a = latestAnalysis(bundle, "w1");
  const source = a ? bundle.inputs.find((i) => i.id === a.input_id)?.body ?? "" : "";
  const values = a?.result_json?.competencies ?? [];
  const groups = [...new Set(config.competencies.map((c) => c.group))];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {a ? <AiBadge /> : <span className="text-xs text-gray-500">아직 분석하지 않았습니다. 모든 항목이 미기재로 표시됩니다.</span>}
        <span className="text-xs text-gray-400 sm:ml-auto">항목 {config.competencies.length}개 · 근거를 누르면 원문에서 강조</span>
      </div>
      <div className="table-scroll">
      <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
        <colgroup><col className="w-24" /><col className="w-32" /><col className="w-[28%]" /><col /><col className="w-24" /></colgroup>
        <thead>
          <tr><th className="th">묶음</th><th className="th">항목</th><th className="th">값</th><th className="th">근거</th><th className="th">확실성</th></tr>
        </thead>
        <tbody>
          {groups.map((g) =>
            config.competencies.filter((c) => c.group === g).map((c, i, arr) => {
              const v = values.find((x) => x.id === c.id);
              const cert = v?.certainty ?? "미기재";
              return (
                <tr key={c.id} className={!v ? "bg-gray-50/60" : ""}>
                  {i === 0 && <td className="td font-semibold text-gray-700" rowSpan={arr.length}>{g}</td>}
                  <td className="td" title={c.guide}>{c.title}</td>
                  <td className="td">{v?.value || <span className="text-gray-400">(비어 있음)</span>}</td>
                  <td className="td">{v ? <EvidenceQuote quote={v.quote} source={source} onFocus={focusQuote} /> : null}</td>
                  <td className="td"><span className={`chip ${CERT[cert]}`}>{cert}</span></td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}
