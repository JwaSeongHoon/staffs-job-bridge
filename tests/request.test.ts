import { describe, expect, it } from "vitest";
import { CORE_QUESTIONS } from "@/lib/config";
import { answersFor } from "@/lib/domain/core-questions";
import { buildAnalyzeRequest } from "@/lib/domain/request";
import type { Ledger } from "@/lib/domain/types";

const NOW = "2026-12-02T00:00:00.000Z";
const ledger: Ledger = { case_id: "C01", goal: "재고관리", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [], updated_at: NOW };

describe("T20·불변 규칙 4: buildAnalyzeRequest 민감 정보 제외", () => {
  it("Q05 민감 선택지·기타 메모·미확인 응답을 넣지 않는다", () => {
    const answers = answersFor(CORE_QUESTIONS.questions, [], "C01", NOW).map((a) => {
      if (a.question_id === "Q05") return { ...a, options: ["경력 부족", "심리적 부담", "건강 문제", "가족·돌봄 문제", "기타"], other_note: "비밀 메모: 우울감", status: "confirmed" as const };
      if (a.question_id === "Q01") return { ...a, options: ["즉시"], status: "confirmed" as const };
      if (a.question_id === "Q02") return { ...a, options: ["명확함"], status: "suggested" as const };
      return a;
    });
    const req = buildAnalyzeRequest({ caseId: "C01", step: "w2", body: "메모", ledger, coreAnswers: answers, defs: CORE_QUESTIONS.questions });
    const json = JSON.stringify(req);
    for (const s of ["심리적 부담", "건강 문제", "가족·돌봄 문제", "비밀 메모", "우울감"]) expect(json).not.toContain(s);
    expect(req.core_answers).toEqual([
      { question_id: "Q01", options: ["즉시"] },
      { question_id: "Q05", options: ["경력 부족", "기타"] },
    ]);
    expect(json).not.toContain("명확함");
  });
  it("Q05가 민감 선택지뿐이면 문항을 빼고, 원장 메타필드도 뺀다", () => {
    const answers = answersFor(CORE_QUESTIONS.questions, [], "C01", NOW).map((a) =>
      a.question_id === "Q05" ? { ...a, options: ["건강 문제"], status: "confirmed" as const } : a);
    const req = buildAnalyzeRequest({ caseId: "C01", step: "w1", body: "", ledger, coreAnswers: answers, defs: CORE_QUESTIONS.questions });
    expect(req.core_answers).toEqual([]);
    expect(req.ledger).not.toHaveProperty("case_id");
  });
});
