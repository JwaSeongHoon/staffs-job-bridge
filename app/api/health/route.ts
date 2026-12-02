// GET /api/health → { db, ai, jobs } (PRD §13.1). 헤더 배지와 [공고 검색] 활성 여부를 정한다.
import { pingDb } from "@/lib/server/db";
import { aiStatus } from "@/lib/server/env";
import { jobSearchAvailable } from "@/lib/jobs/server/jobkorea";

export async function GET() {
  return Response.json(
    { db: await pingDb(), ai: aiStatus(), jobs: jobSearchAvailable() },
    { headers: { "cache-control": "no-store" } },
  );
}
