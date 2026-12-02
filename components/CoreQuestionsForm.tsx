"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { CORE_QUESTIONS } from "@/lib/config";
import { answersFor, confirmedCount, CORE_STATUS_LABEL, isSensitiveOption, toggleOption } from "@/lib/domain/core-questions";
import type { CoreAnswer, CoreQuestionDef } from "@/lib/domain/types";
import { AiBadge } from "./AiBadge";
import { EvidenceQuote } from "./EvidenceQuote";

const STATUS_STYLE: Record<CoreAnswer["status"], string> = {
  unanswered: "bg-gray-100 text-gray-600",
  suggested: "bg-violet-50 text-violet-700 border border-dashed border-violet-400",
  confirmed: "bg-brand-600 text-white",
};

/** 6대 핵심 질문(FR-3). 선택 즉시 저장, 직접 고르면 상담사 확인. AI 제안은 [확인]을 눌러야 확정. 일괄 확인 없음. */
export function CoreQuestionsForm() {
  const { ds } = useApp();
  const { bundle, act, focusQuote } = useCase();
  const defs = CORE_QUESTIONS.questions;
  const answers = answersFor(defs, bundle.core_answers, bundle.case.id, bundle.case.updated_at);
  const done = confirmedCount(answers);
  const source = bundle.inputs.filter((i) => i.step === "w1").at(-1)?.body ?? "";

  const save = (a: CoreAnswer) => act(() => ds.saveCoreAnswer(bundle.case.id, a));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="text-sm font-bold">확인 {done}/{defs.length}</div>
        <div className="h-2 w-40 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuemin={0} aria-valuemax={defs.length} aria-valuenow={done}>
          <div className="h-full bg-brand-600" style={{ width: `${(done / defs.length) * 100}%` }} />
        </div>
        <span className="text-xs text-gray-500">6개가 다 차지 않아도 저장·단계 이동이 됩니다. 미확인 문항은 다음 상담 질문에 들어갑니다.</span>
      </div>
      <ol className="flex flex-col gap-3">
        {defs.map((d, i) => (
          <QuestionCard key={d.id} no={i + 1} def={d} answer={answers[i]} source={source} onSave={save} onQuote={focusQuote} />
        ))}
      </ol>
    </div>
  );
}

function QuestionCard({ no, def, answer, source, onSave, onQuote }: {
  no: number; def: CoreQuestionDef; answer: CoreAnswer; source: string;
  onSave: (a: CoreAnswer) => void; onQuote: (q: string) => void;
}) {
  const [note, setNote] = useState(answer.other_note ?? "");
  const suggested = answer.status === "suggested";
  const name = `q-${def.id}`;
  const showOther = def.other && answer.options.includes(def.other);

  function pick(option: string) {
    const base = suggested ? [] : answer.options; // 제안값이 아니라 상담사가 직접 고른 값으로 시작
    const options = toggleOption(def, base, option);
    onSave({ ...answer, options, status: options.length ? "confirmed" : "unanswered", source_quote: suggested ? null : answer.source_quote, other_note: note || null });
  }

  return (
    <li className={`rounded-lg border p-3 ${suggested ? "border-dashed border-violet-400 bg-violet-50/30" : "border-gray-200"}`}>
      <fieldset>
        <legend className="mb-2 flex w-full flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs font-bold text-brand-600">{String(no).padStart(2, "0")}. {def.topic}</span>
          <span className="text-sm font-semibold text-gray-800">{def.text}</span>
          <span className={`chip ml-auto ${STATUS_STYLE[answer.status]}`}>{CORE_STATUS_LABEL[answer.status]}</span>
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {def.options.map((o) => {
            const checked = answer.options.includes(o);
            const sensitive = isSensitiveOption(def, o);
            return (
              <label key={o} className={`flex cursor-pointer items-center gap-1.5 text-sm ${checked && suggested ? "text-violet-700" : ""}`}>
                <input
                  type={def.type === "multi" ? "checkbox" : "radio"}
                  name={name}
                  checked={checked}
                  onChange={() => pick(o)}
                  className="accent-brand-600"
                />
                {o}
                {sensitive && <span title="민감 정보: 상담사 전용, AI·매칭·코칭에 쓰지 않음" aria-label="상담사 전용">🔒</span>}
              </label>
            );
          })}
        </div>
        {showOther && (
          <div className="mt-2">
            <label className="label" htmlFor={`${name}-note`}>기타 메모 🔒 상담사 전용</label>
            <input id={`${name}-note`} className="input" value={note} onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== (answer.other_note ?? "") && onSave({ ...answer, other_note: note || null })} />
          </div>
        )}
        {def.sensitive && <p className="mt-1 text-xs text-gray-500">🔒 표시 선택지와 기타 메모는 상담사 전용입니다. AI 분석·공고 매칭·코칭에 보내지 않으며 AI가 제안하지 않습니다.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {suggested && (
            <>
              <AiBadge />
              {answer.source_quote && <EvidenceQuote quote={answer.source_quote} source={source} onFocus={onQuote} />}
              <button className="btn-primary btn-xs ml-auto" onClick={() => onSave({ ...answer, status: "confirmed" })}>확인</button>
            </>
          )}
          {answer.status !== "unanswered" && (
            <button className={`btn-ghost btn-xs ${suggested ? "" : "ml-auto"}`} onClick={() => { setNote(""); onSave({ ...answer, options: [], status: "unanswered", source_quote: null, other_note: null }); }}>
              선택 해제
            </button>
          )}
        </div>
      </fieldset>
    </li>
  );
}
