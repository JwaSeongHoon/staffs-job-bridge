// 브라우저 쪽 AnalysisSource(R2·R3). /api/analyze를 부르고 503·422를 AnalysisFailedError로 바꾼다(PRD §13.6).
// 서버가 AI_PROVIDER=mock이면 목 분석기, claude면 Claude API를 쓴다. 화면은 어느 쪽인지 모른다.
import type { AnalysisResult, AnalyzeRequest } from "@/lib/domain/types";
import { putAnalysisMeta } from "./analysis-meta";
import { AnalysisFailedError, NotExampleError, type AnalysisSource } from "./AnalysisSource";

export function createApiAnalyzer(opts: { fail?: () => boolean } = {}): AnalysisSource {
  return {
    async analyze(req: AnalyzeRequest): Promise<AnalysisResult> {
      let res: Response;
      try {
        res = await fetch("/api/analyze", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", ...(opts.fail?.() ? { "x-stepup-fail": "1" } : {}) },
          body: JSON.stringify(req),
        });
      } catch {
        putAnalysisMeta(req.caseId, req.step, { model: null, usage: null, latency_ms: null, error_code: "network" });
        throw new AnalysisFailedError();
      }
      if (res.status === 401) {
        window.location.href = `/access?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        throw new AnalysisFailedError();
      }
      const json = await res.json().catch(() => null);
      if (res.ok && json?.result) {
        if (json.meta) putAnalysisMeta(req.caseId, req.step, json.meta);
        return json.result as AnalysisResult;
      }
      const code: string = json?.error?.code ?? `http_${res.status}`;
      // 목 분석기(AI_PROVIDER=mock): 예제가 아닌 자료는 결과를 만들지 않는다(R1과 같은 안내)
      if (code === "not_example") throw new NotExampleError();
      putAnalysisMeta(req.caseId, req.step, { model: json?.meta?.model ?? null, usage: json?.meta?.usage ?? null, latency_ms: json?.meta?.latency_ms ?? null, error_code: code });
      throw new AnalysisFailedError();
    },
  };
}
