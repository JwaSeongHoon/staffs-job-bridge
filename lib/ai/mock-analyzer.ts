import { AnalysisResultSchema } from "@/lib/domain/schemas";
import type { AnalysisResult, AnalyzeRequest } from "@/lib/domain/types";
import { EXAMPLES, normalizeBody } from "@/lib/data/mock/examples";
import { AnalysisFailedError, NotExampleError, type AnalysisSource } from "./AnalysisSource";

/**
 * 목 분석기(PRD §4.3): 예제 사례의 예제 자료가 그대로 들어 있을 때만 검증된 예제 출력을 0.6초 뒤 반환한다.
 * 임의의 입력에 그럴듯한 가짜 결과를 내지 않는다(불변 규칙 1).
 */
export function createMockAnalyzer(opts: { fail?: () => boolean; delayMs?: number } = {}): AnalysisSource {
  return {
    async analyze(req: AnalyzeRequest): Promise<AnalysisResult> {
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 600));
      if (opts.fail?.()) throw new AnalysisFailedError();
      const ex = EXAMPLES[req.caseId]?.[req.step];
      if (!ex || normalizeBody(ex.input) !== normalizeBody(req.body)) throw new NotExampleError();
      const parsed = AnalysisResultSchema.safeParse(structuredClone(ex.output));
      if (!parsed.success) throw new AnalysisFailedError();
      return parsed.data;
    },
  };
}

export function exampleInput(caseId: string, step: AnalyzeRequest["step"]): string | null {
  return EXAMPLES[caseId]?.[step]?.input ?? null;
}
