"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "@/components/AppProvider";
import type { CaseBundle, Step } from "@/lib/domain/types";
import { CaseContext, type CaseCtx } from "./CaseContext";
import { LedgerBar } from "./LedgerBar";
import { PasteBox } from "./PasteBox";
import { ResultTabs } from "./ResultTabs";
import { RightPanel } from "./RightPanel";
import { StepTabs } from "./StepTabs";

export function CaseWorkspace({ caseId, onChanged }: { caseId: string; onChanged: () => void }) {
  const { ds, run, notify } = useApp();
  const [bundle, setBundle] = useState<CaseBundle | null>(null);
  const [step, setStepState] = useState<Step>("w1");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setSlot(document.getElementById("step-tabs-slot"));
    (async () => {
      const b = await run(() => ds.getCase(caseId));
      if (b) {
        setBundle(b);
        setStepState(b.case.current_step);
      }
    })();
  }, [caseId, ds, run]);

  const reload = useCallback(async () => {
    const b = await run(() => ds.getCase(caseId));
    if (b) setBundle(b);
  }, [caseId, ds, run]);

  const act = useCallback(
    async <T,>(fn: () => Promise<T>, okText?: string) => {
      const r = await run(fn, okText);
      await reload();
      onChanged();
      return r;
    },
    [run, reload, onChanged],
  );

  const setStep = useCallback(
    (s: Step) => {
      setStepState(s);
      void run(() => ds.setStep(caseId, s)).then(() => onChanged());
    },
    [caseId, ds, run, onChanged],
  );

  const focusQuote = useCallback(
    (quote: string) => {
      const ta = pasteRef.current;
      if (!ta) return;
      const i = ta.value.indexOf(quote.trim());
      if (i < 0) {
        notify("붙여넣기 칸의 현재 원문에서 이 문장을 찾지 못했습니다.");
        return;
      }
      ta.focus();
      ta.setSelectionRange(i, i + quote.trim().length);
      const line = ta.value.slice(0, i).split("\n").length - 1;
      ta.scrollTop = Math.max(0, line * 20 - 40);
      ta.scrollIntoView({ block: "nearest", behavior: "smooth" });
    },
    [notify],
  );

  if (!bundle) return <div className="p-8 text-gray-500">사례를 불러오는 중…</div>;

  const ctx: CaseCtx = { bundle, step, reload, act, focusQuote, setStep };

  return (
    <CaseContext.Provider value={ctx}>
      {slot && createPortal(<StepTabs step={step} onChange={setStep} />, slot)}
      <main className="grid flex-1 grid-cols-[minmax(0,1fr)_360px] gap-4 p-4 pb-24">
        <section className="flex min-w-0 flex-col gap-3" aria-label="자료와 결과">
          <PasteBox key={`${bundle.case.id}-${step}`} textareaRef={pasteRef} />
          <ResultTabs key={`tabs-${step}`} />
        </section>
        <aside className="sticky top-[100px] flex max-h-[calc(100vh-180px)] flex-col gap-3 self-start overflow-y-auto pr-1" aria-label="확인 필요·코칭·질문">
          <RightPanel />
        </aside>
      </main>
      <LedgerBar />
    </CaseContext.Provider>
  );
}
