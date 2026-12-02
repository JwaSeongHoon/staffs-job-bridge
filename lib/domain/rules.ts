// 업무 규칙(순수 함수): 일관성 점검, 모순 점검, 반복 탈락, 후보표 안전 규칙, 근거 대조 등.
import type {
  AnalysisResult, Application, Check, CoreAnswer, Followup, IapFields, IapPackage, Ledger, Step,
} from "./types";

export type RuleCheck = Omit<Check, "id" | "updated_at" | "updated_by" | "note" | "status">;

// ---------- 근거 문장 대조 ----------
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
/** 근거 문장이 원문에 실제로 있는지(공백 차이 무시) */
export function verifyQuote(quote: string, source: string): boolean {
  const q = norm(quote);
  return q.length > 0 && norm(source).includes(q);
}

// ---------- 자료 종류 칩 ----------
const HEADERS: [RegExp, string][] = [
  [/\[초기상담 질문지\]/, "초기상담 질문지"],
  [/\[상담 메모\]/, "상담 메모"],
  [/\[검사 메모\]/, "검사 메모"],
  [/\[IAP·목표\]/, "IAP·목표"],
  [/\[알선 이력\]/, "알선 이력"],
];
export function detectKinds(body: string): string[] {
  if (!body.trim()) return [];
  const kinds = HEADERS.filter(([re]) => re.test(body)).map(([, k]) => k);
  const postings = (body.match(/^\s*\[공고 [^\]]+\]/gm) ?? []).length;
  if (postings) kinds.push(`공고 ${postings}건`);
  return kinds.length ? kinds : ["상담 메모"];
}

// ---------- 6대 질문 ↔ 구직역량 일관성 (FR-3, 규칙 2~3개) ----------
export function consistencyChecks(
  caseId: string,
  answers: CoreAnswer[],
  competencies: AnalysisResult["competencies"] | null,
): RuleCheck[] {
  if (!competencies) return [];
  const conf = (id: string) => answers.find((a) => a.question_id === id && a.status === "confirmed")?.options ?? [];
  const missing = (id: string) => {
    const c = competencies.find((x) => x.id === id);
    return !c || c.certainty === "미기재" || !c.value.trim();
  };
  const out: RuleCheck[] = [];
  const base = { analysis_id: null, case_id: caseId, step: "w1" as Step, source: "rule" as const, posting_id: null, priority: "P1" as const };
  if (conf("Q02").includes("명확함") && missing("goal_job"))
    out.push({ ...base, rule_key: "core:Q02-goal", title: "6대 질문 02 '명확함'인데 희망직무가 미기재", why: "확인된 응답과 구직역량 목록이 어긋남" });
  if (conf("Q03").includes("충분함") && missing("career") && missing("license"))
    out.push({ ...base, rule_key: "core:Q03-career", title: "6대 질문 03 '충분함'인데 경력·자격이 미기재", why: "자기평가와 객관 자료 대조 필요" });
  if (conf("Q06").includes("즉시 지원 가능") && missing("job_skills"))
    out.push({ ...base, rule_key: "core:Q06-skills", title: "6대 질문 06 '즉시 지원 가능'인데 구직기술(이력서·면접) 미기재", why: "지원서 준비 상태 확인 필요" });
  return out;
}

// ---------- 제외 업무 ↔ IAP 범위 모순 (FR-5) ----------
/** '운전·배송' → ['운전','배송'] */
export function splitTerms(s: string): string[] {
  return s.split(/[·,/、\s]+|및|그리고/).map((t) => t.replace(/(업무|비희망|제외|희망하지 않음)$/g, "").trim()).filter((t) => t.length >= 2);
}
/** 범위 문자열에서 '(운전 제외)'처럼 제외를 밝힌 괄호는 뺀다 */
function scopeWithoutExclusions(scope: string): string {
  return scope.replace(/\([^)]*(제외|없음|빼고)[^)]*\)/g, " ");
}
export function scopeConflicts(scope: string, excluded: string[]): string[] {
  const s = scopeWithoutExclusions(scope);
  const terms = excluded.flatMap(splitTerms);
  return [...new Set(terms.filter((t) => s.includes(t)))];
}
export function scopeConflictChecks(caseId: string, scope: string, excluded: string[]): RuleCheck[] {
  const hits = scopeConflicts(scope, excluded);
  if (!hits.length) return [];
  return [{
    analysis_id: null, case_id: caseId, step: "w2", source: "rule", posting_id: null, priority: "P0",
    rule_key: "rule:scope-excluded",
    title: `IAP 동일직무 범위에 제외 업무(${hits.join("·")})가 들어 있음`,
    why: `원장의 제외 업무: ${excluded.join(", ")} — 범위와 모순`,
  }];
}

