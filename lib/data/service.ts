// 저장소와 무관한 쓰기 업무 로직(R1 mock-source에서 옮김).
// 브라우저(mock: localStorage)와 서버(api: Supabase Route Handler)가 같은 코드를 써서
// 업무 규칙을 서버에서도 그대로 다시 적용한다(PRD §13.1 [PRD 결정]).
// 저장소 접근은 Store로 주입받는다 → 시험에서는 메모리 저장소로 검사한다(PRD §13.9).
import { CORE_QUESTIONS, RETENTION_CHECKLIST } from "@/lib/config";
import { isValidYmd, nowIso } from "@/lib/dates";
import { applyAnalysis, latestIap } from "@/lib/domain/apply";
import { validateOptions } from "@/lib/domain/core-questions";
import { canClose, cancelOpenReviews, completionProblems, createReviews, recalcDueDates } from "@/lib/domain/retention";
import {
  buildPackage, consistencyChecks, iapTexts, isFollowupOverdue, mergeRuleChecks, promoteLedger, rejectionChecks, scopeConflictChecks,
} from "@/lib/domain/rules";
import { CaseBundleSchema, FollowupSchema, IapFieldsSchema, RetentionReviewSchema } from "@/lib/domain/schemas";
import type {
  Actor, Analysis, AnalysisResult, Application, AuditEntry, CaseBundle, CaseSummary, Check, CoreAnswer, Employment,
  EmploymentStore, Followup, IapFields, IapVersion, Input, Ledger, Match, Posting, QuestionItem, RetentionContact,
  RetentionReview, Step,
} from "@/lib/domain/types";
import { findPiiIn, piiMessage } from "@/lib/guard";
import { newId as defaultNewId } from "@/lib/id";
import { parsePostings } from "@/lib/jobs/paste";
import type { CheckPatch, NewEmployment, NewFollowup } from "./DataSource";
import { ConflictError, NotFoundError, PiiError, ValidationError } from "./errors";
import { emptyBundle, seedBundles, seedEmployments, seedFollowups } from "./mock/seed";

// ---------- 저장소 ----------

/** AI 호출 기록(R3). 분석 결과와 함께 analyses 행에 남긴다(PRD §13.5·§13.6) */
export interface AnalysisMeta {
  model: string | null;
  usage: Record<string, number> | null;
  latency_ms: number | null;
  error_code: string | null;
}

export interface LoadedCase {
  bundle: CaseBundle;
  /** 낙관적 잠금 값(서버 저장소). 메모리·localStorage 저장소는 null */
  rev: number | null;
}

/** 쓰기 한 번에 바뀐 것. 저장소는 이것을 한 트랜잭션으로 저장한다(불변 규칙 6: 이력 포함) */
export interface Commit {
  cases?: { next: CaseBundle; prev: CaseBundle | null; rev: number | null }[];
  followups?: Followup[];
  employments?: Employment[];
  reviews?: RetentionReview[];
  contacts?: RetentionContact[];
  analysisMeta?: ({ case_id: string; id: string } & AnalysisMeta)[];
  audit?: AuditEntry[];
}

export interface SeedData {
  bundles: CaseBundle[];
  followups: Followup[];
  employments: EmploymentStore;
}

export interface Store {
  caseIds(): Promise<string[]>;
  /** 없으면 NotFoundError */
  loadCase(id: string): Promise<LoadedCase>;
  loadAllCases(): Promise<CaseBundle[]>;
  loadFollowups(): Promise<Followup[]>;
  loadEmployments(): Promise<EmploymentStore>;
  loadAudit(caseId?: string): Promise<AuditEntry[]>;
  /** 가명 ID N01… 발급 */
  nextCaseId(): Promise<string>;
  /** 잠금 값이 바뀌었으면 ConflictError */
  commit(c: Commit): Promise<void>;
  reset(seed: SeedData): Promise<void>;
}

export function seedData(): SeedData {
  return { bundles: seedBundles(), followups: seedFollowups(), employments: seedEmployments() };
}

// ---------- 실행 맥락 ----------

