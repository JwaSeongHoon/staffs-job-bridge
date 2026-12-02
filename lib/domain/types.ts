import type { z } from "zod";
import type * as S from "./schemas";

export type Step = z.infer<typeof S.StepSchema>;
export type Actor = z.infer<typeof S.ActorSchema>;
export type LedgerCertainty = z.infer<typeof S.LedgerCertaintySchema>;
export type CompetencyCertainty = z.infer<typeof S.CompetencyCertaintySchema>;
export type AnalysisResult = z.infer<typeof S.AnalysisResultSchema>;
export type Case = z.infer<typeof S.CaseSchema>;
export type Ledger = z.infer<typeof S.LedgerSchema>;
export type Input = z.infer<typeof S.InputSchema>;
export type Analysis = z.infer<typeof S.AnalysisSchema>;
export type CompetencyItem = z.infer<typeof S.CompetencyItemSchema>;
export type CoreStatus = z.infer<typeof S.CoreStatusSchema>;
export type CoreAnswer = z.infer<typeof S.CoreAnswerSchema>;
export type Check = z.infer<typeof S.CheckSchema>;
export type CoachEvent = z.infer<typeof S.CoachEventSchema>;
export type CondFlag = z.infer<typeof S.CondFlagSchema>;
export type IapPackage = z.infer<typeof S.PackageSchema>;
export type IapFields = z.infer<typeof S.IapFieldsSchema>;
export type IapVersion = z.infer<typeof S.IapVersionSchema>;
export type Posting = z.infer<typeof S.PostingSchema>;
export type Match = z.infer<typeof S.MatchSchema>;
export type Application = z.infer<typeof S.ApplicationSchema>;
export type ApplicationResult = Application["result"];
export type Followup = z.infer<typeof S.FollowupSchema>;
export type Milestone = z.infer<typeof S.MilestoneSchema>;
export type Employment = z.infer<typeof S.EmploymentSchema>;
export type ItemStatus = z.infer<typeof S.ItemStatusSchema>;
export type ChecklistEntry = z.infer<typeof S.ChecklistEntrySchema>;
export type ReviewStatus = z.infer<typeof S.ReviewStatusSchema>;
export type ContactMethod = z.infer<typeof S.ContactMethodSchema>;
export type EmploymentResult = z.infer<typeof S.EmploymentResultSchema>;
export type RetentionReview = z.infer<typeof S.RetentionReviewSchema>;
export type RetentionContact = z.infer<typeof S.RetentionContactSchema>;
export type AuditEntry = z.infer<typeof S.AuditEntrySchema>;
export type QuestionItem = z.infer<typeof S.QuestionItemSchema>;
export type CaseDoc = z.infer<typeof S.DocSchema>;
export type CaseBundle = z.infer<typeof S.CaseBundleSchema>;
export type EmploymentStore = z.infer<typeof S.EmploymentStoreSchema>;
export type Prefs = z.infer<typeof S.PrefsSchema>;
export type CoreQuestionDef = z.infer<typeof S.CoreQuestionDefSchema>;
export type CoreQuestionsFile = z.infer<typeof S.CoreQuestionsFileSchema>;
export type RetentionChecklistFile = z.infer<typeof S.RetentionChecklistFileSchema>;
export type CoachCard = z.infer<typeof S.CoachCardSchema>;

export const STEP_LABEL: Record<Step, string> = { w1: "① 초기상담", w2: "② IAP 수립", w3: "③ 알선·후속" };

export interface CaseSummary {
  id: string;
  current_step: Step;
  goal: string;
  open_checks: number;
  overdue_followups: number;
  updated_at: string;
  created_by: Actor;
  is_example: boolean;
  search_text: string;
}

/** 공고 검색 요청: 구직자 정보는 넣지 않는다(FR-7). 직무 키워드·지역·임금 범위만. */
export interface JobQuery {
  keyword: string;
  region?: string;
  wageMin?: number;
  wageMax?: number;
}

/** AI 분석 요청: 민감 정보는 buildAnalyzeRequest에서 걸러진 뒤에만 들어온다. */
export interface AnalyzeRequest {
  caseId: string;
  step: Step;
  body: string;
  ledger: Omit<Ledger, "case_id" | "updated_at">;
  core_answers: { question_id: string; options: string[] }[];
  postings?: Posting[];
}
