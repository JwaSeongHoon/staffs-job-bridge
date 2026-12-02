// 공유 접근 코드(PRD §13.2). 로그인 대신 최소한의 잠금: 서버 전용 키가 RLS를 우회하므로 API를 열어 두지 않는다.
// 쿠키 값 = "{만료 시각(ms)}.{HMAC-SHA256}". 서명 키는 접근 코드에서 만들므로 코드를 바꾸면 기존 쿠키가 모두 무효가 된다.
// proxy.ts에서도 쓰므로 server-only를 넣지 않는다(Node 런타임).
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ACCESS_COOKIE = "stepup_access";
export const ACCESS_TTL_MS = 12 * 60 * 60 * 1000;

function key(code: string): Buffer {
  return createHash("sha256").update(`stepup-access:${code}`).digest();
}
function sign(exp: string, code: string): string {
  return createHmac("sha256", key(code)).update(exp).digest("base64url");
}
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function issueToken(code: string, now = Date.now()): string {
  const exp = String(now + ACCESS_TTL_MS);
  return `${exp}.${sign(exp, code)}`;
}

export function verifyToken(token: string | undefined, code: string, now = Date.now()): boolean {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  return safeEqual(sig, sign(exp, code));
}

/** 입력한 코드가 맞는지(길이를 드러내지 않도록 해시끼리 비교) */
export function codeMatches(input: string, code: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest("hex");
  return !!code && safeEqual(h(input), h(code));
}

/**
 * 검사를 할지: 코드가 있으면 항상. 코드가 비어 있으면 건너뛴다(mock 모드·로컬 next dev).
 * 배포(api 모드 + production)에서 비어 있으면 instrumentation.ts가 시작 시 오류를 낸다.
 */
export function accessRequired(): boolean {
  return !!process.env.APP_ACCESS_CODE;
}