export interface Ctx {
  /** 역할 스위치 값(신원 증명 아님, 이력 표시용) */
  actor: Actor;
  /** 기준일 YYYY-MM-DD */
  today: string;
  now?: () => string;
  newId?: () => string;
}

/** 크기 제한(PRD §13.3 [PRD 결정]) */
export const LIMITS = { body: 30_000, doc: 20_000, line: 500, text: 2_000 } as const;

function guardPii(...texts: (string | null | undefined)[]) {
  const kinds = findPiiIn(...texts);
  if (kinds.length) throw new PiiError(piiMessage(kinds));
}
function guardLen(max: number, label: string, ...texts: (string | null | undefined)[]) {
  if (texts.some((t) => (t ?? "").length > max)) throw new ValidationError(`${label}은(는) ${max.toLocaleString("ko-KR")}자를 넘을 수 없습니다.`);
}

/** id 기준으로 바뀐 행만 고른다 */
export function changedRows<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const before = new Map(prev.map((r) => [r.id, JSON.stringify(r)]));
  return next.filter((r) => before.get(r.id) !== JSON.stringify(r));
}

type CaseOp<R> = (b: CaseBundle) => { bundle?: CaseBundle; result: R; audit?: AuditEntry[]; extra?: Omit<Commit, "cases"> };

export class CaseService {
  private readonly now: () => string;
  private readonly newId: () => string;

  constructor(private readonly store: Store, private readonly ctx: Ctx) {
    this.now = ctx.now ?? nowIso;
    this.newId = ctx.newId ?? defaultNewId;
  }

  private get actor(): Actor {
    return this.ctx.actor;
  }

  private entry(caseId: string | null, action: string, target: string, before?: unknown, after?: unknown, reason = ""): AuditEntry {
    return { id: this.newId(), case_id: caseId, actor: this.actor, action, target, before, after, reason, at: this.now() };
  }

  /**
   * 사례 한 건을 읽어 바꾸고 저장한다. 다른 요청이 먼저 저장해 잠금 값이 바뀌었으면
   * 다시 읽어 같은 연산을 다시 적용한다(최대 3회). 연산은 (상태, 입력)의 함수이므로 다시 적용해도 안전하다.
   */
  private async withCase<R>(caseId: string, op: CaseOp<R>): Promise<R> {
    for (let attempt = 0; ; attempt++) {
      const { bundle, rev } = await this.store.loadCase(caseId);
      const prev = structuredClone(bundle);
      const out = op(bundle);
      const next = out.bundle ?? bundle;
      next.case.updated_at = this.now();
      try {
        await this.store.commit({ ...out.extra, cases: [{ next: CaseBundleSchema.parse(next), prev, rev }], audit: [...(out.extra?.audit ?? []), ...(out.audit ?? [])] });
        return out.result;
      } catch (e) {
        if (e instanceof ConflictError && rev !== null && attempt < 2) continue;
        throw e;
      }
    }
  }

  // ---------- 사례 ----------
  async listCases(): Promise<CaseSummary[]> {
    const [bundles, fus] = await Promise.all([this.store.loadAllCases(), this.store.loadFollowups()]);
    return bundles.map((b) => summarize(b, fus, this.ctx.today));
  }
  async getCase(id: string): Promise<CaseBundle> {
    return (await this.store.loadCase(id)).bundle;
  }
  async createCase(): Promise<CaseSummary> {
    const id = await this.store.nextCaseId();
    const b = emptyBundle(id, this.actor, false, this.now());
    await this.store.commit({ cases: [{ next: b, prev: null, rev: null }], audit: [this.entry(id, "사례 생성", id)] });
    return summarize(b, [], this.ctx.today);
  }
  async setStep(caseId: string, step: Step) {
    await this.withCase(caseId, (b) => { b.case.current_step = step; return { result: undefined }; });
  }
  async saveDraft(caseId: string, step: Step, body: string) {
    guardLen(LIMITS.body, "붙여넣은 자료", body);
    guardPii(body);
    await this.withCase(caseId, (b) => { b.drafts[step] = body; return { result: undefined }; });
  }

