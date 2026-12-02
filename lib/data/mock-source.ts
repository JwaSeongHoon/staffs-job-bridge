// R1 DataSource: 시드 + localStorage(키 접두어 stepup:v1:). 모든 쓰기는 이력(audit)을 함께 남긴다.
import { z } from "zod";
import { CORE_QUESTIONS, RETENTION_CHECKLIST } from "@/lib/config";
import { isValidYmd, nowIso } from "@/lib/dates";
import { applyAnalysis, latestIap } from "@/lib/domain/apply";
import { validateOptions } from "@/lib/domain/core-questions";
import {
  canClose, cancelOpenReviews, completionProblems, createReviews, recalcDueDates,
} from "@/lib/domain/retention";
import {
  buildPackage, consistencyChecks, iapTexts, isFollowupOverdue, mergeRuleChecks, promoteLedger, rejectionChecks, scopeConflictChecks,
} from "@/lib/domain/rules";
import {
  AuditEntrySchema, CaseBundleSchema, EmploymentStoreSchema, FollowupSchema, IapFieldsSchema, PrefsSchema, RetentionReviewSchema,
} from "@/lib/domain/schemas";
import type {
  Actor, Analysis, AuditEntry, CaseBundle, CaseSummary, Check, CoreAnswer, EmploymentStore, Followup, Prefs,
} from "@/lib/domain/types";
import { findPiiIn, piiMessage } from "@/lib/guard";
import { newId } from "@/lib/id";
import { parsePostings } from "@/lib/jobs/paste";
import { getToday } from "@/lib/today";
import type { DataSource } from "./DataSource";
import { emptyBundle, seedBundles, seedEmployments, seedFollowups } from "./mock/seed";

const P = "stepup:v1:";
const K = {
  cases: `${P}cases`,
  case: (id: string) => `${P}case:${id}`,
  followups: `${P}followups`,
  employments: `${P}employments`,
  audit: `${P}audit`,
  prefs: `${P}prefs`,
};

export class ValidationError extends Error {}
export class StorageError extends Error {}

function guardPii(...texts: (string | null | undefined)[]) {
  const kinds = findPiiIn(...texts);
  if (kinds.length) throw new ValidationError(piiMessage(kinds));
}

export class MockSource implements DataSource {
  readonly mode = "mock" as const;
  private notices: string[] = [];

  // ---------- 저장소 ----------
  private get ls(): Storage {
    if (typeof window === "undefined") throw new Error("브라우저에서만 사용할 수 있습니다.");
    return window.localStorage;
  }
  private read(key: string): unknown {
    const raw = this.ls.getItem(key);
    if (raw == null) return undefined;
    try { return JSON.parse(raw); } catch { return Symbol.for("corrupt"); }
  }
  private write(key: string, value: unknown) {
    try {
      this.ls.setItem(key, JSON.stringify(value));
    } catch {
      throw new StorageError("저장하지 못했습니다(저장 공간 부족 등). 일부 변경이 반영되지 않았을 수 있습니다.");
    }
  }
  private ensureSeed() {
    if (this.ls.getItem(K.cases) != null) return;
    const bundles = seedBundles();
    for (const b of bundles) this.write(K.case(b.case.id), b);
    this.write(K.cases, bundles.map((b) => b.case.id));
    this.write(K.followups, seedFollowups());
    this.write(K.employments, seedEmployments());
    this.write(K.audit, []);
  }
  private caseIds(): string[] {
    this.ensureSeed();
    const v = z.array(z.string()).safeParse(this.read(K.cases));
    if (v.success) return v.data;
    this.notices.push("사례 목록이 손상되어 시드 사례 목록으로 되돌렸습니다.");
    const ids = seedBundles().map((b) => b.case.id);
    this.write(K.cases, ids);
    return ids;
  }
  private actor(): Actor {
    return this.getPrefs().role;
  }

