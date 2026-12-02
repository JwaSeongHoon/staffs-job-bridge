// 서버 상태(GET /api/health)를 브라우저에서 한 번 읽어 둔다. mock 모드에서는 서버를 부르지 않는다.
export interface Health {
  db: boolean;
  ai: "mock" | "claude" | "off";
  jobs: boolean;
}

let value: Health | null = null;
let loading: Promise<Health | null> | null = null;

export function cachedHealth(): Health | null {
  return value;
}

export function loadHealth(): Promise<Health | null> {
  if (process.env.NEXT_PUBLIC_DATA_MODE !== "api" || typeof window === "undefined") return Promise.resolve(null);
  loading ??= fetch("/api/health", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Health>) : null))
    .catch(() => null)
    .then((h) => {
      value = h;
      if (!h) loading = null; // 실패하면 다음에 다시 시도
      return h;
    });
  return loading;
}
