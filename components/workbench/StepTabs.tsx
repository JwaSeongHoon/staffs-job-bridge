"use client";

import { STEP_LABEL, type Step } from "@/lib/domain/types";

/** 업무 단계: STAFFS 필(pill) 스타일 */
export function StepTabs({ step, onChange }: { step: Step; onChange: (s: Step) => void }) {
  return (
    <div className="flex gap-2" role="tablist" aria-label="업무 단계">
      {(Object.keys(STEP_LABEL) as Step[]).map((s) => (
        <button key={s} role="tab" aria-selected={step === s} onClick={() => onChange(s)} className={`pill ${step === s ? "pill-active" : ""}`}>
          {STEP_LABEL[s]}
        </button>
      ))}
    </div>
  );
}