// ---------- 같은 직무 서류탈락 반복 (FR-10, T7) ----------
export function repeatedRejections(apps: Pick<Application, "job" | "result">[], threshold = 3): { job: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of apps) if (a.result === "서류탈락") counts.set(a.job.trim(), (counts.get(a.job.trim()) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= threshold).map(([job, count]) => ({ job, count }));
}
export function rejectionChecks(caseId: string, apps: Application[]): RuleCheck[] {
  return repeatedRejections(apps).map(({ job, count }) => ({
    analysis_id: null, case_id: caseId, step: "w3" as Step, source: "rule" as const, posting_id: null, priority: "P1" as const,
    rule_key: `rule:reject:${job}`,
    title: `${job} 서류탈락 ${count}회 — 지원서·직무 거리 점검`,
    why: "같은 직무 서류탈락 3회 이상(K21)",
  }));
}

// ---------- 후보표 안전 규칙 (FR-8, 불변 규칙 3) ----------
export function postingIdOf(job: string): string {
  return job.trim().split(/\s+/)[0];
}
export type DisplayCand = AnalysisResult["cands"][number] & { posting_id: string; downgraded: boolean };
/** 추천 후보라도 그 공고와 연결된 P0 확인 필요가 open·hold면 조건부로 내린다 */
export function applySafetyRule(cands: AnalysisResult["cands"], checks: Pick<Check, "priority" | "status" | "posting_id" | "title">[]): DisplayCand[] {
  return cands.map((c) => {
    const pid = postingIdOf(c.job);
    const blocking = checks.filter((k) => k.priority === "P0" && k.posting_id === pid && (k.status === "open" || k.status === "hold"));
    if (c.state === "추천 후보" && blocking.length)
      return { ...c, posting_id: pid, state: "조건부", downgraded: true, reason: `${c.reason} / P0 확인 필요 미결: ${blocking.map((b) => b.title).join(", ")}` };
    return { ...c, posting_id: pid, downgraded: false };
  });
}

// ---------- 목표 충돌·안내문 첫 줄 (FR-9) ----------
export const GOAL_PREFIX = "[목표 재상담 후 안내 권장]";
export function hasGoalConflict(checks: Pick<Check, "status" | "why" | "title">[], pendingGoalChange: string | null): boolean {
  return !!pendingGoalChange || checks.some((c) => (c.status === "open" || c.status === "hold") && /K12|목표 (변경|충돌|재상담)/.test(c.why + c.title));
}
export function ensureGoalPrefix(text: string): string {
  return text.startsWith(GOAL_PREFIX) ? text : `${GOAL_PREFIX}\n${text}`;
}

// ---------- 확인 필요 병합 (불변 규칙 2) ----------
/**
 * 새 분석의 checks를 기존 목록에 병합한다.
 * - 같은 단계·같은 제목이 이미 있으면 상담사가 바꾼 상태(ok/hold)와 메모를 보존한다.
 * - 이번 결과에 없는 기존 AI 항목 중 open은 지우고, ok/hold는 이력으로 남긴다.
 */
export function mergeAiChecks(
  existing: Check[],
  step: Step,
  incoming: AnalysisResult["checks"],
  analysisId: string,
  caseId: string,
  now: string,
  newId: () => string,
): Check[] {
  const others = existing.filter((c) => !(c.step === step && c.source === "ai"));
  const prev = existing.filter((c) => c.step === step && c.source === "ai");
  const merged: Check[] = incoming.map((n) => {
    const old = prev.find((p) => p.title === n.t);
    if (old) return { ...old, analysis_id: analysisId, priority: n.p, why: n.why, posting_id: n.posting_id ?? old.posting_id };
    return {
      id: newId(), analysis_id: analysisId, case_id: caseId, step, source: "ai", rule_key: null,
      posting_id: n.posting_id ?? null, priority: n.p, title: n.t, why: n.why, status: "open", note: "",
      updated_by: null, updated_at: now,
    };
  });
  const kept = prev.filter((p) => p.status !== "open" && !incoming.some((n) => n.t === p.title));
  return [...others, ...merged, ...kept];
}

/** 규칙 확인 필요를 키(prefix) 단위로 갱신. 해소된 open 항목은 지우고 ok/hold는 보존 */
export function mergeRuleChecks(existing: Check[], prefix: string, rules: RuleCheck[], now: string, newId: () => string): Check[] {
  const mine = (c: Check) => c.source === "rule" && !!c.rule_key?.startsWith(prefix);
  const others = existing.filter((c) => !mine(c));
  const prev = existing.filter(mine);
  const merged = rules.map((r) => {
    const old = prev.find((p) => p.rule_key === r.rule_key);
    return old ? { ...old, title: r.title, why: r.why } : { ...r, id: newId(), status: "open" as const, note: "", updated_by: null, updated_at: now };
  });
  const kept = prev.filter((p) => p.status !== "open" && !rules.some((r) => r.rule_key === p.rule_key));
  return [...others, ...merged, ...kept];
}

export function sortChecks<T extends Pick<Check, "priority" | "status">>(checks: T[]): T[] {
  const st = { open: 0, hold: 1, ok: 2 } as const;
  return [...checks].sort((a, b) => st[a.status] - st[b.status] || (a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : 0));
}