  // ---------- 입력·분석 ----------
  async saveInput(caseId: string, step: Step, body: string, kinds: string[]): Promise<Input> {
    guardLen(LIMITS.body, "붙여넣은 자료", body);
    guardPii(body);
    const input: Input = { id: this.newId(), case_id: caseId, step, body, kinds, created_by: this.actor, created_at: this.now() };
    return this.withCase(caseId, (b) => {
      b.inputs.push(input);
      b.drafts[step] = body;
      return { result: input, audit: [this.entry(caseId, "자료 입력", step, undefined, { kinds })] };
    });
  }
  async saveAnalysis(caseId: string, step: Step, inputId: string, result: AnalysisResult | null, failed = false, meta?: AnalysisMeta): Promise<Analysis> {
    const analysis: Analysis = {
      id: this.newId(), case_id: caseId, step, input_id: inputId, ai_status: failed ? "failed" : "done",
      result_json: failed ? null : result, created_at: this.now(),
    };
    return this.withCase(caseId, (b) => {
      const body = b.inputs.find((i) => i.id === inputId)?.body;
      if (body === undefined) throw new NotFoundError("분석한 자료(입력)를 찾을 수 없습니다.");
      const postings = step === "w3" ? parsePostings(body, "paste", this.now()) : [];
      // 기존 ok·hold 확인 필요와 확인된 6대 질문을 보존하며 병합(불변 규칙 2)
      const next = applyAnalysis(b, analysis, postings, CORE_QUESTIONS.questions, this.now(), this.newId);
      for (const c of analysis.result_json?.coach ?? []) {
        next.coach_events.push({ id: this.newId(), analysis_id: analysis.id, card: c.k, text: c.t, why: c.why, question: c.q, action: "shown", actor: this.actor, at: this.now() });
      }
      return {
        bundle: next, result: analysis,
        audit: [this.entry(caseId, failed ? "AI 분석 실패" : "AI 분석", step, undefined, { analysis_id: analysis.id })],
        extra: meta ? { analysisMeta: [{ case_id: caseId, id: analysis.id, ...meta }] } : undefined,
      };
    });
  }

  // ---------- 확인 필요 ----------
  async updateCheck(caseId: string, id: string, patch: CheckPatch): Promise<Check> {
    const note = patch.note?.trim() ?? "";
    // 확인됨은 상담사가 결과 한 줄을 남길 때만(불변 규칙 2)
    if (patch.status === "ok" && !note) throw new ValidationError("확인 결과 한 줄을 입력해야 확인됨으로 저장됩니다.");
    guardLen(LIMITS.line, "확인 결과", note);
    guardPii(note);
    return this.withCase(caseId, (b) => {
      const i = b.checks.findIndex((c) => c.id === id);
      if (i < 0) throw new NotFoundError("확인 필요 항목을 찾을 수 없습니다.");
      const before = b.checks[i];
      const after: Check = { ...before, status: patch.status, note: patch.status === "open" ? "" : note, updated_by: this.actor, updated_at: this.now() };
      b.checks[i] = after;
      b.ledger.confirmed = b.ledger.confirmed.filter(([t]) => t !== before.title);
      if (patch.status === "ok") {
        b.ledger.confirmed.push([before.title, note]);
        if (before.step === "w3") b.next_actions.push([`확인: ${before.title} — ${note}`, this.ctx.today]);
      }
      b.ledger.updated_at = this.now();
      const label = { open: "확인 필요 되돌리기", ok: "확인 필요 확인", hold: "확인 필요 보류" }[patch.status];
      return {
        result: after,
        audit: [this.entry(caseId, label, before.title, { status: before.status, note: before.note }, { status: after.status, note: after.note }, note)],
      };
    });
  }
  async upsertRuleChecks(caseId: string, _step: Step, rules: Omit<Check, "id" | "updated_at" | "updated_by" | "note" | "status">[], prefix: string) {
    // 규칙 확인 필요는 규칙 코드가 만든 것만 받는다(AI 출처를 끼워 넣지 못하게)
    if (rules.some((r) => r.source !== "rule" || r.case_id !== caseId || !r.rule_key?.startsWith(prefix))) {
      throw new ValidationError("규칙 확인 필요 형식이 올바르지 않습니다.");
    }
    guardPii(...rules.flatMap((r) => [r.title, r.why]));
    await this.withCase(caseId, (b) => {
      b.checks = mergeRuleChecks(b.checks, prefix, rules, this.now(), this.newId);
      return { result: undefined, audit: [this.entry(caseId, "규칙 확인 필요 갱신", prefix, undefined, { count: rules.length })] };
    });
  }

