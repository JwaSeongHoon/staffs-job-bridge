import { describe, expect, it } from "vitest";
import { CORE_QUESTIONS } from "@/lib/config";
import { NotExampleError } from "@/lib/ai/AnalysisSource";
import { createMockAnalyzer } from "@/lib/ai/mock-analyzer";
import { EXAMPLES } from "@/lib/data/mock/examples";
import { seedBundles, seedEmployments } from "@/lib/data/mock/seed";
import { applyAnalysis } from "@/lib/domain/apply";
import { buildRetentionRow, formatElapsed, sortRows } from "@/lib/domain/retention";
import { applySafetyRule, GOAL_PREFIX } from "@/lib/domain/rules";
import { AnalysisResultSchema, CaseBundleSchema } from "@/lib/domain/schemas";
import type { Analysis, AnalysisResult, Step } from "@/lib/domain/types";
import { parsePostings } from "@/lib/jobs/paste";
import { verifyQuote } from "@/lib/domain/rules";

const out = (c: string, s: Step): AnalysisResult => EXAMPLES[c]![s]!.output;
const inp = (c: string, s: Step): string => EXAMPLES[c]![s]!.input;
const state = (c: string, s: Step, pid: string) => out(c, s).cands.find((x) => x.job.startsWith(pid))!;
const NOW = "2026-12-02T00:00:00.000Z";
let n = 0;
const id = () => `x${++n}`;

describe("예제 출력 무결성(불변 규칙 1)", () => {
  for (const [c, steps] of Object.entries(EXAMPLES))
    for (const [s, ex] of Object.entries(steps!)) {
      it(`${c} ${s}: Zod 검사 통과, 모든 근거 문장이 원문에 있음`, () => {
        expect(AnalysisResultSchema.safeParse(ex!.output).success).toBe(true);
        for (const q of ex!.output.competencies) expect(verifyQuote(q.quote, ex!.input), `${q.id}: ${q.quote}`).toBe(true);
        for (const q of ex!.output.core_question_suggestions) expect(verifyQuote(q.quote, ex!.input), `${q.id}: ${q.quote}`).toBe(true);
        expect(ex!.output.core_question_suggestions.some((q) => q.id === "Q05")).toBe(false);
      });
    }
});

describe("시나리오 기대값", () => {
  it("T1 C07: 확인 필요 0, 코칭 0, J07A 추천 후보", () => {
    for (const s of ["w1", "w2", "w3"] as Step[]) expect(out("C07", s).checks).toHaveLength(0);
    expect(out("C07", "w1").ok).toContain("새로 확인할 중대한 사항 없음");
    expect(out("C07", "w2").coach).toHaveLength(0);
    expect(state("C07", "w3", "J07A").state).toBe("추천 후보");
  });
  it("T2 C01: 자격 '1종 대형 / 실제 운전 불가', 임금 없음, J01C 보류", () => {
    const comp = out("C01", "w1").competencies;
    expect(comp.find((c) => c.id === "license")?.value).toBe("1종 대형 / 실제 운전 불가");
    expect(comp.find((c) => c.id === "wage")).toBeUndefined();
    expect(state("C01", "w3", "J01C")).toMatchObject({ state: "보류" });
    expect(state("C01", "w3", "J01C").reason).toContain("면허는 있으나 실제 운전 불가");
  });
  it("T3 C01: J01A 보류(본문 실제 근무지, 지게차), J01B 조건부", () => {
    const a = state("C01", "w3", "J01A");
    expect(a.state).toBe("보류");
    expect(a.basis).toContain("본문 실제 근무지");
    expect(a.basis).toContain("지게차 경험 없음");
    expect(state("C01", "w3", "J01B")).toMatchObject({ state: "조건부" });
    expect(state("C01", "w3", "J01B").reason).toContain("실제 근무지 통근");
  });
  it("T4 C02: P0 목표 변경, K12 코칭, 안내문 첫 줄", () => {
    expect(out("C02", "w2").checks.some((c) => c.p === "P0" && c.why.includes("K12"))).toBe(true);
    expect(out("C02", "w2").coach.map((c) => c.k)).toContain("K12");
    const guide = out("C02", "w3").docs.find((d) => d.kind === "guide")!;
    expect(guide.b.split("\n")[0]).toBe(GOAL_PREFIX);
  });
  it("T5 검사값을 만들지 않고 '안내함'·'실시함'을 구분", () => {
    expect(out("C01", "w2").checks.some((c) => c.t.includes("안내함"))).toBe(true);
    expect(out("C02", "w2").checks.some((c) => c.t.includes("실시함"))).toBe(true);
  });
  it("T6 C01 행정 항목은 한 묶음 P0, '완료'로 쓰지 않음", () => {
    const admin = out("C01", "w1").checks.filter((c) => c.t.includes("행정"));
    expect(admin).toHaveLength(1);
    expect(admin[0].p).toBe("P0");
    expect(out("C01", "w1").competencies.find((c) => c.id === "admin")?.value).not.toContain("완료");
  });
  it("필수요건 불충족 공고는 추천 후보가 아님(불변 규칙 3)", () => {
    for (const c of ["C01", "C02", "C07"]) {
      const disp = applySafetyRule(out(c, "w3").cands, out(c, "w3").checks.map((k) => ({ priority: k.p, status: "open" as const, posting_id: k.posting_id ?? null, title: k.t })));
      for (const d of disp) if (d.state === "추천 후보") expect(d.posting_id).toBe("J07A");
    }
  });
});

