// 분석 요청을 만드는 유일한 함수(불변 규칙 4).
// Q05 민감 선택지(심리적 부담·건강 문제·가족·돌봄 문제)와 기타 메모는 여기서 걸러 내며,
// 상담사 확인(confirmed) 응답만 넣는다. 단위 시험(tests/request.test.ts)으로 고정한다.
import { redactAnswer } from "./core-questions";
import type { AnalyzeRequest, CoreAnswer, CoreQuestionDef, Ledger, Posting, Step } from "./types";

export function buildAnalyzeRequest(args: {
  caseId: string;
  step: Step;
  body: string;
  ledger: Ledger;
  coreAnswers: CoreAnswer[];
  defs: CoreQuestionDef[];
  postings?: Posting[];
}): AnalyzeRequest {
  const { case_id: _c, updated_at: _u, ...ledger } = args.ledger;
  const core_answers = args.coreAnswers
    .filter((a) => a.status === "confirmed")
    .map((a) => redactAnswer(args.defs.find((d) => d.id === a.question_id), a))
    .filter((a) => a.options.length > 0);
  return {
    caseId: args.caseId,
    step: args.step,
    body: args.body,
    ledger,
    core_answers,
    ...(args.postings ? { postings: args.postings } : {}),
  };
}
