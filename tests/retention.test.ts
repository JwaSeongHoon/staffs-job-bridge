import { describe, expect, it } from "vitest";
import {
  addMonthsClamped, buildRetentionRow, canClose, cancelOpenReviews, completionProblems, createReviews,
  currentBand, elapsed, formatElapsed, isOverdue, milestoneDates, nextDue, recalcDueDates, sortRows, summarizeRows,
} from "@/lib/domain/retention";
import { RETENTION_CHECKLIST } from "@/lib/config";
import type { Employment, RetentionReview } from "@/lib/domain/types";

let n = 0;
const id = () => `id${++n}`;
const NOW = "2026-12-02T00:00:00.000Z";
const emp = (over: Partial<Employment> = {}): Employment => ({
  id: "E1", case_id: "C01", application_id: null, start_date: "2026-09-15", company_alias: "가상유통", job: "재고관리",
  route: "알선", conditions: "", note: "", owner: "상담사A", status: "active", end_date: null, end_reason: "",
  latest_verified_at: null, closed_at: null, created_at: NOW, updated_at: NOW, ...over,
});

describe("§7.1 날짜 계산 고정값", () => {
  it("2026-09-15 입사, 기준일 2026-12-02 → 2개월 17일, 78일, 3개월차, 6개월 도래 2027-03-15 (FR-12 AC, T14)", () => {
    const e = elapsed("2026-09-15", "2026-12-02");
    expect(e).toEqual({ months: 2, days: 17, totalDays: 78 });
    expect(formatElapsed(e)).toBe("2개월 17일");
    expect(currentBand("2026-09-15", "2026-12-02")).toBe("3개월차");
    expect(milestoneDates("2026-09-15").m6).toBe("2027-03-15");
  });
  it("말일 처리: 2026-01-31 → m1 02-28, m2 03-31, m3 04-30 (T15)", () => {
    const d = milestoneDates("2026-01-31");
    expect([d.m1, d.m2, d.m3]).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClamped("2026-11-30", 3)).toBe("2027-02-28");
  });
  it("2026-06-02 입사, 2026-12-02 → 6개월 0일, 6개월 도래", () => {
    expect(formatElapsed(elapsed("2026-06-02", "2026-12-02"))).toBe("6개월 0일");
    expect(currentBand("2026-06-02", "2026-12-02")).toBe("6개월 도래");
  });
  it("2026-11-20 입사, 2026-12-02 → 0개월 12일, 1개월차, week1 2026-11-27 기한 초과", () => {
    expect(elapsed("2026-11-20", "2026-12-02")).toMatchObject({ months: 0, days: 12 });
    expect(currentBand("2026-11-20", "2026-12-02")).toBe("1개월차");
    const w1 = milestoneDates("2026-11-20").week1;
    expect(w1).toBe("2026-11-27");
    expect(isOverdue({ status: "scheduled", due_date: w1 }, "2026-12-02")).toBe(true);
  });
  it("도래일 당일은 기한 초과가 아니다, 입사일은 0일, 완료·취소는 기한 초과 아님", () => {
    expect(isOverdue({ status: "scheduled", due_date: "2026-12-02" }, "2026-12-02")).toBe(false);
    expect(elapsed("2026-12-02", "2026-12-02").totalDays).toBe(0);
    expect(isOverdue({ status: "completed", due_date: "2026-01-01" }, "2026-12-02")).toBe(false);
    expect(isOverdue({ status: "cancelled", due_date: "2026-01-01" }, "2026-12-02")).toBe(false);
  });
});