describe("목 분석기(PRD §4.3)", () => {
  const an = createMockAnalyzer({ delayMs: 0 });
  const req = (caseId: string, step: Step, body: string) => ({ caseId, step, body, ledger: { goal: "", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [] }, core_answers: [] });
  it("예제 자료 그대로면 예제 출력", async () => {
    const r = await an.analyze(req("C01", "w1", inp("C01", "w1") + "\n  "));
    expect(r.competencies.length).toBeGreaterThan(0);
  });
  it("고친 자료·새 사례는 결과를 만들지 않음", async () => {
    await expect(an.analyze(req("C01", "w1", inp("C01", "w1") + "\n추가 메모"))).rejects.toBeInstanceOf(NotExampleError);
    await expect(an.analyze(req("N01", "w1", inp("C01", "w1")))).rejects.toBeInstanceOf(NotExampleError);
  });
  it("실패 스위치(T8)", async () => {
    const f = createMockAnalyzer({ delayMs: 0, fail: () => true });
    await expect(f.analyze(req("C01", "w1", inp("C01", "w1")))).rejects.toThrow("AI 분석에 실패했습니다");
  });
});

describe("공고 붙여넣기 파서", () => {
  it("[공고 ID] 블록 단위로 자르고 필드를 채움", () => {
    const ps = parsePostings(inp("C01", "w3"), "paste", NOW);
    expect(ps.map((p) => p.id)).toEqual(["J01A", "J01B", "J01C"]);
    expect(ps[0]).toMatchObject({ title: "물류센터 재고관리원 (서울 강서)", region_title: "서울 강서구", wage: "월 280만원" });
    expect(ps[0].region_actual).toContain("경기 가상시 외곽");
    expect(ps[0].required).toEqual(["지게차 운전기능사", "지게차 실무 1년 이상"]);
    expect(ps[2].region_actual).toBe("");
  });
  it("필드를 못 읽으면 비워 둠", () => {
    const ps = parsePostings("[공고 X1] 제목만\n아무 내용", "paste", NOW);
    expect(ps[0]).toMatchObject({ id: "X1", title: "제목만", wage: "", company: "" });
  });
});

describe("분석 결과 병합", () => {
  const seed = (cid: string) => seedBundles().find((b) => b.case.id === cid)!;
  const analysis = (cid: string, s: Step): Analysis => ({ id: id(), case_id: cid, step: s, input_id: "i", ai_status: "done", result_json: out(cid, s), created_at: NOW });
  it("C02 ②: 새 희망직무가 IAP 목표와 다르면 원장을 덮어쓰지 않고 변경 여부를 묻는다(FR-5)", () => {
    const b = applyAnalysis(seed("C02"), analysis("C02", "w2"), [], CORE_QUESTIONS.questions, NOW, id);
    expect(b.ledger.goal).toBe("사무보조");
    expect(b.pending_goal_change).toBe("고객상담");
    expect(CaseBundleSchema.safeParse(b).success).toBe(true);
  });
  it("C07 ①: 상담사 확인 6개는 제안으로 덮어쓰지 않음", () => {
    const b = applyAnalysis(seed("C07"), analysis("C07", "w1"), [], CORE_QUESTIONS.questions, NOW, id);
    expect(b.core_answers.filter((a) => a.status === "confirmed")).toHaveLength(6);
    expect(b.checks).toHaveLength(0);
  });
  it("C01 ①: 6대 질문 Q01·Q02 제안, 원장 이어받기", () => {
    const b = applyAnalysis(seed("C01"), analysis("C01", "w1"), [], CORE_QUESTIONS.questions, NOW, id);
    expect(b.core_answers.find((a) => a.question_id === "Q01")).toMatchObject({ status: "suggested", options: ["1개월 이내"] });
    expect(b.ledger.goal).toBe("재고관리");
    expect(b.ledger.excluded).toEqual(["운전·배송"]);
    expect(b.questions.length).toBe(3);
  });
  it("C01 ③: 공고·후보 저장", () => {
    const ps = parsePostings(inp("C01", "w3"), "paste", NOW);
    const b = applyAnalysis(seed("C01"), analysis("C01", "w3"), ps, CORE_QUESTIONS.questions, NOW, id);
    expect(b.postings).toHaveLength(3);
    expect(b.matches.map((m) => `${m.posting_id}:${m.state}`)).toEqual(["J01A:보류", "J01B:조건부", "J01C:보류"]);
  });
});

describe("시드 (FR-14 AC: 기준일 2026-12-02)", () => {
  it("취업 시드 3건이 표와 같이 보인다", () => {
    const s = seedEmployments();
    const rows = sortRows(s.employments.map((e) => buildRetentionRow(e, s.reviews, s.contacts, "2026-12-02")));
    expect(rows.map((r) => [r.employment.case_id, r.employment.start_date, formatElapsed(r.elapsed), r.band, `${r.completedCount}/7`, r.next?.due_date, r.statusLabel])).toEqual([
      ["C02", "2026-11-20", "12일", "1개월차", "0/7", "2026-11-27", "기한 초과·연락 불가"],
      ["C07", "2026-06-02", "6개월 0일", "6개월 도래", "6/7", "2026-12-02", "오늘 관리·근속 확인 필요"],
      ["C01", "2026-09-15", "2개월 17일", "3개월차", "3/7", "2026-12-15", "재직 확인"],
    ]);
  });
  it("시드 사례는 스키마를 통과", () => {
    for (const b of seedBundles()) expect(CaseBundleSchema.safeParse(b).success).toBe(true);
  });
});
