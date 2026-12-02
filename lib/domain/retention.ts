// 사후관리 날짜 계산과 상태 판단(순수 함수). 기준일(asOf)은 항상 인자로 받는다.
import { addDays, daysInMonth, diffDays, parseYmd, ymd } from "@/lib/dates";
import { MILESTONES } from "./schemas";
import type {
  Actor, ChecklistEntry, Employment, Milestone, RetentionChecklistFile, RetentionContact, RetentionReview,
} from "./types";

export const MILESTONE_LABEL: Record<Milestone, string> = {
  week1: "1주", m1: "1개월", m2: "2개월", m3: "3개월", m4: "4개월", m5: "5개월", m6: "6개월",
};
export const REVIEW_STATUS_LABEL: Record<RetentionReview["status"], string> = {
  scheduled: "예정", in_progress: "진행 중", unreachable: "연락 불가", completed: "완료", cancelled: "취소",
};

/** 입사일에 달력상 n개월. 해당 일이 없으면 그 달 말일. 항상 원래 입사일 기준(누적하지 않음). */
export function addMonthsClamped(start: string, n: number): string {
  const { y, m, d } = parseYmd(start);
  const idx = (m - 1) + n;
  const ny = y + Math.floor(idx / 12);
  const nm = (((idx % 12) + 12) % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function milestoneDates(start: string): Record<Milestone, string> {
  return {
    week1: addDays(start, 7),
    m1: addMonthsClamped(start, 1),
    m2: addMonthsClamped(start, 2),
    m3: addMonthsClamped(start, 3),
    m4: addMonthsClamped(start, 4),
    m5: addMonthsClamped(start, 5),
    m6: addMonthsClamped(start, 6),
  };
}

export interface Elapsed { months: number; days: number; totalDays: number }

/** months = 도래일 ≤ asOf인 가장 큰 n, days = 그 도래일부터, totalDays = 입사일 0일 기준 */
export function elapsed(start: string, asOf: string): Elapsed {
  const totalDays = diffDays(start, asOf);
  if (totalDays < 0) return { months: 0, days: 0, totalDays };
  let months = 0;
  while (addMonthsClamped(start, months + 1) <= asOf) months++;
  return { months, days: diffDays(addMonthsClamped(start, months), asOf), totalDays };
}

export function currentBand(start: string, asOf: string): string {
  const { months } = elapsed(start, asOf);
  return months < 6 ? `${months + 1}개월차` : "6개월 도래";
}

export function formatElapsed(e: Elapsed): string {
  return e.months === 0 ? `${e.days}일` : `${e.months}개월 ${e.days}일`;
}

const DONE: RetentionReview["status"][] = ["completed", "cancelled"];

export function isOverdue(review: Pick<RetentionReview, "status" | "due_date">, asOf: string): boolean {
  return !DONE.includes(review.status) && review.due_date < asOf;
}

export function nextDue<T extends Pick<RetentionReview, "status" | "due_date">>(reviews: T[]): T | null {
  const open = reviews.filter((r) => !DONE.includes(r.status));
  open.sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));
  return open[0] ?? null;
}

/** 등록 시 회차 생성. 이미 있는 (employment_id, milestone)은 만들지 않는다. */
export function createReviews(
  employmentId: string,
  start: string,
  existing: RetentionReview[],
  now: string,
  newId: () => string,
): RetentionReview[] {
  const dates = milestoneDates(start);
  const have = new Set(existing.filter((r) => r.employment_id === employmentId).map((r) => r.milestone));
  return MILESTONES.filter((m) => !have.has(m)).map((m) => ({
    id: newId(),
    employment_id: employmentId,
    milestone: m,
    due_date: dates[m],
    status: "scheduled" as const,
    confirmed_at: null,
    contact_method: null,
    employment_result: null,
    checklist_json: {},
    support_needed: false,
    note: "",
    completed_at: null,
    updated_by: null,
    updated_at: now,
  }));
}

/** 취업일 정정: 미완료·미취소 회차의 예정일만 다시 계산 */
export function recalcDueDates(reviews: RetentionReview[], newStart: string): RetentionReview[] {
  const dates = milestoneDates(newStart);
  return reviews.map((r) => (DONE.includes(r.status) ? r : { ...r, due_date: dates[r.milestone] }));
}

/** 퇴사: 미완료 회차는 취소(이력 보존) */
export function cancelOpenReviews(reviews: RetentionReview[], now: string, actor: Actor): RetentionReview[] {
  return reviews.map((r) =>
    DONE.includes(r.status) ? r : { ...r, status: "cancelled" as const, updated_at: now, updated_by: actor },
  );
}

export function checklistItems(def: RetentionChecklistFile, m: Milestone) {
  return def.milestones.find((x) => x.id === m)?.items ?? [];
}

export function entryOf(review: RetentionReview, itemId: string): ChecklistEntry {
  return review.checklist_json[itemId] ?? { status: "미확인", note: "", followup_id: null };
}

