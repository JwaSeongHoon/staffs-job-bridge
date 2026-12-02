// POST /api/analyze (R3, PRD §13.6). AI_PROVIDER=mock이면 서버에서 목 분석기(§4.3), claude면 Claude API.
// 성공: { result, meta } / 실패: { error: { code, message }, meta? }. 화면은 api-analyzer가 결과를 AnalysisSource 모양으로 바꾼다.
import type { NextRequest } from "next/server";
import { AnalysisFailedError, NotExampleError } from "@/lib/ai/AnalysisSource";
import { AnalyzeRejected, checkAnalyzeRequest } from "@/lib/ai/analyze-core";
import { AnalysisFailure, analyzeWithClaude } from "@/lib/ai/claude-analyzer";
import { createMockAnalyzer } from "@/lib/ai/mock-analyzer";
import { CORE_QUESTIONS } from "@/lib/config";
import { latestIap } from "@/lib/domain/apply";
import { dbConfigured, SupabaseStore } from "@/lib/server/db";
import { aiStatus, allowDevSwitches } from "@/lib/server/env";
import { errorResult, readJson, toResponse } from "@/lib/server/http";

// 스트리밍 호출 + SDK 재시도를 고려한 상한(SDK timeout 50초)
export const maxDuration = 60;

const FAILED = new AnalysisFailedError().message;

function fail(status: number, code: string, message: string, meta?: unknown) {
  return Response.json({ error: { code, message }, ...(meta ? { meta } : {}) }, { status, headers: { "cache-control": "no-store" } });
}

/** ③ 단계: 확정된 IAP의 알선 기준 패키지를 서버 저장소에서 읽는다(없으면 생략) */
async function iapPackageFor(caseId: string): Promise<unknown> {
  if (!dbConfigured()) return undefined;
  try {
    const { bundle } = await new SupabaseStore().loadCase(caseId);
    return latestIap(bundle)?.package;
  } catch {
    return undefined;
  }
}

export async function POST(req: NextRequest) {
  let request;
  try {
    request = checkAnalyzeRequest(await readJson(req), CORE_QUESTIONS.questions);
  } catch (e) {
    if (e instanceof AnalyzeRejected) return fail(e.status, e.code, e.message);
    return toResponse(errorResult(e, "POST /api/analyze"));
  }

  const ai = aiStatus();
  if (ai === "off") return fail(503, "ai_unavailable", FAILED, { model: null, usage: null, latency_ms: null, error_code: "no_api_key" });

  if (ai === "mock") {
    const failSwitch = allowDevSwitches() && req.headers.get("x-stepup-fail") === "1";
    try {
      const result = await createMockAnalyzer({ fail: () => failSwitch }).analyze(request);
      return Response.json({ result, meta: { model: "mock", usage: null, latency_ms: null, error_code: null } });
    } catch (e) {
      if (e instanceof NotExampleError) return fail(422, "not_example", e.message);
      return fail(503, "ai_unavailable", FAILED, { model: "mock", usage: null, latency_ms: null, error_code: "simulated" });
    }
  }

  try {
    const iapPackage = request.step === "w3" ? await iapPackageFor(request.caseId) : undefined;
    const { result, meta } = await analyzeWithClaude(request, { iapPackage });
    return Response.json({ result, meta }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof AnalysisFailure) return fail(503, "ai_unavailable", FAILED, e.meta);
    console.error(`[analyze] case=${request.caseId} step=${request.step} internal error`);
    return fail(503, "ai_unavailable", FAILED);
  }
}
