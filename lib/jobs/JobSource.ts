import type { JobQuery, Posting } from "@/lib/domain/types";

/** 공고 출처 교체 지점. R1: mock, paste. R4: jobkorea. */
export interface JobSource {
  id: "mock" | "paste" | "jobkorea";
  available(): boolean;
  fetch(query: JobQuery | { raw: string } | { caseId: string }): Promise<Posting[]>;
}

export const JOB_SEARCH_UNAVAILABLE = "공고 검색을 쓸 수 없습니다. 공고 원문을 붙여넣어 주세요.";