  private loadBundle(id: string): CaseBundle {
    this.ensureSeed();
    const raw = this.read(K.case(id));
    const parsed = CaseBundleSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const seed = seedBundles().find((b) => b.case.id === id);
    if (seed) {
      this.write(K.case(id), seed);
      this.notices.push(`${id} 사례 데이터가 손상되어 시드로 되돌렸습니다.`);
      return seed;
    }
    if (raw === undefined) throw new ValidationError(`${id} 사례를 찾을 수 없습니다.`);
    const fresh = emptyBundle(id, this.actor(), false);
    this.write(K.case(id), fresh);
    this.notices.push(`${id} 사례 데이터가 손상되어 빈 사례로 되돌렸습니다.`);
    return fresh;
  }
  private saveBundle(b: CaseBundle) {
    b.case.updated_at = nowIso();
    this.write(K.case(b.case.id), CaseBundleSchema.parse(b));
  }
  private update(caseId: string, fn: (b: CaseBundle) => CaseBundle | void): CaseBundle {
    const b = this.loadBundle(caseId);
    const out = fn(b) ?? b;
    this.saveBundle(out);
    return out;
  }
  private loadFollowups(): Followup[] {
    this.ensureSeed();
    const v = z.array(FollowupSchema).safeParse(this.read(K.followups));
    if (v.success) return v.data;
    this.notices.push("후속조치 데이터가 손상되어 시드로 되돌렸습니다.");
    const s = seedFollowups();
    this.write(K.followups, s);
    return s;
  }
  private loadEmployments(): EmploymentStore {
    this.ensureSeed();
    const v = EmploymentStoreSchema.safeParse(this.read(K.employments));
    if (v.success) return v.data;
    this.notices.push("취업·사후관리 데이터가 손상되어 시드로 되돌렸습니다.");
    const s = seedEmployments();
    this.write(K.employments, s);
    return s;
  }
  private audit(caseId: string | null, action: string, target: string, before?: unknown, after?: unknown, reason = "") {
    const list = z.array(AuditEntrySchema).safeParse(this.read(K.audit));
    const entries = list.success ? list.data : [];
    entries.push({ id: newId(), case_id: caseId, actor: this.actor(), action, target, before, after, reason, at: nowIso() });
    this.write(K.audit, entries.slice(-2000));
  }

  // ---------- 사례 ----------
  async listCases(): Promise<CaseSummary[]> {
    const fus = this.loadFollowups();
    const today = getToday();
    return this.caseIds().map((id) => {
      const b = this.loadBundle(id);
      return {
        id, current_step: b.case.current_step, goal: b.ledger.goal, created_by: b.case.created_by,
        open_checks: b.checks.filter((c) => c.status !== "ok").length,
        overdue_followups: fus.filter((f) => f.case_id === id && isFollowupOverdue(f, today)).length,
        updated_at: b.case.updated_at, is_example: b.case.is_example,
        search_text: [id, b.ledger.goal, b.ledger.scope, ...b.ledger.conds.flat(), b.case.summary, ...b.applications.map((a) => `${a.job} ${a.result}`)].join(" "),
      };
    });
  }
  async getCase(id: string) { return this.loadBundle(id); }
  async createCase(): Promise<CaseSummary> {
    const ids = this.caseIds();
    const max = ids.filter((i) => /^N\d+$/.test(i)).map((i) => +i.slice(1)).reduce((a, b) => Math.max(a, b), 0);
    const id = `N${String(max + 1).padStart(2, "0")}`;
    const b = emptyBundle(id, this.actor(), false, nowIso());
    this.write(K.case(id), b);
    this.write(K.cases, [...ids, id]);
    this.audit(id, "사례 생성", id);
    return (await this.listCases()).find((c) => c.id === id)!;
  }
  async setStep(caseId: string, step: CaseBundle["case"]["current_step"]) {
    this.update(caseId, (b) => { b.case.current_step = step; });
    this.setPrefs({ last_case_id: caseId });
  }
  async saveDraft(caseId: string, step: "w1" | "w2" | "w3", body: string) {
    guardPii(body);
    this.update(caseId, (b) => { b.drafts[step] = body; });
  }

