import { describe, expect, it } from "vitest";
import { CORE_QUESTIONS } from "@/lib/config";
import {
  answersFor, confirmedCount, coreSummary, mergeSuggestions, toggleOption, unconfirmedQuestionTexts, validateOptions,
} from "@/lib/domain/core-questions";

const defs = CORE_QUESTIONS.questions;
const q = (id: string) => defs.find((d) => d.id === id)!;
const NOW = "2026-12-02T00:00:00.000Z";

describe("T19 6대 질문 선택·저장", () => {
  it("질문·선택지가 현업 원문과 일치", () => {
    expect(defs.map((d) => d.text)).toEqual([
      "언제까지 취업을 희망하시나요?",
      "희망하는 직무가 명확하게 정해져 있나요?",
      "희망 직무에 필요한 경력·역량·자격을 갖추고 있나요?",
      "채용시장 상황에 따라 희망 근로조건을 조정할 수 있나요?",
      "현재 취업을 어렵게 만드는 요인이 무엇인가요? (복수 선택 가능)",
      "적합한 채용공고가 있다면 즉시 지원할 수 있나요?",
    ]);
    expect(q("Q01").options).toEqual(["즉시", "1개월 이내", "3개월 이내", "6개월 이내", "미정"]);
    expect(q("Q02").options).toEqual(["명확함", "여러 직무 중 고민 중", "정해지지 않음"]);
    expect(q("Q03").options).toEqual(["충분함", "일부 충족", "부족함", "모르겠음"]);
    expect(q("Q04").options).toEqual(["조정 가능", "일부 조정 가능", "조정 불가능", "판단 어려움"]);
    expect(q("Q05").options).toEqual(["경력 부족", "역량·자격 부족", "일자리 부족", "근로조건 불일치", "심리적 부담", "건강 문제", "가족·돌봄 문제", "없음", "기타"]);
    expect(q("Q06").options).toEqual(["즉시 지원 가능", "입사지원서 보완 필요", "역량 개발 필요", "직무 탐색 필요", "개인 사정으로 지원 어려움"]);
    expect(defs.filter((d) => d.type === "multi").map((d) => d.id)).toEqual(["Q05"]);
  });
  it("단일 문항은 하나만", () => {
    expect(toggleOption(q("Q01"), ["즉시"], "미정")).toEqual(["미정"]);
    expect(validateOptions(q("Q01"), ["즉시", "미정"])).not.toBeNull();
  });
  it("Q05 복수 선택과 '없음' 배타 규칙", () => {
    let v = toggleOption(q("Q05"), [], "일자리 부족");
    v = toggleOption(q("Q05"), v, "경력 부족");
    expect(v).toEqual(["경력 부족", "일자리 부족"]);
    v = toggleOption(q("Q05"), v, "없음");
    expect(v).toEqual(["없음"]);
    v = toggleOption(q("Q05"), v, "기타");
    expect(v).toEqual(["기타"]);
    expect(validateOptions(q("Q05"), ["없음", "기타"])).not.toBeNull();
    expect(validateOptions(q("Q05"), ["경력 부족", "기타"])).toBeNull();
    expect(validateOptions(q("Q05"), ["엉뚱한 값"])).not.toBeNull();
  });
  it("새 사례는 전 문항 미응답", () => {
    const a = answersFor(defs, [], "N01", NOW);
    expect(a.every((x) => x.status === "unanswered" && x.options.length === 0)).toBe(true);
    expect(unconfirmedQuestionTexts(defs, a)).toHaveLength(6);
  });
});

describe("T20 AI 제안 병합", () => {
  it("상담사 확인값은 덮어쓰지 않고, Q05·허용 외 값·빈 제안은 무시", () => {
    const base = answersFor(defs, [], "C01", NOW);
    base[0] = { ...base[0], options: ["즉시"], status: "confirmed" };
    const out = mergeSuggestions(defs, base, [
      { id: "Q01", options: ["1개월 이내"], quote: "x" },
      { id: "Q02", options: ["명확함"], quote: "희망직무: 재고관리" },
      { id: "Q03", options: ["대충 충분"], quote: "" },
      { id: "Q04", options: [], quote: "" },
      { id: "Q05", options: ["건강 문제"], quote: "" },
    ], "C01", NOW);
    expect(out[0]).toMatchObject({ options: ["즉시"], status: "confirmed" });
    expect(out[1]).toMatchObject({ options: ["명확함"], status: "suggested", source_quote: "희망직무: 재고관리" });
    expect(out[2].status).toBe("unanswered");
    expect(out[3].status).toBe("unanswered");
    expect(out[4].status).toBe("unanswered");
    expect(confirmedCount(out)).toBe(1);
  });
  it("원장 요약에는 민감 선택지가 나오지 않는다", () => {
    const a = answersFor(defs, [], "C01", NOW).map((x) =>
      x.question_id === "Q05" ? { ...x, options: ["경력 부족", "건강 문제"], status: "confirmed" as const } : x);
    const s = coreSummary(defs, a);
    expect(s).toContain("경력 부족");
    expect(s).not.toContain("건강 문제");
  });
});
