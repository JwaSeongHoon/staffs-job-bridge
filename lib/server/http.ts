// Route Handler 공통 규칙(PRD §13.3): JSON 응답, 오류는 { error: { code, message } }, 내부 오류 내용은 보내지 않는다.
// server-only를 넣지 않는다(가짜 저장소로 단위 시험하기 위해). 비밀 값을 다루지 않는다.
import { ZodError } from "zod";
import { ConflictError, StorageError, ValidationError } from "@/lib/data/errors";
import { isValidYmd, todayKST } from "@/lib/dates";
import { ActorSchema } from "@/lib/domain/schemas";
import type { Actor } from "@/lib/domain/types";

export interface ApiResult {
  status: number;
  body: unknown;
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export const MAX_BODY_BYTES = 2_000_000;

export function ok(body: unknown = { ok: true }, status = 200): ApiResult {
  return { status, body };
}

export function errorResult(e: unknown, where = "api"): ApiResult {
  const err = (status: number, code: string, message: string): ApiResult => ({ status, body: { error: { code, message } } });
  if (e instanceof HttpError) return err(e.status, e.code, e.message);
  if (e instanceof ZodError) return err(400, "invalid_request", "요청 형식이 올바르지 않습니다.");
  if (e instanceof ValidationError) {
    const status = e.code === "pii_detected" ? 422 : e.code === "not_found" ? 404 : 400;
    return err(status, e.code, e.message);
  }
  if (e instanceof ConflictError) return err(409, "conflict", e.message);
  if (e instanceof StorageError) return err(503, "db_unavailable", e.message);
  // 원문·스택은 남기지 않는다. 오류 종류만
  console.error(`[${where}] internal error: ${e instanceof Error ? e.name : typeof e}`);
  return err(500, "internal", "저장하지 못했습니다. 다시 시도해 주세요.");
}

/** 행위자: 역할 스위치 값(x-stepup-actor). 신원을 증명하지 않으며 이력 표시용이다(§13.2) */
export function actorFrom(headers: Headers): Actor {
  const raw = headers.get("x-stepup-actor");
  const v = ActorSchema.safeParse(raw ? decodeURIComponent(raw) : "");
  if (!v.success) throw new HttpError(400, "invalid_request", "역할(행위자) 정보가 올바르지 않습니다.");
  return v.data;
}

/** 기준일: 개발 중에는 화면의 ?today= 고정을 따른다(x-stepup-today). 배포에서는 한국 날짜의 오늘 */
export function todayFrom(headers: Headers, allowOverride: boolean): string {
  const v = headers.get("x-stepup-today") ?? "";
  return allowOverride && isValidYmd(v) ? v : todayKST();
}

/** 요청 본문 읽기: 크기 제한 후 JSON 파싱 */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "invalid_request", "요청이 너무 큽니다.");
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_request", "요청 형식이 올바르지 않습니다.");
  }
}

export function toResponse(r: ApiResult): Response {
  return Response.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
}
