// 분석 결과를 사례 묶음에 반영하는 순수 함수.
// - 확인 필요 상태는 상담사 변경을 보존(불변 규칙 2)
// - 6대 질문 확인값은 덮어쓰지 않음(FR-3)
// - 새 희망직무가 최신 IAP 목표와 다르면 원장 목표를 덮어쓰지 않고 변경 여부를 묻는다(FR-5)
import { mergeSuggestions } from "./core-questions";
import { consistencyChecks, mergeAiChecks, mergeRuleChecks, postingIdOf } from "./rules";
import type { Analysis, CaseBundle, CoreQuestionDef, Ledger, Posting, Step } from "./types";

export function latestIap(b: Pick<CaseBundle, "iap_versions">) {
  return [...b.iap_versions].sort((a, c) => c.version - a.version)[0] ?? null;
}

export function latestAnalysis(b: Pick<CaseBundle, "analyses">, step: Step): Analysis | null {
  const list = b.analyses.filter((a) => a.step === step && a.ai_status === "done" && a.result_json);
  return list[list.length - 1] ?? null;
}

export function mergeLedger(
  ledger: Ledger,
  patch: NonNullable<NonNullable<Analysis["result_json"]>["ledger"]>,
  iapGoal: string | null,
  now: string,
): { ledger: Ledger; pendingGoal: string | null } {
  const out: Ledger = { ...ledger, conds: [...ledger.conds], excluded: [...ledger.excluded], updated_at: now };
  let pendingGoal: string | null = null;
  if (patch.goal?.trim()) {
    if (iapGoal && patch.goal.trim() !== iapGoal.trim()) pendingGoal = patch.goal.trim();
    else out.goal = patch.goal.trim();
  }
  if (patch.scope?.trim() && !pendingGoal) out.scope = patch.scope.trim();
  for (const k of ["driving", "consent", "pending"] as const) if (patch[k]?.trim()) out[k] = patch[k]!.trim();
  for (const c of patch.conds ?? []) {
    const i = out.conds.findIndex(([item]) => item === c[0]);
    // 상담사가 IAP에서 합의·필수로 정한 조건을 분석이 '잠정'으로 낮추지 않는다
    if (i >= 0 && out.conds[i][2] !== "잠정" && out.conds[i][2] !== "미확인" && (c[2] === "잠정" || c[2] === "미확인")) continue;
    if (i >= 0) out.conds[i] = c;
    else out.conds.push(c);
  }
  for (const e of patch.excluded ?? []) if (!out.excluded.includes(e)) out.excluded.push(e);
  return { ledger: out, pendingGoal };
}

export function applyAnalysis(
  b: CaseBundle,
  analysis: Analysis,
  postingsInBody: Posting[],
  defs: CoreQuestionDef[],
  now: string,
  newId: () => string,
): CaseBundle {
  const r = analysis.result_json;
  const next: CaseBundle = { ...b, analyses: [...b.analyses, analysis] };
  if (!r) return next;
  const step = analysis.step;

  // 확인 필요
  next.checks = mergeAiChecks(b.checks, step, r.checks, analysis.id, b.case.id, now, newId);

  // 6대 질문 제안(확인값 보존, Q05 제외)
  if (r.core_question_suggestions.length)
    next.core_answers = mergeSuggestions(defs, b.core_answers, r.core_question_suggestions, b.case.id, now);
  if (step === "w1")
    next.checks = mergeRuleChecks(next.checks, "core:", consistencyChecks(b.case.id, next.core_answers, r.competencies), now, newId);

  // 원장
  if (r.ledger) {
    const { ledger, pendingGoal } = mergeLedger(b.ledger, r.ledger, latestIap(b)?.goal ?? null, now);
    next.ledger = ledger;
    if (pendingGoal) next.pending_goal_change = pendingGoal;
  }

  // 다음 상담 질문: 보류한 확인 필요를 맨 위에, 그 다음 분석 질문. 상담사가 넣은 질문·코칭 질문은 유지
  const holds = next.checks.filter((c) => c.status === "hold").map((c) => ({ id: newId(), text: `[보류] ${c.title}`, source: "hold" as const }));
  const kept = b.questions.filter((q) => q.source === "manual" || q.source === "coach");
  next.questions = [...holds, ...kept, ...r.qs.map((t) => ({ id: newId(), text: t, source: "ai" as const }))];

  // 다음 행동
  if (r.next.length) next.next_actions = [...b.next_actions, ...r.next.filter((n) => !b.next_actions.some((m) => m[0] === n[0]))];

  // 공고·후보
  if (postingsInBody.length) {
    const ids = new Set(postingsInBody.map((p) => p.id));
    next.postings = [...b.postings.filter((p) => !ids.has(p.id)), ...postingsInBody];
  }
  if (r.cands.length) {
    next.matches = r.cands.map((c) => {
      const pid = postingIdOf(c.job);
      const old = b.matches.find((m) => m.posting_id === pid);
      return {
        id: old?.id ?? newId(), case_id: b.case.id, posting_id: pid, iap_relation: c.iap, state: c.state,
        basis: c.basis, reason: c.reason, selected: old?.selected ?? false, decided_by: old?.decided_by ?? null,
      };
    });
  }

  next.closed_coach = step === "w2" ? [] : b.closed_coach;
  return next;
}
