// 저장 API(R2) 진입점. 경로별 처리는 lib/server/router.ts(PRD §13.4 표)에 있다.
// /api/analyze, /api/jobs/search, /api/health, /api/access는 각자의 route.ts가 먼저 받는다.
import type { NextRequest } from "next/server";
import { SupabaseStore } from "@/lib/server/db";
import { allowDevSwitches, serverEnv } from "@/lib/server/env";
import { actorFrom, errorResult, readJson, todayFrom, toResponse } from "@/lib/server/http";
import { handleApi } from "@/lib/server/router";

async function handle(req: NextRequest, ctx: RouteContext<"/api/[...path]">): Promise<Response> {
  const { path } = await ctx.params;
  try {
    const body = req.method === "GET" ? undefined : await readJson(req);
    const result = await handleApi(
      { method: req.method, path, query: req.nextUrl.searchParams, body },
      {
        store: new SupabaseStore(),
        actor: actorFrom(req.headers),
        today: todayFrom(req.headers, allowDevSwitches()),
        allowReset: serverEnv.allowReset(),
      },
    );
    return toResponse(result);
  } catch (e) {
    return toResponse(errorResult(e, `${req.method} /api/${path[0] ?? ""}`));
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
