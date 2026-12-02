// 서버 시작 시 설정 점검(PRD §13.2): 배포 환경(api 모드)에서 공유 접근 코드가 비어 있으면 시작하지 않는다.
export function register() {
  if (process.env.NEXT_PHASE === "phase-production-build") return; // 빌드 중에는 점검하지 않는다
  const api = process.env.NEXT_PUBLIC_DATA_MODE === "api";
  if (api && process.env.NODE_ENV === "production" && !process.env.APP_ACCESS_CODE) {
    throw new Error("APP_ACCESS_CODE가 비어 있습니다. api 모드 배포에서는 공유 접근 코드가 필요합니다(PRD §13.2).");
  }
}
