// 저장 API(R2, PRD §13.4). 경로 → DataSource 함수. app/api/[...path]/route.ts가 이 함수를 부른다.
// 저장소는 주입받는다(Supabase 또는 시험용 메모리 저장소). 업무 규칙은 CaseService가 서버에서 다시 적용한다.
import { z } from "zod";
import { CaseService, type Store } from "@/lib/data/service";
import {
  ApplicationSchema, CheckSchema, CoreAnswerSchema, EmploymentSchema, FollowupSchema, IapFieldsSchema, LedgerSchema, MatchSchema,
  PostingSchema, QuestionItemSchema, RetentionContactSchema, RetentionReviewSchema, StepSchema, AnalysisResultSchema,
} from "@/lib/domain/schemas";
import { HttpError, ok, type ApiResult } from "./http";

export interface ApiRequest {
  method: string;
  path: string[];
  query: URLSearchParams;
  body: unknown;
}
export interface ApiDeps {
  store: Store;
  actor: import("@/lib/domain/types").Actor;
  today: string;
  allowReset: boolean;
}

// ---------- 요청 본문 스키마(모르는 필드는 거부: .strict()) ----------
const Empty = z.object({}).strict().optional();
const Id = z.string().min(1).max(200);
const StepPatch = z.union([
  z.object({ current_step: StepSchema }).strict(),
  z.object({ draft: z.object({ step: StepSchema, body: z.string() }).strict() }).strict(),
]);
const InputBody = z.object({ step: StepSchema, body: z.string(), kinds: z.array(z.string().max(50)).max(20) }).strict();
export const AnalysisMetaSchema = z.object({
  model: z.string().max(100).nullable(),
  usage: z.record(z.string(), z.number()).nullable(),
  latency_ms: z.number().int().nonnegative().nullable(),
  error_code: z.string().max(50).nullable(),
}).strict();
const AnalysisBody = z.object({
  step: StepSchema, input_id: Id, result: AnalysisResultSchema.nullable(), failed: z.boolean(), meta: AnalysisMetaSchema.optional(),
}).strict();
const CheckPatchBody = z.object({ status: z.enum(["open", "ok", "hold"]), note: z.string().optional() }).strict();
const RuleCheckSchema = CheckSchema.omit({ id: true, updated_at: true, updated_by: true, note: true, status: true }).strict();
const RuleChecksBody = z.object({ step: StepSchema, prefix: z.string().min(1).max(100), checks: z.array(RuleCheckSchema).max(100) }).strict();
const QuestionsBody = z.object({ questions: z.array(QuestionItemSchema.strict()).max(200) }).strict();
const CoachBody = z.object({
  analysis_id: Id,
  card: z.object({ k: z.string().max(20), t: z.string().max(500), why: z.string().max(1000), q: z.string().max(500) }).strict(),
  action: z.enum(["shown", "adopted", "closed", "why"]),
}).strict();
const IapWorkBody = z.object({ values: IapFieldsSchema.strict(), touched: z.array(z.string().max(50)).max(50) }).strict();
const PostingsBody = z.object({ postings: z.array(PostingSchema.strict()).max(100) }).strict();
const MatchesBody = z.object({ matches: z.array(MatchSchema.strict()).max(100) }).strict();
const SelectBody = z.object({ posting_id: Id }).strict();
const DocBody = z.object({ title: z.string(), body: z.string() }).strict();
const NextActionBody = z.object({ text: z.string(), due: z.string() }).strict();
// 날짜·필수값의 안내 문구는 CaseService가 돌려주도록 형식만 느슨하게 받는다
const ApplicationBody = ApplicationSchema.omit({ id: true, case_id: true }).extend({ at: z.string() }).strict();
const GoalChangeBody = z.object({ accept: z.boolean() }).strict();
const NewFollowupBody = FollowupSchema.pick({ case_id: true, ref_type: true, ref_id: true, action: true, owner: true, due_date: true }).strict();
const CompleteBody = z.object({ result: z.string() }).strict();
const NewEmploymentBody = EmploymentSchema.pick({
  case_id: true, application_id: true, job: true, route: true, conditions: true, note: true, owner: true,
}).extend({ start_date: z.string(), company_alias: z.string() }).strict();
const StartDateBody = z.object({ start_date: z.string(), reason: z.string() }).strict();
const EndBody = z.object({ end_date: z.string(), reason: z.string() }).strict();
const ContactBody = RetentionContactSchema.omit({ id: true, created_at: true }).strict();
const AuditBody = z.object({
  case_id: z.string().nullable(), action: z.string().max(100), target: z.string().max(500),
  before: z.unknown().optional(), after: z.unknown().optional(), reason: z.string().max(500).default(""),
}).strict();

