import "server-only";
// 잡코리아 공고 검색(R4, PRD §13.7). 서버에서만 호출한다. 요청에는 JobQuery(직무 키워드·지역·임금 범위)만 넣는다.
//
// 잡코리아 API의 제공 여부·인증 방식·응답 형식·호출 한도는 아직 확정되지 않았다(PRD §12.2의 8번).
// 규격이 오면 ① searchJobkorea의 호출부, ② toPosting의 필드 대응을 채우고 ADAPTER_READY를 true로 바꾼다.
// 그 전까지는 키가 있어도 503 jobs_unavailable을 돌려주고 화면은 T11 문구를 보여 준다.
import type { JobQuery, Posting } from "@/lib/domain/types";
import { serverEnv } from "@/lib/server/env";

const ADAPTER_READY = false;
export const MAX_RESULTS = 20;

export class JobsUnavailableError extends Error {
  readonly code = "jobs_unavailable";
  constructor() {
    super("공고 검색을 쓸 수 없습니다. 공고 원문을 붙여넣어 주세요.");
  }
}

export function jobSearchAvailable(): boolean {
  return ADAPTER_READY && !!serverEnv.jobkoreaKey();
}

/** 잡코리아 응답 한 건 → Posting. 바꾸지 못한 필드는 빈 값으로 둔다(§13.7). 규격 확정 후 필드 대응을 채운다 */
export function toPosting(raw: Record<string, unknown>, fetchedAt: string): Posting {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const externalId = s(raw.id);
  return {
    id: `JK-${externalId}`, source: "jobkorea", external_id: externalId,
    title: s(raw.title), company: s(raw.company), body: s(raw.body),
    region_title: s(raw.region), region_actual: "", wage: s(raw.wage), hours: "", employment_type: s(raw.employment_type),
    required: [], preferred: [], deadline: s(raw.deadline), fetched_at: fetchedAt,
  };
}

export async function searchJobkorea(_query: JobQuery): Promise<Posting[]> {
  if (!jobSearchAvailable()) throw new JobsUnavailableError();
  // 규격 확정 후 구현: fetch(잡코리아 URL, { headers: 인증 }) → 결과 최대 MAX_RESULTS건 → toPosting
  throw new JobsUnavailableError();
}
