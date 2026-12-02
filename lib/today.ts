import { isValidYmd, todayKST } from "./dates";

const KEY = "stepup:v1:today-override";

/**
 * 브라우저 기준일. `?today=YYYY-MM-DD`로 고정하면 이 탭(sessionStorage)에서 화면을 옮겨도 유지된다.
 * `?today=` (빈 값)으로 고정을 푼다. 서버·시험에서는 한국 날짜의 오늘.
 */
export function getToday(): string {
  if (typeof window === "undefined") return todayKST();
  const q = new URLSearchParams(window.location.search);
  if (q.has("today")) {
    const v = q.get("today") ?? "";
    if (isValidYmd(v)) sessionStorage.setItem(KEY, v);
    else sessionStorage.removeItem(KEY);
  }
  const saved = sessionStorage.getItem(KEY);
  return saved && isValidYmd(saved) ? saved : todayKST();
}
