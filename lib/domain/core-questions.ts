// 6대 핵심 질문 규칙(순수 함수). 질문 정의는 data/core-questions.json에서 받는다.
import type { AnalysisResult, CoreAnswer, CoreQuestionDef } from "./types";

export const CORE_STATUS_LABEL: Record<CoreAnswer["status"], string> = {
  unanswered: "미응답",
  suggested: "AI 제안",
  confirmed: "상담사 확인",
};

export function emptyAnswer(caseId: string, questionId: string, now: string): CoreAnswer {
  return {
    id: `${caseId}:${questionId}`,
    case_id: caseId,
    question_id: questionId,
    options: [],
    status: "unanswered",
    source_quote: null,
    other_note: null,
    confirmed_by: null,
    confirmed_at: null,
    updated_at: now,
  };
}

/** 정의 순서대로 문항별 응답(없으면 미응답) */
export function answersFor(defs: CoreQuestionDef[], answers: CoreAnswer[], caseId: string, now: string): CoreAnswer[] {
  return defs.map((d) => answers.find((a) => a.question_id === d.id) ?? emptyAnswer(caseId, d.id, now));
}

/**
 * 선택 토글. 단일 문항은 하나만, 복수 문항은 배타 선택지(없음) 규칙을 지킨다.
 * - '없음'을 고르면 나머지 해제, 다른 것을 고르면 '없음' 해제.
 */
export function toggleOption(def: CoreQuestionDef, current: string[], option: string): string[] {
  if (!def.options.includes(option)) return current;
  if (def.type === "single") return [option];
  if (current.includes(option)) return current.filter((o) => o !== option);
  if (def.exclusive && option === def.exclusive) return [option];
  const next = current.filter((o) => o !== def.exclusive);
  return def.options.filter((o) => o === option || next.includes(o)); // 선택지 순서 유지
}

/** 저장 전 검증. 문제가 없으면 null */
export function validateOptions(def: CoreQuestionDef, options: string[]): string | null {
  if (options.some((o) => !def.options.includes(o))) return "허용되지 않은 선택지가 있습니다.";
  if (new Set(options).size !== options.length) return "중복 선택이 있습니다.";
  if (def.type === "single" && options.length > 1) return "하나만 선택할 수 있습니다.";
  if (def.exclusive && options.includes(def.exclusive) && options.length > 1)
    return `'${def.exclusive}'은(는) 다른 선택지와 함께 고를 수 없습니다.`;
  return null;
}

export function isSensitiveOption(def: CoreQuestionDef, option: string): boolean {
  return !!def.sensitive?.includes(option);
}

/** AI 제안 대상 여부: 민감 선택지가 있는 문항(Q05)은 제외 [PRD 결정] */
export function isSuggestible(def: CoreQuestionDef): boolean {
  return !def.sensitive?.length;
}

/**
 * 분석 결과의 제안을 병합한다.
 * - 상담사 확인(confirmed) 문항은 덮어쓰지 않는다.
 * - Q05 등 민감 문항은 제안하지 않는다.
 * - 허용값이 아니거나 비어 있으면 무시한다.
 */
export function mergeSuggestions(
  defs: CoreQuestionDef[],
  answers: CoreAnswer[],
  suggestions: AnalysisResult["core_question_suggestions"],
  caseId: string,
  now: string,
): CoreAnswer[] {
  const out = answersFor(defs, answers, caseId, now);
  for (const s of suggestions) {
    const def = defs.find((d) => d.id === s.id);
    if (!def || !isSuggestible(def) || !s.options.length) continue;
    if (validateOptions(def, s.options)) continue;
    const i = out.findIndex((a) => a.question_id === s.id);
    if (out[i].status === "confirmed") continue;
    out[i] = { ...out[i], options: s.options, status: "suggested", source_quote: s.quote || null, updated_at: now };
  }
  return out;
}

export function confirmedCount(answers: CoreAnswer[]): number {
  return answers.filter((a) => a.status === "confirmed").length;
}

/** 미확인 문항 → 다음 상담 질문 문구 */
export function unconfirmedQuestionTexts(defs: CoreQuestionDef[], answers: CoreAnswer[]): { id: string; text: string }[] {
  return defs
    .filter((d) => answers.find((a) => a.question_id === d.id)?.status !== "confirmed")
    .map((d) => ({ id: d.id, text: `[6대 질문 ${d.id.slice(1)} ${d.topic}] ${d.text}` }));
}

/** 민감 선택지와 기타 메모를 뺀 응답(분석 요청·매칭·코칭·원장 요약용) */
export function redactAnswer(def: CoreQuestionDef | undefined, a: Pick<CoreAnswer, "question_id" | "options">) {
  const options = def ? a.options.filter((o) => !isSensitiveOption(def, o)) : a.options;
  return { question_id: a.question_id, options };
}

/** 원장 바용 짧은 요약(민감 정보 제외) */
export function coreSummary(defs: CoreQuestionDef[], answers: CoreAnswer[]): string {
  const parts = defs.flatMap((d) => {
    const a = answers.find((x) => x.question_id === d.id);
    if (!a || a.status !== "confirmed") return [];
    const opts = redactAnswer(d, a).options;
    return opts.length ? [`${d.topic} ${opts.join("·")}`] : [];
  });
  return `확인 ${confirmedCount(answers)}/${defs.length}` + (parts.length ? ` · ${parts.join(" / ")}` : "");
}
