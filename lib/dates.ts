// 날짜는 'YYYY-MM-DD' 문자열(Asia/Seoul 달력일)로 다룬다. 시·분·시간대 연산은 쓰지 않는다.

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseYmd(s: string): { y: number; m: number; d: number } {
  const m = RE.exec(s);
  if (!m) throw new Error(`잘못된 날짜: ${s}`);
  return { y: +m[1], m: +m[2], d: +m[3] };
}

export function isValidYmd(s: string): boolean {
  const m = RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function ymd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 달력일 → 일련 일수(UTC 자정 기준, 시간대 영향 없음) */
export function toDayNumber(s: string): number {
  const { y, m, d } = parseYmd(s);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function fromDayNumber(n: number): string {
  const dt = new Date(n * 86400000);
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(s: string, n: number): string {
  return fromDayNumber(toDayNumber(s) + n);
}

export function diffDays(from: string, to: string): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** 한국 날짜의 오늘 */
export function todayKST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts; // en-CA → YYYY-MM-DD
}

/** 기준일: 개발·시연용 `?today=YYYY-MM-DD` 고정 지원 [PRD 결정] */
export function resolveToday(search: string | null | undefined, now: Date = new Date()): string {
  const q = new URLSearchParams(search ?? "").get("today");
  return q && isValidYmd(q) ? q : todayKST(now);
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** ISO 시각 → 한국 날짜 */
export function isoToKstDate(iso: string): string {
  return todayKST(new Date(iso));
}
