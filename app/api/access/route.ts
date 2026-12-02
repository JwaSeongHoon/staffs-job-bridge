// POST /api/access { code } → 맞으면 서명된 httpOnly 쿠키를 12시간 발급(PRD §13.2)
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ACCESS_COOKIE, ACCESS_TTL_MS, accessRequired, codeMatches, issueToken } from "@/lib/server/access";
import { errorResult, readJson, toResponse } from "@/lib/server/http";

const Body = z.object({ code: z.string().max(200) }).strict();

export async function POST(req: NextRequest) {
  try {
    const { code } = Body.parse(await readJson(req));
    const expected = process.env.APP_ACCESS_CODE ?? "";
    if (!accessRequired()) return Response.json({ ok: true });
    if (!codeMatches(code, expected)) {
      return Response.json({ error: { code: "access_required", message: "접근 코드가 맞지 않습니다." } }, { status: 401 });
    }
    const res = Response.json({ ok: true });
    const secure = req.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production";
    res.headers.append(
      "set-cookie",
      `${ACCESS_COOKIE}=${issueToken(expected)}; Path=/; Max-Age=${ACCESS_TTL_MS / 1000}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
    return res;
  } catch (e) {
    return toResponse(errorResult(e, "POST /api/access"));
  }
}
