// POST /api/jobs/search (R4, PRD §13.7). 본문은 JobQuery만 받는다(.strict()) — 구직자 정보가 섞이지 않게 막는 장치(FR-7).
import type { NextRequest } from "next/server";
import { JobQuerySchema } from "@/lib/jobs/query";
import { JobsUnavailableError, searchJobkorea } from "@/lib/jobs/server/jobkorea";
import { errorResult, readJson, toResponse } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  try {
    const query = JobQuerySchema.parse(await readJson(req));
    return Response.json({ postings: await searchJobkorea(query) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof JobsUnavailableError) {
      return Response.json({ error: { code: e.code, message: e.message } }, { status: 503 });
    }
    console.error("[jobs] search failed");
    return toResponse(errorResult(e, "POST /api/jobs/search"));
  }
}