/** 완료 조건(FR-13): 미확인 항목 없음, 지원 필요는 사유+후속조치, 해당 없음은 사유, 근속 결과, 확인일 */
export function completionProblems(review: RetentionReview, def: RetentionChecklistFile): string[] {
  const problems: string[] = [];
  const items = checklistItems(def, review.milestone);
  const unchecked = items.filter((it) => entryOf(review, it.id).status === "미확인");
  if (unchecked.length) problems.push(`미확인 항목 ${unchecked.length}개`);
  for (const it of items) {
    const e = entryOf(review, it.id);
    if (e.status === "지원 필요" && (!e.note.trim() || !e.followup_id)) problems.push(`'${it.text}' 지원 필요: 사유와 후속조치(담당·기한) 필요`);
    if (e.status === "해당 없음" && !e.note.trim()) problems.push(`'${it.text}' 해당 없음: 사유 한 줄 필요`);
  }
  if (review.employment_result !== "재직 확인" && review.employment_result !== "퇴사 확인")
    problems.push("근속 확인 결과(재직 확인/퇴사 확인) 필요");
  if (!review.confirmed_at) problems.push("실제 연락·확인일 필요");
  return problems;
}

/** 6개월 관리완료 가능 여부: 도래일 이후 날짜로 6개월 회차 재직 확인이 완료돼 있어야 한다 */
export function canClose(emp: Employment, reviews: RetentionReview[]): boolean {
  if (emp.status !== "active") return false;
  const m6 = reviews.find((r) => r.employment_id === emp.id && r.milestone === "m6");
  if (!m6 || m6.status !== "completed" || m6.employment_result !== "재직 확인" || !m6.confirmed_at) return false;
  return m6.confirmed_at >= milestoneDates(emp.start_date).m6;
}

export interface RetentionRow {
  employment: Employment;
  reviews: RetentionReview[];
  contacts: RetentionContact[];
  elapsed: Elapsed;
  band: string;
  m6Date: string;
  next: RetentionReview | null;
  completedCount: number;
  overdue: boolean;
  dueToday: boolean;
  unreachable: boolean;
  supportNeeded: boolean;
  m6Unverified: boolean;
  closed: boolean;
  latestResult: RetentionReview["employment_result"];
  statusLabel: string;
}

export function buildRetentionRow(
  emp: Employment,
  allReviews: RetentionReview[],
  allContacts: RetentionContact[],
  asOf: string,
): RetentionRow {
  const reviews = allReviews
    .filter((r) => r.employment_id === emp.id)
    .sort((a, b) => MILESTONES.indexOf(a.milestone) - MILESTONES.indexOf(b.milestone));
  const ids = new Set(reviews.map((r) => r.id));
  const contacts = allContacts.filter((c) => ids.has(c.review_id));
  const basis = emp.status === "ended" && emp.end_date ? emp.end_date : asOf;
  const el = elapsed(emp.start_date, basis);
  const m6Date = milestoneDates(emp.start_date).m6;
  const active = emp.status === "active";
  const next = active ? nextDue(reviews) : null;
  const overdue = active && reviews.some((r) => isOverdue(r, asOf));
  const dueToday = active && reviews.some((r) => !DONE.includes(r.status) && r.due_date === asOf);
  const unreachable = active && reviews.some((r) => r.status === "unreachable");
  const supportNeeded =
    active && reviews.some((r) => r.status !== "cancelled" && (r.support_needed || Object.values(r.checklist_json).some((e) => e.status === "지원 필요")));
  const m6 = reviews.find((r) => r.milestone === "m6");
  const m6Unverified = active && asOf >= m6Date && !(m6?.status === "completed" && m6.employment_result === "재직 확인");
  const verified = reviews.filter((r) => r.employment_result && r.confirmed_at).sort((a, b) => (a.confirmed_at! < b.confirmed_at! ? 1 : -1));
  const latestResult = verified[0]?.employment_result ?? null;
  const closed = emp.status === "closed";

  let statusLabel: string;
  if (closed) statusLabel = "6개월 관리완료";
  else if (emp.status === "ended") statusLabel = "퇴사 확인";
  else if (overdue) statusLabel = unreachable ? "기한 초과·연락 불가" : "기한 초과";
  else if (dueToday) statusLabel = "오늘 관리·근속 확인 필요";
  else if (unreachable) statusLabel = "연락 불가";
  else statusLabel = latestResult ?? "확인 전";

  return {
    employment: emp, reviews, contacts, elapsed: el, band: emp.status === "active" ? currentBand(emp.start_date, asOf) : "-",
    m6Date, next, completedCount: reviews.filter((r) => r.status === "completed").length,
    overdue, dueToday, unreachable, supportNeeded, m6Unverified, closed, latestResult, statusLabel,
  };
}

/** 기본 정렬: 기한 초과 → 오늘 → 예정일 오름차순(다음 관리일 없음은 맨 뒤) */
export function sortRows(rows: RetentionRow[]): RetentionRow[] {
  const rank = (r: RetentionRow) => (r.overdue ? 0 : r.dueToday ? 1 : 2);
  return [...rows].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d) return d;
    const an = a.next?.due_date ?? "9999-99-99";
    const bn = b.next?.due_date ?? "9999-99-99";
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
}

/** 요약 카드: 모두 인원 수(한 사람은 카드마다 한 번만) */
export function summarizeRows(rows: RetentionRow[]) {
  const people = (pred: (r: RetentionRow) => boolean) => new Set(rows.filter(pred).map((r) => r.employment.case_id)).size;
  return {
    active: people((r) => r.employment.status === "active"),
    today: people((r) => r.dueToday),
    overdue: people((r) => r.overdue),
    support: people((r) => r.supportNeeded),
    m6Unverified: people((r) => r.m6Unverified),
    closed: people((r) => r.closed),
  };
}
