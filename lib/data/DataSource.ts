import type {
  Actor, Analysis, AnalysisResult, Application, AuditEntry, CaseBundle, CaseSummary, Check, CoreAnswer,
  Employment, EmploymentStore, Followup, IapFields, IapVersion, Input, Ledger, Match, Posting, Prefs,
  QuestionItem, RetentionContact, RetentionReview, Step,
} from "@/lib/domain/types";

export type CheckPatch = { status: Check["status"]; note?: string };
export type NewFollowup = Pick<Followup, "case_id" | "ref_type" | "ref_id" | "action" | "owner" | "due_date">;
export type NewEmployment = Pick<
  Employment,
  "case_id" | "application_id" | "start_date" | "company_alias" | "job" | "route" | "conditions" | "note" | "owner"
>;

/**
 * 저장 계층 교체 지점. R1: mock-source(localStorage), R2: api-source(Supabase).
 * 모든 쓰기 함수는 이력(appendAudit)을 함께 남긴다(불변 규칙 6).
 */
export interface DataSource {
  readonly mode: "mock" | "api";
  // 사례
  listCases(): Promise<CaseSummary[]>;
  getCase(id: string): Promise<CaseBundle>;
  createCase(): Promise<CaseSummary>;
  setStep(caseId: string, step: Step): Promise<void>;
  saveDraft(caseId: string, step: Step, body: string): Promise<void>;
  // 입력·분석
  saveInput(caseId: string, step: Step, body: string, kinds: string[]): Promise<Input>;
  saveAnalysis(caseId: string, step: Step, inputId: string, result: AnalysisResult | null, failed?: boolean): Promise<Analysis>;
  // 확인 필요
  updateCheck(caseId: string, id: string, patch: CheckPatch): Promise<Check>;
  upsertRuleChecks(caseId: string, step: Step, ruleChecks: Omit<Check, "id" | "updated_at" | "updated_by" | "note" | "status">[], prefix: string): Promise<void>;
  // 6대 질문
  saveCoreAnswer(caseId: string, answer: CoreAnswer): Promise<CoreAnswer>;
  // 원장
  saveLedger(caseId: string, ledger: Ledger): Promise<Ledger>;
  resolveGoalChange(caseId: string, accept: boolean): Promise<void>;
  // 다음 상담 질문·코칭
  saveQuestions(caseId: string, questions: QuestionItem[]): Promise<void>;
  logCoach(caseId: string, analysisId: string, card: { k: string; t: string; why: string; q: string }, action: "shown" | "adopted" | "closed" | "why"): Promise<void>;
  // IAP
  saveIapWork(caseId: string, values: IapFields, touched: string[]): Promise<void>;
  saveIap(caseId: string, iap: IapFields): Promise<IapVersion>;
  // 공고·후보·문서
  savePostings(caseId: string, postings: Posting[]): Promise<void>;
  saveMatches(caseId: string, matches: Match[]): Promise<void>;
  selectMatch(caseId: string, postingId: string): Promise<void>;
  saveDoc(caseId: string, key: string, title: string, body: string): Promise<void>;
  addNextAction(caseId: string, text: string, due: string): Promise<void>;
  // 지원 결과·후속조치
  saveApplication(caseId: string, app: Omit<Application, "id" | "case_id">): Promise<Application>;
  listFollowups(): Promise<Followup[]>;
  saveFollowup(f: NewFollowup): Promise<Followup>;
  completeFollowup(id: string, result: string): Promise<Followup>;
  // 취업·사후관리
  getEmployments(): Promise<EmploymentStore>;
  createEmployment(e: NewEmployment): Promise<Employment>;
  correctStartDate(employmentId: string, startDate: string, reason: string): Promise<void>;
  endEmployment(employmentId: string, endDate: string, reason: string): Promise<void>;
  closeEmployment(employmentId: string): Promise<void>;
  saveRetentionReview(review: RetentionReview): Promise<RetentionReview>;
  addRetentionContact(c: Omit<RetentionContact, "id" | "created_at">): Promise<RetentionContact>;
  // 이력·설정
  appendAudit(entry: Omit<AuditEntry, "id" | "at" | "actor"> & { actor?: Actor }): Promise<void>;
  listAudit(caseId?: string): Promise<AuditEntry[]>;
  getPrefs(): Prefs;
  setPrefs(p: Partial<Prefs>): void;
  consumeNotices(): string[];
  resetAll(): Promise<void>;
}