  // ---------- 입력·분석 ----------
  async saveInput(caseId: string, step: CaseBundle["case"]["current_step"], body: string, kinds: string[]) {
    guardPii(body);
    const input = { id: newId(), case_id: caseId, step, body, kinds, created_by: this.actor(), created_at: nowIso() };
    this.update(caseId, (b) => { b.inputs.push(input); b.drafts[step] = body; });
    this.audit(caseId, "자료 입력", step, undefined, { kinds });
    return input;
  }
  async saveAnalysis(caseId: string, step: CaseBundle["case"]["current_step"], inputId: string, result: Analysis["result_json"], failed = false) {
    const analysis: Analysis = { id: newId(), case_id: caseId, step, input_id: inputId, ai_status: failed ? "failed" : "done", result_json: failed ? null : result, created_at: nowIso() };
    this.update(caseId, (b) => {
      const body = b.inputs.find((i) => i.id === inputId)?.body ?? "";
      const postings = step === "w3" ? parsePostings(body, "paste", nowIso()) : [];
      const next = applyAnalysis(b, analysis, postings, CORE_QUESTIONS.questions, nowIso(), newId);
      for (const c of result?.coach ?? []) next.coach_events.push({ id: newId(), analysis_id: analysis.id, card: c.k, text: c.t, why: c.why, question: c.q, action: "shown", actor: this.actor(), at: nowIso() });
      return next;
    });
    this.audit(caseId, failed ? "AI 분석 실패" : "AI 분석", step, undefined, { analysis_id: analysis.id });
    return analysis;
  }

  // ---------- 확인 필요 ----------
  async updateCheck(caseId: string, id: string, patch: { status: Check["status"]; note?: string }) {
    const note = patch.note?.trim() ?? "";
    if (patch.status === "ok" && !note) throw new ValidationError("확인 결과 한 줄을 입력해야 확인됨으로 저장됩니다.");
    guardPii(note);
    let before: Check | undefined;
    let after: Check | undefined;
    this.update(caseId, (b) => {
      const i = b.checks.findIndex((c) => c.id === id);
      if (i < 0) throw new ValidationError("확인 필요 항목을 찾을 수 없습니다.");
      before = b.checks[i];
      after = { ...before, status: patch.status, note: patch.status === "open" ? "" : note, updated_by: this.actor(), updated_at: nowIso() };
      b.checks[i] = after;
      b.ledger.confirmed = b.ledger.confirmed.filter(([t]) => t !== before!.title);
      if (patch.status === "ok") {
        b.ledger.confirmed.push([before.title, note]);
        if (before.step === "w3") b.next_actions.push([`확인: ${before.title} — ${note}`, getToday()]);
      }
      b.ledger.updated_at = nowIso();
    });
    const label = { open: "확인 필요 되돌리기", ok: "확인 필요 확인", hold: "확인 필요 보류" }[patch.status];
    this.audit(caseId, label, before!.title, { status: before!.status, note: before!.note }, { status: after!.status, note: after!.note }, note);
    return after!;
  }
  async upsertRuleChecks(caseId: string, _step: CaseBundle["case"]["current_step"], rules: Parameters<DataSource["upsertRuleChecks"]>[2], prefix: string) {
    this.update(caseId, (b) => { b.checks = mergeRuleChecks(b.checks, prefix, rules, nowIso(), newId); });
  }

