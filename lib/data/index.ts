import { createApiAnalyzer } from "@/lib/ai/api-analyzer";
import type { AnalysisSource } from "@/lib/ai/AnalysisSource";
import { createMockAnalyzer } from "@/lib/ai/mock-analyzer";
import { ApiSource } from "./api-source";
import type { DataSource } from "./DataSource";
import { MockSource } from "./mock-source";

/**
 * 구현체 선택: NEXT_PUBLIC_DATA_MODE=mock|api 하나로 정한다(PRD §1.3).
 * - mock: localStorage + 브라우저 목 분석기(서버를 쓰지 않는다)
 * - api: 서버 API(/api/**) — 저장은 Supabase, 분석은 서버의 AI_PROVIDER(mock|claude)
 */
export const DATA_MODE: "mock" | "api" = process.env.NEXT_PUBLIC_DATA_MODE === "api" ? "api" : "mock";

let ds: DataSource | null = null;
export function getDataSource(): DataSource {
  ds ??= DATA_MODE === "api" ? new ApiSource() : new MockSource();
  return ds;
}

// 개발자 스위치 ?fail=1 → 실패 시뮬레이션(T8). api 모드에서는 서버가 개발 환경일 때만 따른다.
const failSwitch = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fail") === "1";

let an: AnalysisSource | null = null;
export function getAnalysisSource(): AnalysisSource {
  an ??= DATA_MODE === "api" ? createApiAnalyzer({ fail: failSwitch }) : createMockAnalyzer({ fail: failSwitch });
  return an;
}
