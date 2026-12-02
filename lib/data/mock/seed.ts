// 시드 데이터: 예제 사례 3건(C01·C02·C07), 후속조치, 취업 3건(FR-14 AC 표의 상태가 되도록 구성).
import { RETENTION_CHECKLIST } from "@/lib/config";
import { buildPackage, rejectionChecks } from "@/lib/domain/rules";
import { createReviews, milestoneDates } from "@/lib/domain/retention";
import { IapFieldsSchema } from "@/lib/domain/schemas";
import type {
  Actor, Application, CaseBundle, Check, CoreAnswer, EmploymentStore, Followup, Ledger, Milestone, RetentionReview,
} from "@/lib/domain/types";

const T = "2026-12-01T09:00:00.000+09:00";

function emptyBundle(id: string, by: Actor, isExample: boolean, created = T): CaseBundle {
  return {
    case: { id, current_step: "w1", summary: "", created_by: by, created_at: created, updated_at: created, is_example: isExample },
    ledger: { case_id: id, goal: "", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [], updated_at: created },
    inputs: [], analyses: [], checks: [], core_answers: [], coach_events: [], iap_versions: [], iap_work: null,
    postings: [], matches: [], applications: [], docs: [], questions: [], next_actions: [],
    drafts: { w1: "", w2: "", w3: "" }, pending_goal_change: null, closed_coach: [],
  };
}
export { emptyBundle };

function confirmed(caseId: string, qid: string, options: string[], by: Actor, at: string): CoreAnswer {
  return { id: `${caseId}:${qid}`, case_id: caseId, question_id: qid, options, status: "confirmed", source_quote: null, other_note: null, confirmed_by: by, confirmed_at: at, updated_at: at };
}

function seedC01(): CaseBundle {
  const b = emptyBundle("C01", "상담사A", true, "2026-08-18T10:00:00.000+09:00");
  b.case.summary = "면허 ≠ 실제 운전, 공고 근무지 불일치";
  return b;
}

function seedC02(): CaseBundle {
  const at = "2026-09-29T10:00:00.000+09:00";
  const b = emptyBundle("C02", "상담사B", true, "2026-09-22T10:00:00.000+09:00");
  b.case.summary = "희망직무 변경·같은 직무 반복 서류탈락";
  b.case.current_step = "w2";
  const ledger: Ledger = {
    ...b.ledger, goal: "사무보조", scope: "사무보조·문서관리",
    conds: [["급여", "월 230만원 이상", "필수"], ["근무시간", "평일 주간", "필수"], ["통근", "버스 편도 40분 이내", "합의"], ["고용형태", "정규직·계약직 무관", "협의"]],
    consent: "동의", updated_at: at,
  };
  const iap = IapFieldsSchema.parse({
    goal: "사무보조", scope: "사무보조·문서관리", career: "마트 계산원 3년(2020~2023): 계산, 고객 응대, 교환·환불 처리, 상품 진열.",
    region: "버스 편도 40분 이내", wage: "월 230만원 이상", hours: "평일 주간", employment_type: "정규직·계약직 무관",
    cond_flags: { wage: "필수", hours: "필수", employment_type: "협의" },
    support_needs: ["구직기술"], support_note: "자기소개서 작성", plan: "자기소개서 작성 후 사무보조 공고 지원",
  });
  b.ledger = ledger;
  b.iap_versions = [{ ...iap, id: "seed-iap-c02-1", case_id: "C02", version: 1, core_answers_snapshot: [], package: buildPackage(iap, ledger), created_by: "상담사B", created_at: at }];
  const apps: Application[] = [
    { id: "seed-app-c02-1", case_id: "C02", posting_id: null, job: "사무보조", result: "서류탈락", reason: "", at: "2026-10-02" },
    { id: "seed-app-c02-2", case_id: "C02", posting_id: null, job: "사무보조", result: "서류탈락", reason: "", at: "2026-10-13" },
    { id: "seed-app-c02-3", case_id: "C02", posting_id: null, job: "사무보조", result: "서류탈락", reason: "", at: "2026-10-21" },
  ];
  b.applications = apps;
  b.checks = rejectionChecks("C02", apps).map((r, i): Check => ({ ...r, id: `seed-chk-c02-${i}`, status: "open", note: "", updated_by: null, updated_at: at }));
  return b;
}

function seedC07(): CaseBundle {
  const at = "2026-05-06T11:00:00.000+09:00";
  const b = emptyBundle("C07", "상담사A", true, "2026-05-06T10:00:00.000+09:00");
  b.case.summary = "정상 사례(확인 필요·코칭 없음)";
  b.core_answers = [
    confirmed("C07", "Q01", ["즉시"], "상담사A", at),
    confirmed("C07", "Q02", ["명확함"], "상담사A", at),
    confirmed("C07", "Q03", ["충분함"], "상담사A", at),
    confirmed("C07", "Q04", ["일부 조정 가능"], "상담사A", at),
    confirmed("C07", "Q05", ["없음"], "상담사A", at),
    confirmed("C07", "Q06", ["즉시 지원 가능"], "상담사A", at),
  ];
  return b;
}