  // ---------- 6대 질문 ----------
  async saveCoreAnswer(caseId: string, answer: CoreAnswer) {
    const def = CORE_QUESTIONS.questions.find((d) => d.id === answer.question_id);
    if (!def) throw new ValidationError("알 수 없는 문항입니다.");
    const err = validateOptions(def, answer.options);
    if (err) throw new ValidationError(err);
    guardPii(answer.other_note);
    const now = nowIso();
    let before: CoreAnswer | undefined;
    const saved: CoreAnswer = {
      ...answer,
      other_note: def.other && answer.options.includes(def.other) ? answer.other_note : null,
      confirmed_by: answer.status === "confirmed" ? this.actor() : null,
      confirmed_at: answer.status === "confirmed" ? now : null,
      updated_at: now,
    };
    this.update(caseId, (b) => {
      before = b.core_answers.find((a) => a.question_id === answer.question_id);
      b.core_answers = [...b.core_answers.filter((a) => a.question_id !== answer.question_id), saved];
      const comp = [...b.analyses].reverse().find((a) => a.step === "w1" && a.result_json)?.result_json?.competencies ?? null;
      b.checks = mergeRuleChecks(b.checks, "core:", consistencyChecks(caseId, b.core_answers, comp), now, newId);
    });
    this.audit(caseId, "6대 질문 변경", answer.question_id,
      before ? { options: before.options, status: before.status } : { options: [], status: "unanswered" },
      { options: saved.options, status: saved.status });
    return saved;
  }

  // ---------- 원장 ----------
  async saveLedger(caseId: string, ledger: CaseBundle["ledger"]) {
    guardPii(JSON.stringify(ledger));
    let before: unknown;
    this.update(caseId, (b) => { before = b.ledger; b.ledger = { ...ledger, updated_at: nowIso() }; });
    this.audit(caseId, "원장 변경", "ledger", before, ledger);
    return ledger;
  }
  async resolveGoalChange(caseId: string, accept: boolean) {
    let goal = "";
    this.update(caseId, (b) => {
      goal = b.pending_goal_change ?? "";
      if (accept && goal) {
        const base = b.iap_work?.values ?? IapFieldsSchema.parse({ ...latestIap(b) });
        b.iap_work = { values: { ...base, goal }, touched: [...new Set([...(b.iap_work?.touched ?? []), "goal"])] };
      }
      b.pending_goal_change = null;
    });
    this.audit(caseId, accept ? "희망직무 변경 상담으로 반영" : "희망직무 변경 보류", goal);
  }

  // ---------- 다음 상담 질문·코칭 ----------
  async saveQuestions(caseId: string, questions: CaseBundle["questions"]) {
    guardPii(...questions.map((q) => q.text));
    this.update(caseId, (b) => { b.questions = questions; });
  }
  async logCoach(caseId: string, analysisId: string, card: { k: string; t: string; why: string; q: string }, action: "shown" | "adopted" | "closed" | "why") {
    this.update(caseId, (b) => {
      b.coach_events.push({ id: newId(), analysis_id: analysisId, card: card.k, text: card.t, why: card.why, question: card.q, action, actor: this.actor(), at: nowIso() });
      if (action === "adopted" && !b.questions.some((q) => q.text === card.q)) b.questions.push({ id: newId(), text: card.q, source: "coach" });
      if (action === "closed" && !b.closed_coach.includes(card.k)) b.closed_coach.push(card.k);
    });
    if (action !== "shown") this.audit(caseId, `코칭 ${action}`, card.k);
  }

  // ---------- IAP ----------
  async saveIapWork(caseId: string, values: z.infer<typeof IapFieldsSchema>, touched: string[]) {
    guardPii(...iapTexts(values));
    this.update(caseId, (b) => { b.iap_work = { values, touched }; });
  }
  async saveIap(caseId: string, iapIn: z.infer<typeof IapFieldsSchema>) {
    const iap = IapFieldsSchema.parse(iapIn);
    guardPii(...iapTexts(iap));
    const b0 = this.loadBundle(caseId);
    const prev = latestIap(b0);
    if (prev && !iap.change_reason.trim()) throw new ValidationError("이전 버전이 있으면 변경사유를 입력해야 합니다.");
    if (!iap.goal.trim()) throw new ValidationError("목표 직무를 입력하세요.");
    const now = nowIso();
    let version!: CaseBundle["iap_versions"][number];
    this.update(caseId, (b) => {
      const ledger = promoteLedger(b.ledger, iap, now);
      version = {
        ...iap, id: newId(), case_id: caseId, version: (prev?.version ?? 0) + 1,
        core_answers_snapshot: b.core_answers.filter((a) => a.status === "confirmed"),
        package: buildPackage(iap, ledger), created_by: this.actor(), created_at: now,
      };
      b.iap_versions.push(version);
      b.ledger = ledger;
      b.iap_work = null;
      if (b.pending_goal_change === iap.goal) b.pending_goal_change = null;
      b.checks = mergeRuleChecks(b.checks, "rule:scope", scopeConflictChecks(caseId, iap.scope, ledger.excluded), now, newId);
    });
    this.audit(caseId, "IAP 확정", `v${version.version}`, prev ?? undefined, version, iap.change_reason);
    return version;
  }

