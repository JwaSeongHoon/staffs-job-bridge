import { describe, expect, it } from "vitest";
import {
  applySafetyRule, buildPackage, consistencyChecks, detectKinds, ensureGoalPrefix, followupStats, GOAL_PREFIX,
  iapDiff, mergeAiChecks, mergeRuleChecks, prefillIap, promoteLedger, rejectionChecks, repeatedRejections,
  scopeConflicts, verifyQuote,
} from "@/lib/domain/rules";
import { IapFieldsSchema } from "@/lib/domain/schemas";
import type { Application, Check, Ledger } from "@/lib/domain/types";

const NOW = "2026-12-02T00:00:00.000Z";
let n = 0;
const id = () => `k${++n}`;
const ledger = (over: Partial<Ledger> = {}): Ledger => ({ case_id: "C01", goal: "", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [], updated_at: NOW, ...over });

describe("근거 대조·칩", () => {
  it("verifyQuote: 원문에 있는 문장만 참", () => {
    const src = "- 자격: 1종 대형면허 보유.\n실제 운전 가능 여부: 불가(대형차 운전 경력 없음)";
    expect(verifyQuote("실제 운전 가능 여부: 불가(대형차 운전 경력 없음)", src)).toBe(true);
    expect(verifyQuote("희망임금 300만원", src)).toBe(false);
    expect(verifyQuote("", src)).toBe(false);
  });
  it("detectKinds", () => {
    expect(detectKinds("[상담 메모]\n...\n[공고 J01A] a\n[공고 J01B] b")).toEqual(["상담 메모", "공고 2건"]);
    expect(detectKinds("아무 형식 없는 메모")).toEqual(["상담 메모"]);
    expect(detectKinds("  ")).toEqual([]);
  });
});

describe("FR-5 모순 점검: 제외 업무 ↔ 범위", () => {
  it("'운전·배송 비희망'인데 범위에 배송 → 모순", () => {
    expect(scopeConflicts("재고관리·물류사무·배송", ["운전·배송"])).toEqual(["배송"]);
  });
  it("'(운전 제외)'처럼 제외를 밝힌 괄호는 모순이 아님", () => {
    expect(scopeConflicts("재고관리·물류사무·자재관리(운전 제외)", ["운전·배송"])).toEqual([]);
  });
});

describe("T7 같은 직무 서류탈락 반복", () => {
  const apps = (k: number, job = "사무보조"): Application[] =>
    Array.from({ length: k }, (_, i) => ({ id: `a${i}`, case_id: "C02", posting_id: null, job, result: "서류탈락", reason: "", at: "2026-10-01" }));
  it("3회 이상이면 P1 확인 필요", () => {
    expect(repeatedRejections(apps(2))).toEqual([]);
    expect(repeatedRejections(apps(3))).toEqual([{ job: "사무보조", count: 3 }]);
    expect(rejectionChecks("C02", apps(3))[0]).toMatchObject({ priority: "P1", step: "w3" });
  });
  it("다른 직무나 면접탈락은 세지 않음", () => {
    const mixed = [...apps(2), ...apps(1, "고객상담"), { ...apps(1)[0], result: "면접탈락" as const }];
    expect(repeatedRejections(mixed)).toEqual([]);
  });
});

describe("FR-8 후보표 안전 규칙", () => {
  const cands = [{ job: "J07A 회계사무원", iap: "일치" as const, state: "추천 후보" as const, basis: "b", reason: "r" }];
  it("연결된 P0가 open·hold면 조건부로 내림", () => {
    const checks: Pick<Check, "priority" | "status" | "posting_id" | "title">[] = [{ priority: "P0", status: "hold", posting_id: "J07A", title: "통근 확인" }];
    const out = applySafetyRule(cands, checks);
    expect(out[0].state).toBe("조건부");
    expect(out[0].downgraded).toBe(true);
    expect(out[0].reason).toContain("통근 확인");
  });
  it("P0가 확인됨이거나 P1이면 그대로", () => {
    expect(applySafetyRule(cands, [{ priority: "P0", status: "ok", posting_id: "J07A", title: "x" }])[0].state).toBe("추천 후보");
    expect(applySafetyRule(cands, [{ priority: "P1", status: "open", posting_id: "J07A", title: "x" }])[0].state).toBe("추천 후보");
  });
});