  // ---------- 6대 질문 ----------
  async saveCoreAnswer(caseId: string, answer: CoreAnswer): Promise<CoreAnswer> {
    if (answer.case_id !== caseId) throw new ValidationError("사례가 일치하지 않습니다.");
    const def = CORE_QUESTIONS.questions.find((d) => d.id === answer.question_id);
    if (!def) throw new ValidationError("알 수 없는 문항입니다.");
    const err = validateOptions(def, answer.options);
    if (err) throw new ValidationError(err);
    guardLen(LIMITS.line, "기타 메모", answer.other_note);
    guardPii(answer.other_note);
    const now = this.now();
    const saved: CoreAnswer = {
      ...answer,
      other_note: def.other && answer.options.includes(def.other) ? answer.other_note : null,
      confirmed_by: answer.status === "confirmed" ? this.actor : null,
      confirmed_at: answer.status === "confirmed" ? now : null,
      updated_at: now,
    };
    return this.withCase(caseId, (b) => {
      const before = b.core_answers.find((a) => a.question_id === answer.question_id);
      b.core_answers = [...b.core_answers.filter((a) => a.question_id !== answer.question_id), saved];
      const comp = [...b.analyses].reverse().find((a) => a.step === "w1" && a.result_json)?.result_json?.competencies ?? null;
      b.checks = mergeRuleChecks(b.checks, "core:", consistencyChecks(caseId, b.core_answers, comp), now, this.newId);
      return {
        result: saved,
        audit: [this.entry(caseId, "6대 질문 변경", answer.question_id,
          before ? { options: before.options, status: before.status } : { options: [], status: "unanswered" },
          { options: saved.options, status: saved.status })],
      };
    });
  }

  // ---------- 원장 ----------
  async saveLedger(caseId: string, ledger: Ledger): Promise<Ledger> {
    if (ledger.case_id !== caseId) throw new ValidationError("사례가 일치하지 않습니다.");
    guardLen(LIMITS.text, "원장 항목", ledger.goal, ledger.scope, ledger.driving, ledger.consent, ledger.pending, ...ledger.conds.flat(), ...ledger.excluded, ...ledger.confirmed.flat());
    guardPii(JSON.stringify(ledger));
    return this.withCase(caseId, (b) => {
      const before = b.ledger;
      b.ledger = { ...ledger, updated_at: this.now() };
      return { result: ledger, audit: [this.entry(caseId, "원장 변경", "ledger", before, ledger)] };
    });
  }
  async resolveGoalChange(caseId: string, accept: boolean) {
    await this.withCase(caseId, (b) => {
      const goal = b.pending_goal_change ?? "";
      if (accept && goal) {
        const base = b.iap_work?.values ?? IapFieldsSchema.parse({ ...latestIap(b) });
        b.iap_work = { values: { ...base, goal }, touched: [...new Set([...(b.iap_work?.touched ?? []), "goal"])] };
      }
      b.pending_goal_change = null;
      return { result: undefined, audit: [this.entry(caseId, accept ? "희망직무 변경 상담으로 반영" : "희망직무 변경 보류", goal)] };
    });
  }