  // ---------- 공고·후보·문서 ----------
  async savePostings(caseId: string, postings: CaseBundle["postings"]) {
    this.update(caseId, (b) => {
      const ids = new Set(postings.map((p) => p.id));
      b.postings = [...b.postings.filter((p) => !ids.has(p.id)), ...postings];
    });
    this.audit(caseId, "공고 가져오기", postings.map((p) => p.id).join(","));
  }
  async saveMatches(caseId: string, matches: CaseBundle["matches"]) {
    this.update(caseId, (b) => { b.matches = matches; });
  }
  async selectMatch(caseId: string, postingId: string) {
    let selected = false;
    this.update(caseId, (b) => {
      b.matches = b.matches.map((m) => {
        if (m.posting_id !== postingId) return m;
        selected = !m.selected;
        return { ...m, selected, decided_by: this.actor() };
      });
    });
    this.audit(caseId, selected ? "알선 후보 선택" : "알선 후보 선택 해제", postingId);
  }
  async saveDoc(caseId: string, key: string, title: string, body: string) {
    guardPii(body);
    this.update(caseId, (b) => {
      b.docs = [...b.docs.filter((d) => d.key !== key), { key, title, body, updated_at: nowIso() }];
    });
    this.audit(caseId, "문서 수정", key);
  }
  async addNextAction(caseId: string, text: string, due: string) {
    guardPii(text);
    this.update(caseId, (b) => { b.next_actions.push([text, due]); });
  }

  // ---------- 지원 결과·후속조치 ----------
  async saveApplication(caseId: string, app: Omit<CaseBundle["applications"][number], "id" | "case_id">) {
    guardPii(app.reason, app.job);
    if (!app.job.trim()) throw new ValidationError("직무(또는 공고)를 입력하세요.");
    const saved = { ...app, id: newId(), case_id: caseId };
    this.update(caseId, (b) => {
      b.applications.push(saved);
      b.checks = mergeRuleChecks(b.checks, "rule:reject:", rejectionChecks(caseId, b.applications), nowIso(), newId);
    });
    this.audit(caseId, "지원 결과 기록", app.job, undefined, { result: app.result });
    return saved;
  }
  async listFollowups() { return this.loadFollowups(); }
  async saveFollowup(f: Parameters<DataSource["saveFollowup"]>[0]) {
    guardPii(f.action);
    const full = FollowupSchema.safeParse({ ...f, id: newId(), status: "open", result: "", done_at: null, created_at: nowIso() });
    if (!full.success) throw new ValidationError("후속조치는 무엇을·담당자·기한이 모두 있어야 저장됩니다.");
    if (!isValidYmd(full.data.due_date)) throw new ValidationError("기한 날짜가 올바르지 않습니다.");
    this.write(K.followups, [...this.loadFollowups(), full.data]);
    this.audit(f.case_id, "후속조치 등록", f.action, undefined, { owner: f.owner, due: f.due_date });
    return full.data;
  }
  async completeFollowup(id: string, result: string) {
    if (!result.trim()) throw new ValidationError("완료 처리에는 결과 한 줄이 필요합니다.");
    guardPii(result);
    const list = this.loadFollowups();
    const i = list.findIndex((f) => f.id === id);
    if (i < 0) throw new ValidationError("후속조치를 찾을 수 없습니다.");
    list[i] = { ...list[i], status: "done", result: result.trim(), done_at: nowIso() };
    this.write(K.followups, list);
    this.audit(list[i].case_id, "후속조치 완료", list[i].action, undefined, { result });
    return list[i];
  }

