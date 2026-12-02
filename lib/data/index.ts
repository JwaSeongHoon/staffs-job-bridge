import type { AnalysisSource } from "@/lib/ai/AnalysisSource";
import { createMockAnalyzer } from "@/lib/ai/mock-analyzer";
import type { DataSource } from "./DataSource";
import { MockSource } from "./mock-source";

/** 구현체 선택: NEXT_PUBLIC_DATA_MODE=mock|api 하나로 정한다(R1은 mock만 존재). */
export const DATA_MODE: "mock" | "api" = process.env.NEXT_PUBLIC_DATA_MODE === "api" ? "api" : "mock";

let ds: DataSource | null = null;
export function getDataSource(): DataSource {
  if (!ds) {
    if (DATA_MODE === "api") throw new Error("api DataSource는 R2(Supabase)에서 연결합니다. NEXT_PUBLIC_DATA_MODE=mock으로 실행하세요.");
    ds = new MockSource();
  }
  return ds;
}

let an: AnalysisSource | null = null;
export function getAnalysisSource(): AnalysisSource {
  if (!an) {
    an = createMockAnalyzer({
      // 개발자 스위치 ?fail=1 → 실패 시뮬레이션(T8)
      fail: () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fail") === "1",
    });
  }
  return an;
}
