// 서버 환경변수(PRD §13.1). 키가 든 변수에는 NEXT_PUBLIC_를 붙이지 않는다.
// 시험에서 바꿀 수 있게 매번 process.env를 읽는다.

export type AiProvider = "mock" | "claude";

export const serverEnv = {
  dataMode: (): "mock" | "api" => (process.env.NEXT_PUBLIC_DATA_MODE === "api" ? "api" : "mock"),
  supabaseUrl: () => process.env.SUPABASE_URL?.trim() || "",
  supabaseSecretKey: () => process.env.SUPABASE_SECRET_KEY?.trim() || "",
  aiProvider: (): AiProvider => (process.env.AI_PROVIDER?.trim() === "mock" ? "mock" : "claude"),
  anthropicKey: () => process.env.ANTHROPIC_API_KEY?.trim() || "",
  anthropicModel: () => process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5",
  jobkoreaKey: () => process.env.JOBKOREA_API_KEY?.trim() || "",
  accessCode: () => process.env.APP_ACCESS_CODE ?? "",
  allowReset: () => process.env.ALLOW_RESET?.trim() === "true",
  isProduction: () => process.env.NODE_ENV === "production",
};

/** AI 상태: 헤더 배지 [AI 예제|AI 연결|AI 꺼짐] */
export function aiStatus(): "mock" | "claude" | "off" {
  if (serverEnv.aiProvider() === "mock") return "mock";
  return serverEnv.anthropicKey() ? "claude" : "off";
}

/**
 * 개발 스위치(?today=, ?fail=1)를 서버에서도 따를지. 배포(production)에서는 따르지 않는다.
 * 기준일 고정은 시연 데이터(사후관리 회차 등)가 특정 날짜를 전제로 하므로 개발 중 화면과 서버 규칙을 맞추기 위함이다.
 */
export function allowDevSwitches(): boolean {
  return !serverEnv.isProduction();
}