  // ---------- 다음 상담 질문·코칭 ----------
  async saveQuestions(caseId: string, questions: QuestionItem[]) {
    guardLen(LIMITS.line, "질문", ...questions.map((q) => q.text));
    guardPii(...questions.map((q) => q.text));
    await this.withCase(caseId, (b) => {
      b.questions = questions;
      return { result: undefined, audit: [this.entry(caseId, "다음 상담 질문 변경", "questions", undefined, { count: questions.length })] };
    });
  }
  async logCoach(caseId: string, analysisId: string, card: { k: string; t: string; why: string; q: string }, action: "shown" | "adopted" | "closed" | "why") {
    await this.withCase(caseId, (b) => {
      b.coach_events.push({ id: this.newId(), analysis_id: analysisId, card: card.k, text: card.t, why: card.why, question: card.q, action, actor: this.actor, at: this.now() });
      if (action === "adopted" && !b.questions.some((q) => q.text === card.q)) b.questions.push({ id: this.newId(), text: card.q, source: "coach" });
      if (action === "closed" && !b.closed_coach.includes(card.k)) b.closed_coach.push(card.k);
      return { result: undefined, audit: action !== "shown" ? [this.entry(caseId, `코칭 ${action}`, card.k)] : [] };
    });
  }

  // ---------- IAP ----------
  async saveIapWork(caseId: string, values: IapFields, touched: string[]) {
    guardLen(LIMITS.text, "IAP 항목", ...iapTexts(values));
    guardPii(...iapTexts(values));
    await this.withCase(caseId, (b) => { b.iap_work = { values, touched }; return { result: undefined }; });
  }
  async saveIap(caseId: string, iapIn: IapFields): Promise<IapVersion> {
    const iap = IapFieldsSchema.parse(iapIn);
    guardLen(LIMITS.text, "IAP 항목", ...iapTexts(iap));
    guardPii(...iapTexts(iap));
    if (!iap.goal.trim()) throw new ValidationError("목표 직무를 입력하세요.");
    return this.withCase(caseId, (b) => {
      const prev = latestIap(b);
      if (prev && !iap.change_reason.trim()) throw new ValidationError("이전 버전이 있으면 변경사유를 입력해야 합니다.");
      const now = this.now();
      const ledger = promoteLedger(b.ledger, iap, now);
      const version: IapVersion = {
        ...iap, id: this.newId(), case_id: caseId, version: (prev?.version ?? 0) + 1,
        core_answers_snapshot: b.core_answers.filter((a) => a.status === "confirmed"),
        package: buildPackage(iap, ledger), created_by: this.actor, created_at: now,
      };
      b.iap_versions.push(version);
      b.ledger = ledger;
      b.iap_work = null;
      if (b.pending_goal_change === iap.goal) b.pending_goal_change = null;
      b.checks = mergeRuleChecks(b.checks, "rule:scope", scopeConflictChecks(caseId, iap.scope, ledger.excluded), now, this.newId);
      return { result: version, audit: [this.entry(caseId, "IAP 확정", `v${version.version}`, prev ?? undefined, version, iap.change_reason)] };
    });
  }

  // ---------- 공고·후보·문서 ----------
  async savePostings(caseId: string, postings: Posting[]) {
    await this.withCase(caseId, (b) => {
      const ids = new Set(postings.map((p) => p.id));
      b.postings = [...b.postings.filter((p) => !ids.has(p.id)), ...postings];
      return { result: undefined, audit: [this.entry(caseId, "공고 가져오기", postings.map((p) => p.id).join(","))] };
    });
  }
  async saveMatches(caseId: string, matches: Match[]) {
    if (matches.some((m) => m.case_id !== caseId)) throw new ValidationError("사례가 일치하지 않습니다.");
    await this.withCase(caseId, (b) => {
      b.matches = matches;
      return { result: undefined, audit: [this.entry(caseId, "후보표 저장", "matches", undefined, { count: matches.length })] };
    });
  }
  async selectMatch(caseId: string, postingId: string) {
    await this.withCase(caseId, (b) => {
      let selected = false;
      if (!b.matches.some((m) => m.posting_id === postingId)) throw new NotFoundError("후보를 찾을 수 없습니다.");
      b.matches = b.matches.map((m) => {
        if (m.posting_id !== postingId) return m;
        selected = !m.selected;
        return { ...m, selected, decided_by: this.actor };
      });
      return { result: undefined, audit: [this.entry(caseId, selected ? "알선 후보 선택" : "알선 후보 선택 해제", postingId)] };
    });
  }
  async saveDoc(caseId: string, key: string, title: string, body: string) {
    guardLen(LIMITS.doc, "문서 본문", body);
    guardLen(LIMITS.line, "문서 제목", title, key);
    guardPii(title, body);
    await this.withCase(caseId, (b) => {
      b.docs = [...b.docs.filter((d) => d.key !== key), { key, title, body, updated_at: this.now() }];
      return { result: undefined, audit: [this.entry(caseId, "문서 수정", key)] };
    });
  }
  async addNextAction(caseId: string, text: string, due: string) {
    if (!text.trim()) throw new ValidationError("다음 행동을 입력하세요.");
    guardLen(LIMITS.line, "다음 행동", text, due);
    guardPii(text);
    await this.withCase(caseId, (b) => {
      b.next_actions.push([text, due]);
      return { result: undefined, audit: [this.entry(caseId, "다음 행동 추가", text, undefined, { due })] };
    });
  }

