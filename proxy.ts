// 접근 쿠키 확인(PRD §13.2). Next.js 16에서 middleware는 proxy로 이름이 바뀌었다(Node 런타임 기본).
// 쿠키가 없으면 화면은 /access로 보내고, API는 401 access_required로 막는다.
import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, accessRequired, verifyToken } from "@/lib/server/access";

export function proxy(req: NextRequest) {
  if (!accessRequired()) return NextResponse.next();
  const token = req.cookies.get(ACCESS_COOKIE)?.value;
  if (verifyToken(token, process.env.APP_ACCESS_CODE ?? "")) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "access_required", message: "접근 코드를 입력해야 합니다." } },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  const url = req.nextUrl.clone();
  url.pathname = "/access";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Next 내부 경로(_next/*: 정적 파일·이미지·개발 서버 HMR 웹소켓 등)·접근 화면·접근 API는 제외.
  // _next/webpack-hmr까지 proxy를 거치면 개발 서버에서 HMR 연결이 끊겨 페이지가 계속 새로고침된다.
  matcher: ["/((?!_next/|favicon.ico|icon.svg|access$|api/access$).*)"],
};
