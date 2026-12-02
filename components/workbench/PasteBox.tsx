"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { AnalysisFailedError, NotExampleError } from "@/lib/ai/AnalysisSource";
import { exampleInput } from "@/lib/ai/mock-analyzer";
import { CORE_QUESTIONS } from "@/lib/config";
import { getAnalysisSource } from "@/lib/data";
import { latestAnalysis } from "@/lib/domain/apply";
import { buildAnalyzeRequest } from "@/lib/domain/request";
import { detectKinds } from "@/lib/domain/rules";
import { AnalysisResultSchema } from "@/lib/domain/schemas";
import { findPii, piiMessage } from "@/lib/guard";
import { useCase } from "./CaseContext";
import { SourceChips } from "./SourceChips";

const PLACEHOLDER: Record<string, string> = {
  w1: "상담 메모·초기상담 질문지·검사 메모를 붙여넣으세요. 머리말 예: [상담 메모], [초기상담 질문지], [검사 메모]",
  w2: "IAP·목표 메모, 검사 해석 메모를 붙여넣으세요. 머리말 예: [IAP·목표], [검사 메모]",
  w3: "공고 원문([공고 ID]로 시작)과 알선 이력을 붙여넣으세요. 머리말 예: [공고 J01A] 제목, [알선 이력]",
};

export function PasteBox({ textareaRef }: { textareaRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const { ds, run, notify, prefs, setPrefs } = useApp();
  const { bundle, step, act, reload } = useCase();
  const [text, setText] = useState(bundle.drafts[step]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const caseId = bundle.case.id;
  const example = bundle.case.is_example ? exampleInput(caseId, step) : null;
  const kinds = detectKinds(text);
  const last = latestAnalysis(bundle, step);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function change(v: string) {
    setText(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // 개인정보 형식이 있으면 초안도 저장하지 않는다
      if (!findPii(v).length) void run(() => ds.saveDraft(caseId, step, v));
    }, 500);
  }

  async function analyze() {
    if (!text.trim()) {
      notify("붙여넣은 자료가 없습니다.");
      return;
    }
    const pii = findPii(text);
    if (pii.length) {
      await run(async () => { throw new Error(piiMessage(pii)); });
      return;
    }
    setBusy(true);
    setStatus("분석 중…");
    try {
      const req = buildAnalyzeRequest({
        caseId, step, body: text, ledger: bundle.ledger, coreAnswers: bundle.core_answers, defs: CORE_QUESTIONS.questions,
        postings: step === "w3" ? bundle.postings : undefined,
      });
      let result;
      try {
        const raw = await getAnalysisSource().analyze(req);
        const parsed = AnalysisResultSchema.safeParse(raw);
        if (!parsed.success) throw new AnalysisFailedError();
        result = parsed.data;
      } catch (e) {
        if (e instanceof NotExampleError) {
          await run(() => ds.saveDraft(caseId, step, text));
          setStatus(e.message);
          notify(e.message);
          return;
        }
        // 실패: 결과를 만들지 않는다(T8). 입력과 실패 기록만 남긴다.
        await act(async () => {
          const input = await ds.saveInput(caseId, step, text, kinds);
          await ds.saveAnalysis(caseId, step, input.id, null, true);
        });
        const msg = new AnalysisFailedError().message;
        setStatus(msg + " 예제·수동 입력은 계속 쓸 수 있습니다.");
        notify(msg, "error");
        return;
      }
      await act(async () => {
        const input = await ds.saveInput(caseId, step, text, kinds);
        await ds.saveAnalysis(caseId, step, input.id, result);
      }, "분석 결과를 반영했습니다.");
      setStatus("");
    } finally {
      setBusy(false);
      await reload();
    }
  }

  return (
    <div className="card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="section-title">자료 붙여넣기</h2>
        {example && (
          <button className="btn-secondary btn-xs" onClick={() => change(example)} title="이 사례·단계의 예제 자료를 넣습니다">
            예제 넣기
          </button>
        )}
        <label className="flex items-center gap-1 text-xs text-gray-600 sm:ml-2">
          <input type="checkbox" checked={prefs.quick_mode} onChange={(e) => setPrefs({ quick_mode: e.target.checked })} />
          바로 쓰기 모드(코칭 숨김)
        </label>
        {last && <span className="w-full text-xs text-gray-400 sm:ml-auto sm:w-auto">마지막 분석 {new Date(last.created_at).toLocaleString("ko-KR")}</span>}
      </div>
      <label htmlFor="paste" className="sr-only">자료 붙여넣기</label>
      <textarea
        id="paste"
        ref={textareaRef}
        className="input h-40 resize-y font-mono text-[13px] leading-5"
        placeholder={PLACEHOLDER[step]}
        value={text}
        onChange={(e) => change(e.target.value)}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <SourceChips kinds={kinds} />
        {status && <span className="text-xs text-orange-brand" role="status">{status}</span>}
        <button className="btn-primary ml-auto" onClick={analyze} disabled={busy}>
          {busy ? "분석 중…" : "분석"}
        </button>
      </div>
    </div>
  );
}
