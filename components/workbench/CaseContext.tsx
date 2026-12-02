"use client";

import { createContext, useContext } from "react";
import type { CaseBundle, Step } from "@/lib/domain/types";

export interface CaseCtx {
  bundle: CaseBundle;
  step: Step;
  reload: () => Promise<void>;
  /** DataSource 쓰기 후 사례를 다시 읽는다 */
  act: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>;
  /** 근거 문장을 붙여넣기 칸에서 강조 */
  focusQuote: (quote: string) => void;
  setStep: (s: Step) => void;
}

export const CaseContext = createContext<CaseCtx | null>(null);

export function useCase(): CaseCtx {
  const v = useContext(CaseContext);
  if (!v) throw new Error("CaseContext 밖에서 사용됨");
  return v;
}