describe("불변 규칙 2: 분석 결과가 상담사 확인 상태를 바꾸지 않음", () => {
  it("같은 제목의 ok 항목은 재분석 후에도 ok, 사라진 open은 제거, 사라진 hold는 보존", () => {
    const first = mergeAiChecks([], "w1", [{ p: "P0", t: "행정 항목", why: "w" }, { p: "P1", t: "임금", why: "w" }, { p: "P1", t: "이력서", why: "w" }], "A1", "C01", NOW, id);
    first[0] = { ...first[0], status: "ok", note: "확인함" };
    first[2] = { ...first[2], status: "hold" };
    const second = mergeAiChecks(first, "w1", [{ p: "P0", t: "행정 항목", why: "w2" }], "A2", "C01", NOW, id);
    expect(second.find((c) => c.title === "행정 항목")).toMatchObject({ status: "ok", note: "확인함", analysis_id: "A2" });
    expect(second.find((c) => c.title === "임금")).toBeUndefined();
    expect(second.find((c) => c.title === "이력서")?.status).toBe("hold");
  });
  it("규칙 확인 필요: 해소되면 open은 지움", () => {
    const r = [{ analysis_id: null, case_id: "C01", step: "w2" as const, source: "rule" as const, posting_id: null, priority: "P0" as const, rule_key: "rule:scope-excluded", title: "t", why: "w" }];
    const a = mergeRuleChecks([], "rule:scope", r, NOW, id);
    expect(a).toHaveLength(1);
    expect(mergeRuleChecks(a, "rule:scope", [], NOW, id)).toHaveLength(0);
  });
});

describe("6대 질문 ↔ 구직역량 일관성", () => {
  it("Q02 명확함인데 희망직무 미기재 → P1", () => {
    const answers = [{ id: "x", case_id: "N01", question_id: "Q02", options: ["명확함"], status: "confirmed" as const, source_quote: null, other_note: null, confirmed_by: null, confirmed_at: null, updated_at: NOW }];
    const out = consistencyChecks("N01", answers, [{ id: "goal_job", value: "", quote: "", certainty: "미기재" }]);
    expect(out).toHaveLength(1);
    expect(out[0].priority).toBe("P1");
    expect(consistencyChecks("N01", answers, null)).toEqual([]);
  });
});

describe("IAP", () => {
  const empty = IapFieldsSchema.parse({});
  it("미리 채우기: 원장 → iap_draft, 상담사가 고친 칸 유지 (T13)", () => {
    const l = ledger({ goal: "재고관리", conds: [["근무시간", "평일 09~18시", "잠정"]] });
    const out = prefillIap({ ...empty, goal: "내가 쓴 목표" }, ["goal"], l, { career: "물류센터 4년", wage: "월 270만원" });
    expect(out.goal).toBe("내가 쓴 목표");
    expect(out.hours).toBe("평일 09~18시");
    expect(out.career).toBe("물류센터 4년");
    expect(out.wage).toBe("월 270만원");
  });
  it("확정 시 원장 잠정 → 합의, 패키지 생성", () => {
    const iap = { ...empty, goal: "재고관리", scope: "재고관리·물류사무", wage: "월 270만원 이상", hours: "평일 09~18시", cond_flags: { wage: "필수" as const, hours: "필수" as const, employment_type: "협의" as const }, employment_type: "정규직" };
    const l = promoteLedger(ledger({ conds: [["운전", "운전 없는 업무", "잠정"]], excluded: ["운전·배송"] }), iap, NOW);
    expect(l.conds.find(([k]) => k === "운전")?.[2]).toBe("합의");
    expect(l.conds.find(([k]) => k === "급여")).toEqual(["급여", "월 270만원 이상", "필수"]);
    const p = buildPackage(iap, l);
    expect(p.required).toContain("희망임금: 월 270만원 이상");
    expect(p.negotiable).toContain("고용형태: 정규직 (협의)");
    expect(p.excluded).toEqual(["운전·배송"]);
  });
  it("버전 비교", () => {
    expect(iapDiff({ ...empty, goal: "사무보조" }, { ...empty, goal: "고객상담" })).toEqual([{ field: "목표 직무", before: "사무보조", after: "고객상담" }]);
  });
});

describe("기타", () => {
  it("안내문 첫 줄 목표 충돌 표시는 한 번만", () => {
    const t = ensureGoalPrefix("안내문");
    expect(t.startsWith(GOAL_PREFIX)).toBe(true);
    expect(ensureGoalPrefix(t)).toBe(t);
  });
  it("후속조치 지표: 기한 내 완료 / 기한 도래", () => {
    const s = followupStats([
      { status: "done", due_date: "2026-11-30", done_at: "2026-11-29T01:00:00Z" },
      { status: "done", due_date: "2026-11-30", done_at: "2026-12-01T01:00:00Z" },
      { status: "open", due_date: "2026-12-01", done_at: null },
      { status: "open", due_date: "2026-12-10", done_at: null },
    ], "2026-12-02");
    expect(s).toEqual({ due: 3, onTime: 1 });
  });
});
