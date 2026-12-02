import type { AnalysisResult, AnalyzeRequest } from "@/lib/domain/types";

/** 목 모드에서 예제가 아닌 자료를 분석하려 할 때 */
export class NotExampleError extends Error {
  constructor() {
    super("목 데이터 모드에서는 예제 자료만 분석합니다. 6대 핵심 질문·IAP·후속조치는 직접 입력할 수 있습니다.");
  }
}
/** 분석 실패: 결과를 만들지 않는다(T8) */
export class AnalysisFailedError extends Error {
  constructor() {
    super("AI 분석에 실패했습니다. 결과를 만들지 않았습니다.");
  }
}

/** AI 교체 지점. R1: mock-analyzer, R3: claude-analyzer(Route Handler 호출). 실패 시 throw. */
export interface AnalysisSource {
  analyze(req: AnalyzeRequest): Promise<AnalysisResult>;
}
