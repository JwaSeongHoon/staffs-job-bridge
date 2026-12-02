"use client";

import { useApp } from "@/components/AppProvider";
import { CheckList } from "@/components/CheckList";
import { CoachPanel } from "@/components/CoachPanel";
import { QuestionList } from "@/components/QuestionList";
import { useCase } from "./CaseContext";

export function RightPanel() {
  const { prefs } = useApp();
  const { step } = useCase();
  return (
    <>
      <CheckList />
      {/* 숙련자 코칭은 ② IAP 수립 단계에만(FR-6). 바로 쓰기 모드에서는 숨김 */}
      {step === "w2" && !prefs.quick_mode && <CoachPanel />}
      <QuestionList />
    </>
  );
}