export function seedBundles(): CaseBundle[] {
  return [seedC01(), seedC02(), seedC07()];
}

export function seedFollowups(): Followup[] {
  return [
    { id: "seed-fu-1", case_id: "C01", ref_type: "posting", ref_id: "J01B", action: "J01B 실제 근무지 통근 시간·지원 의사 확인", owner: "상담사A", due_date: "2026-09-03", status: "done", result: "편도 40분, 지원 의사 있음", done_at: "2026-09-02T15:00:00.000+09:00", created_at: "2026-09-01T10:00:00.000+09:00" },
    { id: "seed-fu-2", case_id: "C02", ref_type: "case", ref_id: null, action: "직업선호도검사 결과지 회수", owner: "상담사B", due_date: "2026-11-28", status: "open", result: "", done_at: null, created_at: "2026-10-27T10:00:00.000+09:00" },
    { id: "seed-fu-3", case_id: "C02", ref_type: "retention", ref_id: "seed-rv-C02-week1", action: "1주 회차 재연락(연락 불가)", owner: "상담사B", due_date: "2026-11-29", status: "open", result: "", done_at: null, created_at: "2026-11-27T17:00:00.000+09:00" },
  ];
}

function okChecklist(m: Milestone) {
  const items = RETENTION_CHECKLIST.milestones.find((x) => x.id === m)!.items;
  return Object.fromEntries(items.map((it) => [it.id, { status: "이상 없음" as const, note: "", followup_id: null }]));
}

function done(r: RetentionReview, by: Actor, confirmedAt = r.due_date): RetentionReview {
  return {
    ...r, status: "completed", confirmed_at: confirmedAt, contact_method: "전화", employment_result: "재직 확인",
    checklist_json: okChecklist(r.milestone), note: "재직 중, 특이사항 없음", completed_at: `${confirmedAt}T16:00:00.000+09:00`,
    updated_by: by, updated_at: `${confirmedAt}T16:00:00.000+09:00`,
  };
}

export function seedEmployments(): EmploymentStore {
  const mk = (caseId: string, start: string, company: string, job: string, owner: Actor) => ({
    id: `seed-emp-${caseId}`, case_id: caseId, application_id: null, start_date: start, company_alias: company, job,
    route: "알선" as const, conditions: "", note: "", owner, status: "active" as const, end_date: null, end_reason: "",
    latest_verified_at: null as string | null, closed_at: null, created_at: `${start}T09:00:00.000+09:00`, updated_at: T,
  });
  const ids = (caseId: string) => (m: Milestone) => `seed-rv-${caseId}-${m}`;
  const reviewsFor = (caseId: string, start: string) => {
    const order: Milestone[] = ["week1", "m1", "m2", "m3", "m4", "m5", "m6"];
    let i = 0;
    return createReviews(`seed-emp-${caseId}`, start, [], T, () => ids(caseId)(order[i++]));
  };

  // C01: 2026-09-15 입사, 1주·1개월·2개월 완료(3/7), 다음 3개월 2026-12-15
  const e1 = mk("C01", "2026-09-15", "가상유통(주)", "물류사무·재고관리", "상담사A");
  const r1 = reviewsFor("C01", "2026-09-15").map((r) => (["week1", "m1"].includes(r.milestone) ? done(r, "상담사A") : r.milestone === "m2" ? done(r, "상담사A", "2026-11-16") : r));
  e1.latest_verified_at = "2026-11-16";

  // C02: 2026-11-20 입사, 1주 회차 연락 불가(기한 초과)
  const e2 = mk("C02", "2026-11-20", "가상콜센터(주)", "고객상담원", "상담사B");
  const r2 = reviewsFor("C02", "2026-11-20").map((r) =>
    r.milestone === "week1" ? { ...r, status: "unreachable" as const, contact_method: "전화" as const, employment_result: "확인 불가" as const, note: "부재·응답 없음", updated_by: "상담사B" as Actor, updated_at: "2026-11-27T17:00:00.000+09:00" } : r);

  // C07: 2026-06-02 입사, 1주~5개월 완료(6/7), 6개월 회차 2026-12-02 (오늘)
  const e3 = mk("C07", "2026-06-02", "가상세무회계(주)", "회계사무원", "상담사A");
  const r3 = reviewsFor("C07", "2026-06-02").map((r) => (r.milestone === "m6" ? r : done(r, "상담사A")));
  e3.latest_verified_at = milestoneDates("2026-06-02").m5;

  return {
    employments: [e1, e2, e3],
    reviews: [...r1, ...r2, ...r3],
    contacts: [
      { id: "seed-ct-1", review_id: "seed-rv-C02-week1", contacted_at: "2026-11-27", method: "전화", result: "연락 불가", note: "부재·응답 없음", actor: "상담사B", created_at: "2026-11-27T17:00:00.000+09:00" },
    ],
  };
}
