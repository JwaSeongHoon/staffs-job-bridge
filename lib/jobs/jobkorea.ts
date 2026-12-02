import type { JobQuery } from "@/lib/domain/types";
import { JOB_SEARCH_UNAVAILABLE, type JobSource } from "./JobSource";

/**
 * R4 자리. 검색은 서버(Route Handler)에서만 하고, 요청에는 JobQuery(직무 키워드·지역·임금 범위)만 넣는다.
 * R1에서는 항상 사용 불가.
 */
export const jobkoreaSource: JobSource = {
  id: "jobkorea",
  available: () => false,
  async fetch(_query: JobQuery | { raw: string } | { caseId: string }) {
    throw new Error(JOB_SEARCH_UNAVAILABLE);
  },
};
