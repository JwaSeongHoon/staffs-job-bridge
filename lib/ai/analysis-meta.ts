// AI 호출 기록(모델·토큰·지연·실패 코드)을 api-analyzer → api-source.saveAnalysis로 넘기는 브라우저 메모리.
// 인터페이스(AnalysisSource.analyze는 결과만 돌려준다)를 바꾸지 않고 analyses 행에 비용·속도를 남기기 위함(PRD §13.5).
import type { Step } from "@/lib/domain/types";

export interface AnalysisMetaValue {
  model: string | null;
  usage: Record<string, number> | null;
  latency_ms: number | null;
  error_code: string | null;
}

const pending = new Map<string, AnalysisMetaValue>();

export function putAnalysisMeta(caseId: string, step: Step, meta: AnalysisMetaValue) {
  pending.set(`${caseId}:${step}`, meta);
}

/** 꺼내면서 지운다 */
export function takeAnalysisMeta(caseId: string, step: Step): AnalysisMetaValue | undefined {
  const k = `${caseId}:${step}`;
  const v = pending.get(k);
  pending.delete(k);
  return v;
}