// ---------- 알선 기준 패키지 (FR-5) ----------
export function buildPackage(iap: IapFields, ledger: Pick<Ledger, "excluded" | "conds">): IapPackage {
  const fields: [keyof IapFields["cond_flags"], string, string][] = [
    ["wage", "희망임금", iap.wage],
    ["hours", "근무시간", iap.hours],
    ["employment_type", "고용형태", iap.employment_type],
  ];
  const required: string[] = [];
  const negotiable: string[] = [];
  for (const [k, label, v] of fields) {
    if (!v.trim()) continue;
    const flag = iap.cond_flags[k];
    (flag === "필수" ? required : negotiable).push(`${label}: ${v}${flag === "필수" ? "" : ` (${flag})`}`);
  }
  if (iap.region.trim()) required.push(`희망지역·통근: ${iap.region}`);
  for (const [item, value, cert] of ledger.conds) {
    if (["희망임금", "급여", "근무시간", "고용형태", "통근", "희망지역·통근"].includes(item)) continue;
    if (cert === "필수") required.push(`${item}: ${value}`);
    else if (cert === "협의" || cert === "선호") negotiable.push(`${item}: ${value} (${cert})`);
  }
  return { goal: iap.goal, scope: iap.scope, required, negotiable, excluded: ledger.excluded };
}

/** IAP 확정 시 원장 조건 확실성 잠정 → 합의 */
export function promoteLedger(ledger: Ledger, iap: IapFields, now: string): Ledger {
  const conds = ledger.conds.map(([i, v, c]) => [i, v, c === "잠정" ? "합의" : c] as Ledger["conds"][number]);
  const set = (item: string, value: string, cert: Ledger["conds"][number][2]) => {
    if (!value.trim()) return;
    const i = conds.findIndex(([k]) => k === item);
    if (i >= 0) conds[i] = [item, value, cert];
    else conds.push([item, value, cert]);
  };
  set("급여", iap.wage, iap.cond_flags.wage);
  set("근무시간", iap.hours, iap.cond_flags.hours);
  set("고용형태", iap.employment_type, iap.cond_flags.employment_type);
  set("통근", iap.region, "합의");
  return { ...ledger, goal: iap.goal || ledger.goal, scope: iap.scope || ledger.scope, conds, updated_at: now };
}

/** IAP 버전 간 바뀐 칸 */
export const IAP_FIELD_LABEL: Record<string, string> = {
  goal: "목표 직무", scope: "동일직무 범위", career: "경력", region: "희망지역·통근", wage: "희망임금",
  hours: "근무시간", employment_type: "고용형태", support_needs: "필요한 도움", support_note: "도움 메모",
  plan: "활동계획·기간", intensive_period: "집중취업알선 희망 기간", cond_flags: "조건 구분",
};
export function iapDiff(prev: IapFields, next: IapFields): { field: string; before: string; after: string }[] {
  const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
  return Object.keys(IAP_FIELD_LABEL)
    .filter((k) => show(prev[k as keyof IapFields]) !== show(next[k as keyof IapFields]))
    .map((k) => ({ field: IAP_FIELD_LABEL[k], before: show(prev[k as keyof IapFields]), after: show(next[k as keyof IapFields]) }));
}

/** IAP 입력란 중 자유 입력 칸(개인정보 형식 검사 대상, FR-11) */
export function iapTexts(v: IapFields): string[] {
  return [v.goal, v.scope, v.career, v.region, v.wage, v.hours, v.employment_type, v.support_note, v.plan, v.change_reason];
}

/** IAP 입력란 미리 채우기: 원장 → iap_draft 순, 상담사가 고친 칸(touched)은 유지 */
export function prefillIap(
  current: IapFields,
  touched: string[],
  ledger: Ledger,
  draft: AnalysisResult["iap_draft"] | undefined,
): IapFields {
  const cond = (names: string[]) => ledger.conds.find(([k]) => names.includes(k))?.[1] ?? "";
  const fromLedger: Partial<IapFields> = {
    goal: ledger.goal, scope: ledger.scope, wage: cond(["급여", "희망임금"]),
    hours: cond(["근무시간"]), employment_type: cond(["고용형태"]), region: cond(["통근", "희망지역·통근"]),
  };
  const out: IapFields = { ...current };
  const keys = ["goal", "scope", "career", "region", "wage", "hours", "employment_type", "plan"] as const;
  for (const k of keys) {
    if (touched.includes(k)) continue;
    const v = (fromLedger[k] as string | undefined)?.trim() || (draft?.[k] as string | undefined)?.trim() || "";
    if (v && v !== "미기재") out[k] = v;
  }
  if (!touched.includes("support_needs") && draft?.support_needs?.length && !out.support_needs.length) out.support_needs = draft.support_needs;
  return out;
}

// ---------- 후속조치 ----------
export function isFollowupOverdue(f: Pick<Followup, "status" | "due_date">, asOf: string): boolean {
  return f.status !== "done" && f.due_date < asOf;
}
/** 상단 지표: 기한 내 완료 / 기한 도래 */
export function followupStats(list: Pick<Followup, "status" | "due_date" | "done_at">[], asOf: string) {
  const due = list.filter((f) => f.due_date <= asOf);
  const onTime = due.filter((f) => f.status === "done" && f.done_at && f.done_at.slice(0, 10) <= f.due_date);
  return { due: due.length, onTime: onTime.length };
}