  // ---------- 지원 결과·후속조치 ----------
  async saveApplication(caseId: string, app: Omit<Application, "id" | "case_id">): Promise<Application> {
    guardLen(LIMITS.line, "지원 결과", app.reason, app.job);
    guardPii(app.reason, app.job);
    if (!app.job.trim()) throw new ValidationError("직무(또는 공고)를 입력하세요.");
    if (!isValidYmd(app.at)) throw new ValidationError("날짜가 올바르지 않습니다.");
    const saved: Application = { ...app, id: this.newId(), case_id: caseId };
    return this.withCase(caseId, (b) => {
      b.applications.push(saved);
      // 서류탈락 반복 규칙(T7)
      b.checks = mergeRuleChecks(b.checks, "rule:reject:", rejectionChecks(caseId, b.applications), this.now(), this.newId);
      return { result: saved, audit: [this.entry(caseId, "지원 결과 기록", app.job, undefined, { result: app.result })] };
    });
  }
  async listFollowups(): Promise<Followup[]> {
    return this.store.loadFollowups();
  }
  async saveFollowup(f: NewFollowup): Promise<Followup> {
    guardLen(LIMITS.line, "후속조치", f.action);
    guardPii(f.action);
    // 담당자·기한 필수(불변 규칙 5)
    const full = FollowupSchema.safeParse({ ...f, id: this.newId(), status: "open", result: "", done_at: null, created_at: this.now() });
    if (!full.success) throw new ValidationError("후속조치는 무엇을·담당자·기한이 모두 있어야 저장됩니다.");
    if (!isValidYmd(full.data.due_date)) throw new ValidationError("기한 날짜가 올바르지 않습니다.");
    await this.store.loadCase(f.case_id); // 사례가 있어야 한다
    await this.store.commit({ followups: [full.data], audit: [this.entry(f.case_id, "후속조치 등록", f.action, undefined, { owner: f.owner, due: f.due_date })] });
    return full.data;
  }
  async completeFollowup(id: string, result: string): Promise<Followup> {
    if (!result.trim()) throw new ValidationError("완료 처리에는 결과 한 줄이 필요합니다.");
    guardLen(LIMITS.line, "결과", result);
    guardPii(result);
    const list = await this.store.loadFollowups();
    const f = list.find((x) => x.id === id);
    if (!f) throw new NotFoundError("후속조치를 찾을 수 없습니다.");
    const done: Followup = { ...f, status: "done", result: result.trim(), done_at: this.now() };
    await this.store.commit({ followups: [done], audit: [this.entry(f.case_id, "후속조치 완료", f.action, undefined, { result })] });
    return done;
  }

