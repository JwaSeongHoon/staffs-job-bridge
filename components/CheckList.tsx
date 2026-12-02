"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis } from "@/lib/domain/apply";
import { sortChecks } from "@/lib/domain/rules";
import { STEP_LABEL, type Check } from "@/lib/domain/types";
import { AiBadge } from "./AiBadge";

const STATUS_LABEL: Record<Check["status"], string> = { open: "미확인", ok: "확인됨", hold: "보류" };

/** 확인 필요(FR-4): P0 → P1, 처음 3개, 확인(결과 한 줄 필수)·보류(사유 선택)·되돌리기 */
export function CheckList() {
  const { bundle, step } = useCase();
  const [all, setAll] = useState(false);
  const mine = sortChecks(bundle.checks.filter((c) => c.step === step));
  const others = bundle.checks.filter((c) => c.step !== step && c.status !== "ok");
  const shown = all ? mine : mine.slice(0, 3);
  const analyzed = !!latestAnalysis(bundle, step);
  const unresolved = mine.filter((c) => c.status !== "ok").length;

  return (
    <section className="card p-4" aria-labelledby="checks-h">
      <div className="mb-2 flex items-center gap-2">
        <h2 id="checks-h" className="section-title">확인 필요 <span className="text-brand-600">{unresolved}</span></h2>
        {mine.some((c) => c.source === "ai") && <AiBadge />}
      </div>
      {mine.length === 0 && (
        <p className="rounded-md bg-green-50 px-2 py-2 text-xs text-green-800">
          {analyzed ? "새로 확인할 중대한 사항 없음(제공 자료 기준)" : "아직 분석하지 않았습니다. 분석 결과와 규칙 점검에서 채워집니다."}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {shown.map((c) => <CheckItem key={c.id} c={c} />)}
      </ul>
      {mine.length > 3 && (
        <button className="btn-ghost btn-xs mt-2" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "접기" : `전체 ${mine.length}개 보기`}
        </button>
      )}
      {others.length > 0 && (
        <p className="mt-2 text-xs text-gray-500">
          다른 단계 미결: {Object.entries(others.reduce<Record<string, number>>((m, c) => ({ ...m, [c.step]: (m[c.step] ?? 0) + 1 }), {}))
            .map(([s, n]) => `${STEP_LABEL[s as Check["step"]]} ${n}건`).join(", ")}
        </p>
      )}
    </section>
  );
}

function CheckItem({ c }: { c: Check }) {
  const { ds } = useApp();
  const { bundle, act } = useCase();
  const [note, setNote] = useState("");
  const [err, setErr] = useState(false);

  async function confirm() {
    if (!note.trim()) {
      setErr(true); // 저장하지 않고 입력란 강조
      return;
    }
    await act(() => ds.updateCheck(bundle.case.id, c.id, { status: "ok", note }));
  }
  const hold = () => act(() => ds.updateCheck(bundle.case.id, c.id, { status: "hold", note }));
  const revert = () => act(() => ds.updateCheck(bundle.case.id, c.id, { status: "open" }));

  return (
    <li className={`rounded-lg border p-2 ${c.status === "ok" ? "border-gray-200 bg-gray-50" : c.priority === "P0" ? "border-red-200" : "border-orange-200"}`}>
      <div className="flex items-start gap-1.5">
        <span className={`chip shrink-0 ${c.priority === "P0" ? "bg-red-600 text-white" : "bg-orange-50 text-orange-600"}`}>{c.priority}</span>
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-medium ${c.status === "ok" ? "text-gray-500 line-through" : ""}`}>{c.title}</div>
          <div className="text-xs text-gray-500">{c.why}{c.source === "rule" ? " · 규칙 점검" : ""}</div>
        </div>
        <span className="tag-neutral shrink-0">{STATUS_LABEL[c.status]}</span>
      </div>
      {c.status === "open" ? (
        <div className="mt-1.5 flex gap-1">
          <label className="sr-only" htmlFor={`note-${c.id}`}>확인 결과</label>
          <input id={`note-${c.id}`} className={`input py-1 text-xs ${err ? "border-red-500 ring-2 ring-red-200" : ""}`}
            placeholder="확인 결과 한 줄 (보류 시 사유, 선택)" value={note}
            onChange={(e) => { setNote(e.target.value); setErr(false); }}
            onKeyDown={(e) => e.key === "Enter" && confirm()} aria-invalid={err} />
          <button className="btn-primary btn-xs" onClick={confirm}>확인</button>
          <button className="btn-secondary btn-xs" onClick={hold}>보류</button>
        </div>
      ) : (
        <div className="mt-1 flex items-center gap-1 text-xs">
          <span className="text-gray-600">{c.status === "ok" ? "확인 결과: " : "보류 사유: "}{c.note || "(없음)"}</span>
          <span className="text-gray-400">· {c.updated_by}</span>
          <button className="btn-ghost btn-xs ml-auto" onClick={revert}>되돌리기</button>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-red-600" role="alert">확인 결과 한 줄을 입력해야 확인됨으로 저장됩니다.</p>}
    </li>
  );
}
