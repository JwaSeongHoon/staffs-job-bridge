"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { CORE_QUESTIONS } from "@/lib/config";
import { unconfirmedQuestionTexts } from "@/lib/domain/core-questions";
import { newId } from "@/lib/id";

const SRC: Record<string, string> = { ai: "AI", coach: "코칭", hold: "보류", manual: "직접" };

/** 다음 상담 질문(FR-4): 분석 qs, 코칭 [질문 넣기], 미확인 6대 질문, 보류 항목. 삭제·복사. */
export function QuestionList() {
  const { ds, notify } = useApp();
  const { bundle, act } = useCase();
  const [text, setText] = useState("");
  const core = unconfirmedQuestionTexts(CORE_QUESTIONS.questions, bundle.core_answers);
  const holds = bundle.questions.filter((q) => q.source === "hold");
  const rest = bundle.questions.filter((q) => q.source !== "hold");
  const ordered = [...holds, ...rest];
  const all = [...ordered.map((q) => q.text), ...core.map((c) => c.text)];

  const remove = (id: string) => act(() => ds.saveQuestions(bundle.case.id, bundle.questions.filter((q) => q.id !== id)));
  async function add() {
    if (!text.trim()) return;
    const r = await act(async () => { await ds.saveQuestions(bundle.case.id, [...bundle.questions, { id: newId(), text: text.trim(), source: "manual" }]); return true; });
    if (r) setText("");
  }
  async function copy() {
    await navigator.clipboard.writeText(all.map((t, i) => `${i + 1}. ${t}`).join("\n"));
    notify(`질문 ${all.length}개를 복사했습니다.`, "ok");
  }

  return (
    <section className="card p-4" aria-labelledby="qs-h">
      <div className="mb-2 flex items-center">
        <h2 id="qs-h" className="section-title">다음 상담 질문 <span className="text-brand-600">{all.length}</span></h2>
        <button className="btn-secondary btn-xs ml-auto" onClick={copy} disabled={!all.length}>질문 복사</button>
      </div>
      <ol className="flex flex-col gap-1 text-sm">
        {ordered.map((q, i) => (
          <li key={q.id} className="group flex items-start gap-1">
            <span className="w-5 shrink-0 text-right text-xs text-gray-400">{i + 1}.</span>
            <span className="flex-1">{q.text} <span className="tag-neutral text-[10px]">{SRC[q.source]}</span></span>
            <button className="btn-ghost btn-xs opacity-60 group-hover:opacity-100" onClick={() => remove(q.id)} aria-label={`질문 삭제: ${q.text}`}>✕</button>
          </li>
        ))}
        {core.map((c, i) => (
          <li key={c.id} className="flex items-start gap-1 text-gray-700">
            <span className="w-5 shrink-0 text-right text-xs text-gray-400">{ordered.length + i + 1}.</span>
            <span className="flex-1">{c.text} <span className="tag-label text-[10px]" title="6대 질문을 확인하면 사라집니다">미확인</span></span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex gap-1">
        <label htmlFor="q-add" className="sr-only">질문 추가</label>
        <input id="q-add" className="input py-1 text-xs" placeholder="질문 직접 추가" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn-secondary btn-xs" onClick={add}>추가</button>
      </div>
    </section>
  );
}
