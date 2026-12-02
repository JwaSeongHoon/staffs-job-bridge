import type { JobQuery, Posting } from "@/lib/domain/types";
import { cachedHealth } from "@/lib/health";
import { JOB_SEARCH_UNAVAILABLE, type JobSource } from "./JobSource";

/**
 * 잡코리아 공고 검색(R4). 검색은 서버(/api/jobs/search)에서만 하고, 요청에는 JobQuery(직무 키워드·지역·임금 범위)만 넣는다.
 * 사용 가능 여부는 /api/health의 jobs 값으로 정한다(먼저 loadHealth()를 불러 둔다). mock 모드에서는 항상 사용 불가.
 */
export const jobkoreaSource: JobSource = {
  id: "jobkorea",
  available: () => cachedHealth()?.jobs === true,
  async fetch(query: JobQuery | { raw: string } | { caseId: string }): Promise<Posting[]> {
    if (!("keyword" in query) || !jobkoreaSource.available()) throw new Error(JOB_SEARCH_UNAVAILABLE);
    const { keyword, region, wageMin, wageMax } = query; // 다른 필드는 보내지 않는다
    const res = await fetch("/api/jobs/search", {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ keyword, region, wageMin, wageMax }),
    }).catch(() => null);
    if (!res?.ok) throw new Error(JOB_SEARCH_UNAVAILABLE);
    const json = (await res.json()) as { postings: Posting[] };
    return json.postings;
  },
};