  // ---------- 취업·사후관리 ----------
  async getEmployments(): Promise<EmploymentStore> {
    return this.store.loadEmployments();
  }
  private async loadEmployment(employmentId: string) {
    const s = await this.store.loadEmployments();
    const emp = s.employments.find((x) => x.id === employmentId);
    if (!emp) throw new NotFoundError("취업 건을 찾을 수 없습니다.");
    return { s, emp };
  }
  async createEmployment(e: NewEmployment): Promise<Employment> {
    if (!e.start_date || !isValidYmd(e.start_date)) throw new ValidationError("실제 취업일을 입력하세요.");
    if (e.start_date > this.ctx.today) throw new ValidationError("미래 날짜는 취업일로 등록할 수 없습니다.");
    if (!e.company_alias.trim()) throw new ValidationError("취업처(가상명)를 입력하세요.");
    guardLen(LIMITS.line, "취업 정보", e.company_alias, e.job);
    guardLen(LIMITS.text, "취업 정보", e.conditions, e.note);
    guardPii(e.company_alias, e.job, e.conditions, e.note);
    await this.store.loadCase(e.case_id);
    const store = await this.store.loadEmployments();
    const now = this.now();
    const emp: Employment = {
      ...e, id: this.newId(), status: "active", end_date: null, end_reason: "", latest_verified_at: null,
      closed_at: null, created_at: now, updated_at: now,
    };
    // 등록 시 7개 회차를 함께 만든다
    const reviews = createReviews(emp.id, emp.start_date, store.reviews, now, this.newId);
    await this.store.commit({
      employments: [emp], reviews,
      audit: [this.entry(e.case_id, "취업자 등록", emp.company_alias, undefined, { start_date: emp.start_date, reviews: reviews.length })],
    });
    return emp;
  }
  async correctStartDate(employmentId: string, startDate: string, reason: string) {
    if (!isValidYmd(startDate) || startDate > this.ctx.today) throw new ValidationError("취업일은 오늘 이전의 올바른 날짜여야 합니다.");
    if (!reason.trim()) throw new ValidationError("정정 사유를 입력하세요.");
    guardLen(LIMITS.line, "정정 사유", reason);
    guardPii(reason);
    const { s, emp } = await this.loadEmployment(employmentId);
    const mineBefore = s.reviews.filter((r) => r.employment_id === employmentId);
    // 미완료 회차 예정일만 재계산
    const mine = recalcDueDates(mineBefore, startDate);
    await this.store.commit({
      employments: [{ ...emp, start_date: startDate, updated_at: this.now() }],
      reviews: changedRows(mineBefore, mine),
      audit: [this.entry(emp.case_id, "취업일 정정", employmentId, { start_date: emp.start_date }, { start_date: startDate }, reason)],
    });
  }
  async endEmployment(employmentId: string, endDate: string, reason: string) {
    if (!isValidYmd(endDate)) throw new ValidationError("퇴사일을 입력하세요.");
    if (!reason.trim()) throw new ValidationError("퇴사 사유를 입력하세요.");
    guardLen(LIMITS.line, "퇴사 사유", reason);
    guardPii(reason);
    const { s, emp } = await this.loadEmployment(employmentId);
    if (endDate < emp.start_date) throw new ValidationError("퇴사일이 취업일보다 빠릅니다.");
    const now = this.now();
    const mineBefore = s.reviews.filter((r) => r.employment_id === employmentId);
    const mine = cancelOpenReviews(mineBefore, now, this.actor);
    await this.store.commit({
      employments: [{ ...emp, status: "ended", end_date: endDate, end_reason: reason, updated_at: now }],
      reviews: changedRows(mineBefore, mine),
      audit: [this.entry(emp.case_id, "퇴사 확인", employmentId, { status: emp.status }, { status: "ended", end_date: endDate }, reason)],
    });
  }
  async closeEmployment(employmentId: string) {
    const { s, emp } = await this.loadEmployment(employmentId);
    // 종결은 상담사 확인으로만, canClose를 통과할 때만(불변 규칙 7)
    if (!canClose(emp, s.reviews)) throw new ValidationError("6개월 도래일 이후 6개월 회차의 재직 확인이 완료되어야 종결할 수 있습니다.");
    const now = this.now();
    await this.store.commit({
      employments: [{ ...emp, status: "closed", closed_at: now, updated_at: now }],
      audit: [this.entry(emp.case_id, "6개월 관리완료(종결 확인)", employmentId)],
    });
  }
  async saveRetentionReview(reviewIn: RetentionReview): Promise<RetentionReview> {
    const review = RetentionReviewSchema.parse({ ...reviewIn, updated_by: this.actor, updated_at: this.now() });
    const notes = [review.note, ...Object.values(review.checklist_json).map((e) => e.note)];
    guardLen(LIMITS.text, "사후관리 메모", ...notes);
    guardPii(...notes);
    if (review.confirmed_at && review.confirmed_at > this.ctx.today) throw new ValidationError("확인일은 미래일 수 없습니다.");
    if (review.status === "completed") {
      const problems = completionProblems(review, RETENTION_CHECKLIST);
      if (problems.length) throw new ValidationError(`완료할 수 없습니다: ${problems.join(", ")}`);
      review.completed_at = review.completed_at ?? this.now();
    }
    review.support_needed = Object.values(review.checklist_json).some((e) => e.status === "지원 필요");
    const s = await this.store.loadEmployments();
    const before = s.reviews.find((r) => r.id === review.id);
    if (!before) throw new NotFoundError("회차를 찾을 수 없습니다.");
    if (before.employment_id !== review.employment_id || before.milestone !== review.milestone) throw new ValidationError("회차 정보가 일치하지 않습니다.");
    if (before.status === "cancelled") throw new ValidationError("취소된 회차는 수정할 수 없습니다.");
    // 일정은 사용자가 바꾸지 않는다(정정은 correctStartDate로만)
    review.due_date = before.due_date;
    const emp = s.employments.find((e) => e.id === review.employment_id)!;
    const verified = review.employment_result === "재직 확인" && review.confirmed_at && (!emp.latest_verified_at || review.confirmed_at > emp.latest_verified_at);
    await this.store.commit({
      reviews: [review],
      employments: verified ? [{ ...emp, latest_verified_at: review.confirmed_at, updated_at: this.now() }] : [],
      audit: [this.entry(emp.case_id, "사후관리 기록", `${review.milestone}`, { status: before.status, result: before.employment_result }, { status: review.status, result: review.employment_result })],
    });
    return review;
  }
  async addRetentionContact(c: Omit<RetentionContact, "id" | "created_at">): Promise<RetentionContact> {
    guardLen(LIMITS.line, "연락 기록", c.note, c.result);
    guardPii(c.note, c.result);
    if (!isValidYmd(c.contacted_at)) throw new ValidationError("연락일이 올바르지 않습니다.");
    const s = await this.store.loadEmployments();
    const review = s.reviews.find((r) => r.id === c.review_id);
    if (!review) throw new NotFoundError("회차를 찾을 수 없습니다.");
    const emp = s.employments.find((e) => e.id === review.employment_id);
    const contact: RetentionContact = { ...c, id: this.newId(), created_at: this.now() };
    await this.store.commit({
      contacts: [contact],
      audit: [this.entry(emp?.case_id ?? null, "연락 기록", c.review_id, undefined, { method: c.method, result: c.result })],
    });
    return contact;
  }

  // ---------- 이력 ----------
  async appendAudit(entry: Omit<AuditEntry, "id" | "at" | "actor">) {
    guardPii(entry.reason, entry.target);
    await this.store.commit({ audit: [this.entry(entry.case_id, entry.action, entry.target, entry.before, entry.after, entry.reason)] });
  }
  async listAudit(caseId?: string): Promise<AuditEntry[]> {
    return this.store.loadAudit(caseId);
  }
  async resetAll() {
    await this.store.reset(seedData());
  }
}

export function summarize(b: CaseBundle, fus: Followup[], today: string): CaseSummary {
  const id = b.case.id;
  return {
    id, current_step: b.case.current_step, goal: b.ledger.goal, created_by: b.case.created_by,
    open_checks: b.checks.filter((c) => c.status !== "ok").length,
    overdue_followups: fus.filter((f) => f.case_id === id && isFollowupOverdue(f, today)).length,
    updated_at: b.case.updated_at, is_example: b.case.is_example,
    search_text: [id, b.ledger.goal, b.ledger.scope, ...b.ledger.conds.flat(), b.case.summary, ...b.applications.map((a) => `${a.job} ${a.result}`)].join(" "),
  };
}