describe("회차 생성·정정·퇴사 (T14, T18)", () => {
  it("7개 회차, 중복 생성 없음", () => {
    const first = createReviews("E1", "2026-09-15", [], NOW, id);
    expect(first.map((r) => r.milestone)).toEqual(["week1", "m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(createReviews("E1", "2026-09-15", first, NOW, id)).toHaveLength(0);
  });
  it("취업일 정정: 완료 회차는 그대로, 미완료만 재계산", () => {
    const rs = createReviews("E1", "2026-09-15", [], NOW, id);
    rs[0] = { ...rs[0], status: "completed" };
    const out = recalcDueDates(rs, "2026-09-20");
    expect(out[0].due_date).toBe("2026-09-22");
    expect(out[1].due_date).toBe("2026-10-20");
  });
  it("퇴사: 미완료 회차 취소, 경과기간은 퇴사일 기준", () => {
    const rs = createReviews("E1", "2026-09-15", [], NOW, id);
    rs[0] = { ...rs[0], status: "completed" };
    const out = cancelOpenReviews(rs, NOW, "상담사A");
    expect(out.filter((r) => r.status === "cancelled")).toHaveLength(6);
    const row = buildRetentionRow(emp({ status: "ended", end_date: "2026-10-15" }), out, [], "2026-12-02");
    expect(formatElapsed(row.elapsed)).toBe("1개월 0일");
    expect(row.next).toBeNull();
    expect(row.statusLabel).toBe("퇴사 확인");
  });
  it("nextDue: 가장 이른 미완료·미취소", () => {
    const rs = createReviews("E1", "2026-09-15", [], NOW, id).map((r, i) => (i < 3 ? { ...r, status: "completed" as const } : r));
    expect(nextDue(rs)?.milestone).toBe("m3");
  });
});

describe("완료 조건·종결 (T16, T17)", () => {
  const base = (): RetentionReview => createReviews("E1", "2026-06-02", [], NOW, id)[1];
  it("미확인 항목·근속 결과·확인일이 없으면 완료 불가", () => {
    const p = completionProblems(base(), RETENTION_CHECKLIST).join(" ");
    expect(p).toMatch(/미확인 항목 5개/);
    expect(p).toMatch(/근속 확인 결과/);
    expect(p).toMatch(/확인일/);
  });
  it("지원 필요는 사유+후속조치, 해당 없음은 사유 필요", () => {
    const r = base();
    const items = RETENTION_CHECKLIST.milestones[1].items;
    r.checklist_json = Object.fromEntries(items.map((it) => [it.id, { status: "이상 없음" as const, note: "", followup_id: null }]));
    r.checklist_json.quit = { status: "지원 필요", note: "", followup_id: null };
    r.checklist_json.promise = { status: "해당 없음", note: "", followup_id: null };
    r.employment_result = "재직 확인";
    r.confirmed_at = "2026-07-03";
    expect(completionProblems(r, RETENTION_CHECKLIST)).toHaveLength(2);
    r.checklist_json.quit = { status: "지원 필요", note: "급여 지연", followup_id: "F1" };
    r.checklist_json.promise = { status: "해당 없음", note: "약속사항 없음", followup_id: null };
    expect(completionProblems(r, RETENTION_CHECKLIST)).toEqual([]);
  });
  it("확인 불가(연락 실패)로는 완료 불가 — 퇴사로 보지 않음", () => {
    const r = base();
    r.employment_result = "확인 불가";
    r.confirmed_at = "2026-07-03";
    expect(completionProblems(r, RETENTION_CHECKLIST).join()).toMatch(/근속 확인 결과/);
  });
  it("6개월 도래만으로는 종결 불가, 도래일 이후 재직 확인 완료 시 가능", () => {
    const e = emp({ start_date: "2026-06-02" });
    const rs = createReviews("E1", "2026-06-02", [], NOW, id);
    expect(canClose(e, rs)).toBe(false);
    const m6 = rs.find((r) => r.milestone === "m6")!;
    Object.assign(m6, { status: "completed", employment_result: "재직 확인", confirmed_at: "2026-12-01" });
    expect(canClose(e, rs)).toBe(false);
    m6.confirmed_at = "2026-12-02";
    expect(canClose(e, rs)).toBe(true);
  });
});

describe("현황 행·요약 (FR-14)", () => {
  it("정렬: 기한 초과 → 오늘 → 예정일, 요약은 인원 수", () => {
    const e1 = emp({ id: "A", case_id: "C01", start_date: "2026-09-15" });
    const e2 = emp({ id: "B", case_id: "C02", start_date: "2026-11-20" });
    const e3 = emp({ id: "C", case_id: "C07", start_date: "2026-06-02" });
    const rs = [
      ...createReviews("A", "2026-09-15", [], NOW, id).map((r, i) => (i < 3 ? { ...r, status: "completed" as const, employment_result: "재직 확인" as const, confirmed_at: "2026-11-15" } : r)),
      ...createReviews("B", "2026-11-20", [], NOW, id).map((r, i) => (i === 0 ? { ...r, status: "unreachable" as const } : r)),
      ...createReviews("C", "2026-06-02", [], NOW, id).map((r, i) => (i < 6 ? { ...r, status: "completed" as const } : r)),
    ];
    const rows = sortRows([e1, e2, e3].map((e) => buildRetentionRow(e, rs, [], "2026-12-02")));
    expect(rows.map((r) => r.employment.case_id)).toEqual(["C02", "C07", "C01"]);
    expect(rows.map((r) => r.statusLabel)).toEqual(["기한 초과·연락 불가", "오늘 관리·근속 확인 필요", "재직 확인"]);
    expect(rows.map((r) => r.completedCount)).toEqual([0, 6, 3]);
    expect(rows.map((r) => r.next?.due_date)).toEqual(["2026-11-27", "2026-12-02", "2026-12-15"]);
    expect(summarizeRows(rows)).toMatchObject({ active: 3, overdue: 1, today: 1, m6Unverified: 1, closed: 0 });
  });
});