  // ---------- 취업·사후관리 ----------
  async getEmployments() { return this.loadEmployments(); }
  async createEmployment(e: Parameters<DataSource["createEmployment"]>[0]) {
    const today = getToday();
    if (!e.start_date || !isValidYmd(e.start_date)) throw new ValidationError("실제 취업일을 입력하세요.");
    if (e.start_date > today) throw new ValidationError("미래 날짜는 취업일로 등록할 수 없습니다.");
    if (!e.company_alias.trim()) throw new ValidationError("취업처(가상명)를 입력하세요.");
    guardPii(e.company_alias, e.job, e.conditions, e.note);
    const store = this.loadEmployments();
    const now = nowIso();
    const emp = {
      ...e, id: newId(), status: "active" as const, end_date: null, end_reason: "", latest_verified_at: null,
      closed_at: null, created_at: now, updated_at: now,
    };
    const reviews = createReviews(emp.id, emp.start_date, store.reviews, now, newId);
    this.write(K.employments, { ...store, employments: [...store.employments, emp], reviews: [...store.reviews, ...reviews] });
    this.audit(e.case_id, "취업자 등록", emp.company_alias, undefined, { start_date: emp.start_date, reviews: reviews.length });
    return emp;
  }
  async correctStartDate(employmentId: string, startDate: string, reason: string) {
    if (!isValidYmd(startDate) || startDate > getToday()) throw new ValidationError("취업일은 오늘 이전의 올바른 날짜여야 합니다.");
    if (!reason.trim()) throw new ValidationError("정정 사유를 입력하세요.");
    const s = this.loadEmployments();
    const emp = s.employments.find((x) => x.id === employmentId);
    if (!emp) throw new ValidationError("취업 건을 찾을 수 없습니다.");
    const before = emp.start_date;
    const mine = recalcDueDates(s.reviews.filter((r) => r.employment_id === employmentId), startDate);
    this.write(K.employments, {
      ...s,
      employments: s.employments.map((x) => (x.id === employmentId ? { ...x, start_date: startDate, updated_at: nowIso() } : x)),
      reviews: [...s.reviews.filter((r) => r.employment_id !== employmentId), ...mine],
    });
    this.audit(emp.case_id, "취업일 정정", employmentId, { start_date: before }, { start_date: startDate }, reason);
  }
  async endEmployment(employmentId: string, endDate: string, reason: string) {
    if (!isValidYmd(endDate)) throw new ValidationError("퇴사일을 입력하세요.");
    if (!reason.trim()) throw new ValidationError("퇴사 사유를 입력하세요.");
    guardPii(reason);
    const s = this.loadEmployments();
    const emp = s.employments.find((x) => x.id === employmentId);
    if (!emp) throw new ValidationError("취업 건을 찾을 수 없습니다.");
    if (endDate < emp.start_date) throw new ValidationError("퇴사일이 취업일보다 빠릅니다.");
    const now = nowIso();
    const mine = cancelOpenReviews(s.reviews.filter((r) => r.employment_id === employmentId), now, this.actor());
    this.write(K.employments, {
      ...s,
      employments: s.employments.map((x) => (x.id === employmentId ? { ...x, status: "ended" as const, end_date: endDate, end_reason: reason, updated_at: now } : x)),
      reviews: [...s.reviews.filter((r) => r.employment_id !== employmentId), ...mine],
    });
    this.audit(emp.case_id, "퇴사 확인", employmentId, { status: emp.status }, { status: "ended", end_date: endDate }, reason);
  }
  async closeEmployment(employmentId: string) {
    const s = this.loadEmployments();
    const emp = s.employments.find((x) => x.id === employmentId);
    if (!emp) throw new ValidationError("취업 건을 찾을 수 없습니다.");
    if (!canClose(emp, s.reviews)) throw new ValidationError("6개월 도래일 이후 6개월 회차의 재직 확인이 완료되어야 종결할 수 있습니다.");
    const now = nowIso();
    this.write(K.employments, { ...s, employments: s.employments.map((x) => (x.id === employmentId ? { ...x, status: "closed" as const, closed_at: now, updated_at: now } : x)) });
    this.audit(emp.case_id, "6개월 관리완료(종결 확인)", employmentId);
  }
  async saveRetentionReview(reviewIn: Parameters<DataSource["saveRetentionReview"]>[0]) {
    const review = RetentionReviewSchema.parse({ ...reviewIn, updated_by: this.actor(), updated_at: nowIso() });
    guardPii(review.note, ...Object.values(review.checklist_json).map((e) => e.note));
    if (review.confirmed_at && review.confirmed_at > getToday()) throw new ValidationError("확인일은 미래일 수 없습니다.");
    if (review.status === "completed") {
      const problems = completionProblems(review, RETENTION_CHECKLIST);
      if (problems.length) throw new ValidationError(`완료할 수 없습니다: ${problems.join(", ")}`);
      review.completed_at = review.completed_at ?? nowIso();
    }
    review.support_needed = Object.values(review.checklist_json).some((e) => e.status === "지원 필요");
    const s = this.loadEmployments();
    const before = s.reviews.find((r) => r.id === review.id);
    if (!before) throw new ValidationError("회차를 찾을 수 없습니다.");
    if (before.status === "cancelled") throw new ValidationError("취소된 회차는 수정할 수 없습니다.");
    const emp = s.employments.find((e) => e.id === review.employment_id)!;
    const verified = review.employment_result === "재직 확인" && review.confirmed_at && (!emp.latest_verified_at || review.confirmed_at > emp.latest_verified_at);
    this.write(K.employments, {
      ...s,
      reviews: s.reviews.map((r) => (r.id === review.id ? review : r)),
      employments: verified ? s.employments.map((e) => (e.id === emp.id ? { ...e, latest_verified_at: review.confirmed_at, updated_at: nowIso() } : e)) : s.employments,
    });
    this.audit(emp.case_id, "사후관리 기록", `${review.milestone}`, { status: before.status, result: before.employment_result }, { status: review.status, result: review.employment_result });
    return review;
  }
  async addRetentionContact(c: Parameters<DataSource["addRetentionContact"]>[0]) {
    guardPii(c.note);
    const s = this.loadEmployments();
    const contact = { ...c, id: newId(), created_at: nowIso() };
    this.write(K.employments, { ...s, contacts: [...s.contacts, contact] });
    const emp = s.employments.find((e) => s.reviews.some((r) => r.id === c.review_id && r.employment_id === e.id));
    this.audit(emp?.case_id ?? null, "연락 기록", c.review_id, undefined, { method: c.method, result: c.result });
    return contact;
  }

  // ---------- 이력·설정 ----------
  async appendAudit(entry: Omit<AuditEntry, "id" | "at" | "actor"> & { actor?: Actor }) {
    this.audit(entry.case_id, entry.action, entry.target, entry.before, entry.after, entry.reason);
  }
  async listAudit(caseId?: string) {
    const v = z.array(AuditEntrySchema).safeParse(this.read(K.audit));
    const all = v.success ? v.data : [];
    return caseId ? all.filter((a) => a.case_id === caseId) : all;
  }
  getPrefs(): Prefs {
    if (typeof window === "undefined") return PrefsSchema.parse({});
    const v = PrefsSchema.safeParse(this.read(K.prefs) ?? {});
    return v.success ? v.data : PrefsSchema.parse({});
  }
  setPrefs(p: Partial<Prefs>) {
    this.write(K.prefs, { ...this.getPrefs(), ...p });
  }
  consumeNotices() {
    const n = this.notices;
    this.notices = [];
    return n;
  }
  async resetAll() {
    const prefs = this.getPrefs();
    Object.keys(this.ls).filter((k) => k.startsWith(P)).forEach((k) => this.ls.removeItem(k));
    this.ensureSeed();
    this.write(K.prefs, { ...prefs, last_case_id: null });
  }
}