/** 경로 패턴 일치: ":x"는 한 칸을 받는다 */
function match(path: string[], pattern: string): Record<string, string> | null {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== path.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) out[parts[i].slice(1)] = path[i];
    else if (parts[i] !== path[i]) return null;
  }
  return out;
}

type Handler = (p: Record<string, string>, body: unknown, svc: CaseService, req: ApiRequest, deps: ApiDeps) => Promise<ApiResult>;

const routes: [string, string, Handler][] = [
  // 사례
  ["GET", "cases", async (_p, _b, s) => ok(await s.listCases())],
  ["POST", "cases", async (_p, b, s) => { Empty.parse(b); return ok(await s.createCase(), 201); }],
  ["GET", "cases/:id", async (p, _b, s) => ok(await s.getCase(p.id))],
  ["PATCH", "cases/:id", async (p, b, s) => {
    const v = StepPatch.parse(b);
    if ("current_step" in v) await s.setStep(p.id, v.current_step);
    else await s.saveDraft(p.id, v.draft.step, v.draft.body);
    return ok();
  }],
  ["PUT", "cases/:id/ledger", async (p, b, s) => ok(await s.saveLedger(p.id, LedgerSchema.strict().parse(b)))],
  ["POST", "cases/:id/goal-change", async (p, b, s) => { await s.resolveGoalChange(p.id, GoalChangeBody.parse(b).accept); return ok(); }],
  // 입력·분석
  ["POST", "cases/:id/inputs", async (p, b, s) => { const v = InputBody.parse(b); return ok(await s.saveInput(p.id, v.step, v.body, v.kinds), 201); }],
  ["POST", "cases/:id/analyses", async (p, b, s) => {
    const v = AnalysisBody.parse(b);
    return ok(await s.saveAnalysis(p.id, v.step, v.input_id, v.result, v.failed, v.meta), 201);
  }],
  // 확인 필요
  ["PATCH", "cases/:id/checks/:checkId", async (p, b, s) => ok(await s.updateCheck(p.id, p.checkId, CheckPatchBody.parse(b)))],
  ["PUT", "cases/:id/rule-checks", async (p, b, s) => { const v = RuleChecksBody.parse(b); await s.upsertRuleChecks(p.id, v.step, v.checks, v.prefix); return ok(); }],
  // 6대 질문
  ["PUT", "cases/:id/core-answers/:qid", async (p, b, s) => {
    const v = CoreAnswerSchema.strict().parse(b);
    if (v.question_id !== p.qid) throw new HttpError(400, "invalid_request", "문항이 일치하지 않습니다.");
    return ok(await s.saveCoreAnswer(p.id, v));
  }],
  // 다음 상담 질문·코칭
  ["PUT", "cases/:id/questions", async (p, b, s) => { await s.saveQuestions(p.id, QuestionsBody.parse(b).questions); return ok(); }],
  ["POST", "cases/:id/coach-events", async (p, b, s) => { const v = CoachBody.parse(b); await s.logCoach(p.id, v.analysis_id, v.card, v.action); return ok(undefined, 201); }],
  // IAP
  ["PUT", "cases/:id/iap-work", async (p, b, s) => { const v = IapWorkBody.parse(b); await s.saveIapWork(p.id, v.values, v.touched); return ok(); }],
  ["POST", "cases/:id/iap", async (p, b, s) => ok(await s.saveIap(p.id, IapFieldsSchema.strict().parse(b)), 201)],
  // 공고·후보·문서
  ["PUT", "cases/:id/postings", async (p, b, s) => { await s.savePostings(p.id, PostingsBody.parse(b).postings); return ok(); }],
  ["PUT", "cases/:id/matches", async (p, b, s) => { await s.saveMatches(p.id, MatchesBody.parse(b).matches); return ok(); }],
  ["POST", "cases/:id/matches/select", async (p, b, s) => { await s.selectMatch(p.id, SelectBody.parse(b).posting_id); return ok(); }],
  ["PUT", "cases/:id/docs/:key", async (p, b, s) => { const v = DocBody.parse(b); await s.saveDoc(p.id, p.key, v.title, v.body); return ok(); }],
  ["POST", "cases/:id/next-actions", async (p, b, s) => { const v = NextActionBody.parse(b); await s.addNextAction(p.id, v.text, v.due); return ok(undefined, 201); }],
  // 지원 결과·후속조치
  ["POST", "cases/:id/applications", async (p, b, s) => ok(await s.saveApplication(p.id, ApplicationBody.parse(b)), 201)],
  ["GET", "followups", async (_p, _b, s) => ok(await s.listFollowups())],
  ["POST", "followups", async (_p, b, s) => {
    // 담당자·기한 누락은 형식 오류가 아니라 업무 규칙 안내 문구로(불변 규칙 5)
    const raw = (b ?? {}) as Record<string, unknown>;
    if (!raw.owner || !raw.due_date || !String(raw.action ?? "").trim()) throw new HttpError(400, "invalid_request", "후속조치는 무엇을·담당자·기한이 모두 있어야 저장됩니다.");
    return ok(await s.saveFollowup(NewFollowupBody.parse(b)), 201);
  }],
  ["POST", "followups/:id/complete", async (p, b, s) => ok(await s.completeFollowup(p.id, CompleteBody.parse(b).result))],
  // 취업·사후관리
  ["GET", "employments", async (_p, _b, s) => ok(await s.getEmployments())],
  ["POST", "employments", async (_p, b, s) => ok(await s.createEmployment(NewEmploymentBody.parse(b)), 201)],
  ["PATCH", "employments/:id/start-date", async (p, b, s) => { const v = StartDateBody.parse(b); await s.correctStartDate(p.id, v.start_date, v.reason); return ok(); }],
  ["POST", "employments/:id/end", async (p, b, s) => { const v = EndBody.parse(b); await s.endEmployment(p.id, v.end_date, v.reason); return ok(); }],
  ["POST", "employments/:id/close", async (p, b, s) => { Empty.parse(b); await s.closeEmployment(p.id); return ok(); }],
  ["PUT", "retention-reviews/:id", async (p, b, s) => {
    const v = RetentionReviewSchema.strict().parse(b);
    if (v.id !== p.id) throw new HttpError(400, "invalid_request", "회차가 일치하지 않습니다.");
    return ok(await s.saveRetentionReview(v));
  }],
  ["POST", "retention-contacts", async (_p, b, s) => ok(await s.addRetentionContact(ContactBody.parse(b)), 201)],
  // 이력·초기화
  ["GET", "audit", async (_p, _b, s, req) => ok(await s.listAudit(req.query.get("case") || undefined))],
  ["POST", "audit", async (_p, b, s) => { await s.appendAudit(AuditBody.parse(b)); return ok(undefined, 201); }],
  ["POST", "admin/reset", async (_p, b, s, _r, deps) => {
    if (!deps.allowReset) throw new HttpError(403, "forbidden", "서버에서 초기화가 허용되지 않았습니다(ALLOW_RESET).");
    Empty.parse(b);
    await s.resetAll();
    return ok();
  }],
];

export async function handleApi(req: ApiRequest, deps: ApiDeps): Promise<ApiResult> {
  const path = req.path.map((s) => decodeURIComponent(s));
  let pathMatched = false;
  for (const [method, pattern, handler] of routes) {
    const p = match(path, pattern);
    if (!p) continue;
    pathMatched = true;
    if (method !== req.method) continue;
    for (const v of Object.values(p)) Id.parse(v);
    const svc = new CaseService(deps.store, { actor: deps.actor, today: deps.today });
    return handler(p, req.body, svc, req, deps);
  }
  if (pathMatched) throw new HttpError(405, "invalid_request", "허용되지 않은 요청입니다.");
  throw new HttpError(404, "not_found", "찾을 수 없습니다.");
}
