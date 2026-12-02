import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 실행 중에 fs로 읽는 파일(프롬프트·설정 CSV/JSON)을 서버 배포 묶음에 포함한다
  outputFileTracingIncludes: {
    "/api/analyze": ["./lib/ai/prompts/**/*", "./data/**/*"],
    "/*": ["./data/**/*"],
  },
};

export default nextConfig;
