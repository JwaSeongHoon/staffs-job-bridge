import "server-only";
// Claude API 분석(R3, PRD §13.6). Route Handler(/api/analyze)에서만 부른다. 키는 서버 환경변수에만 있다.
// 순서: 프롬프트 조립 → 스트리밍 호출 → stop_reason 확인 → JSON 추출·Zod 검사(어긋나면 한 번만 다시 요청) → 후처리.
// 구조화 출력(output_config.format)은 이 스키마에서 "compiled grammar is too large"(400)로 거부되어 쓰지 않는다
// (2026-12-02 확인). 출력 형식은 system 끝에 JSON Schema로 주고 Zod로 검사한다(기획서 9.3).
// 로그에는 원문·응답 본문을 남기지 않는다. 사례 ID·단계·모델·토큰·지연·결과 상태만 남긴다.
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { CORE_QUESTIONS } from "@/lib/config";
import { loadConfig } from "@/lib/config/server";
import type { AnalysisResult, AnalyzeRequest } from "@/lib/domain/types";
import { serverEnv } from "@/lib/server/env";
import { buildSystemPrompt, buildUserMessage, postProcess, type PromptParts } from "./analyze-core";
import { fromModelOutput, ModelOutputSchema } from "./output-schema";

export interface AnalysisMetaOut {
  model: string | null;
  usage: Record<string, number> | null;
  latency_ms: number | null;
  error_code: string | null;
}

/** 분석 실패: 결과를 만들지 않는다. 원인 코드와 호출 기록만 */
export class AnalysisFailure extends Error {
  constructor(readonly code: string, readonly meta: AnalysisMetaOut) {
    super(code);
  }
}

let parts: PromptParts | null = null;
function promptParts(): PromptParts {
  if (parts) return parts;
  const dir = path.join(process.cwd(), "lib", "ai", "prompts");
  const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
  const cfg = loadConfig();
  // 출력 형식(바뀌지 않으므로 캐시 대상인 system에 넣는다)
  const format = `## 출력 형식
설명이나 코드 블록 없이 JSON 객체 하나만 출력한다. 아래 JSON Schema를 지킨다. 모든 필드를 넣고, 없으면 빈 배열·빈 문자열로 둔다.
${JSON.stringify(z.toJSONSchema(ModelOutputSchema, { io: "input" }))}`;
  parts = {
    rules: `${read("system.md").trim()}

${format}`,
    steps: { w1: read("w1.md"), w2: read("w2.md"), w3: read("w3.md") },
    coachCards: cfg.coachCards,
    competencies: cfg.competencies,
    coreQuestions: CORE_QUESTIONS.questions,
  };
  return parts;
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // SDK가 429·5xx·연결 오류를 자동으로 다시 시도한다(maxRetries 2). timeout은 밀리초
  client ??= new Anthropic({ apiKey: serverEnv.anthropicKey(), timeout: 50_000, maxRetries: 2 });
  return client;
}

function errorCode(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "auth";
  if (e instanceof Anthropic.PermissionDeniedError) return "permission";
  if (e instanceof Anthropic.RateLimitError) return "rate_limited";
  if (e instanceof Anthropic.BadRequestError) return "bad_request";
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (e instanceof Anthropic.APIConnectionError) return "network";
  if (e instanceof Anthropic.APIError) return `api_${e.status ?? "unknown"}`;
  return "internal";
}

/** 응답 텍스트에서 JSON 객체 부분만(코드 블록·앞뒤 설명 제거) */
export function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

export async function analyzeWithClaude(req: AnalyzeRequest, opts: { iapPackage?: unknown } = {}): Promise<{ result: AnalysisResult; meta: AnalysisMetaOut }> {
  const model = serverEnv.anthropicModel();
  const system = buildSystemPrompt(promptParts(), req.step);
  const user = buildUserMessage(req, opts);
  const started = Date.now();
  const usage: Record<string, number> = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, attempts: 0 };
  const meta = (code: string | null, servedBy = model): AnalysisMetaOut => ({ model: servedBy, usage, latency_ms: Date.now() - started, error_code: code });
  const log = (status: string, servedBy = model) =>
    console.info(`[analyze] case=${req.caseId} step=${req.step} model=${servedBy} status=${status} attempts=${usage.attempts} in=${usage.input_tokens} out=${usage.output_tokens} cache_read=${usage.cache_read_input_tokens} cache_write=${usage.cache_creation_input_tokens} ms=${Date.now() - started}`);

  // 형식이 어긋나면 한 번만 다시 요청한다(기획서 9.3)
  for (let attempt = 1; attempt <= 2; attempt++) {
    usage.attempts = attempt;
    let message: Anthropic.Beta.BetaMessage;
    try {
      const stream = getClient().beta.messages.stream({
        model,
        max_tokens: 16000,
        // 안전 분류기가 거절하면 서버 쪽에서 대체 모델로 다시 실행한다
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // 사고는 적응형(기본값). effort는 medium에서 시작해 T1~T10 결과로 조정
        output_config: { effort: "medium" },
        // 바뀌지 않는 system 끝에 캐시 지점(기획서 9.4)
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: user }],
      });
      message = await stream.finalMessage();
    } catch (e) {
      const code = errorCode(e);
      log(`failed:${code}`);
      throw new AnalysisFailure(code, meta(code));
    }

    const u = message.usage;
    usage.input_tokens += u.input_tokens ?? 0;
    usage.output_tokens += u.output_tokens ?? 0;
    usage.cache_read_input_tokens += u.cache_read_input_tokens ?? 0;
    usage.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0;
    const servedBy = message.model ?? model;

    // max_tokens·refusal 등은 다시 요청하지 않고 실패
    if (message.stop_reason !== "end_turn") {
      const code = message.stop_reason === "refusal" ? "refusal" : `stop_${message.stop_reason ?? "unknown"}`;
      log(`failed:${code}`, servedBy);
      throw new AnalysisFailure(code, meta(code, servedBy));
    }

    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let parsed: AnalysisResult | null = null;
    try {
      const out = ModelOutputSchema.safeParse(JSON.parse(extractJson(text)));
      if (out.success) parsed = fromModelOutput(out.data);
    } catch {
      parsed = null;
    }
    if (!parsed) {
      log(`invalid_output(attempt ${attempt})`, servedBy);
      if (attempt === 2) throw new AnalysisFailure("invalid_output", meta("invalid_output", servedBy));
      continue;
    }

    const result = postProcess(parsed, req.body, CORE_QUESTIONS.questions);
    log("done", servedBy);
    return { result, meta: meta(null, servedBy) };
  }
  throw new AnalysisFailure("invalid_output", meta("invalid_output"));
}
