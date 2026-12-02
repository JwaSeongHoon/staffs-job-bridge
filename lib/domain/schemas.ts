// 도메인 Zod 스키마. 필드 이름은 기획서 8.2 데이터 모델을 따른다(R2 Supabase 이전 시 화면 수정 없음).
import { z } from "zod";

// ---------- 공통 ----------
export const StepSchema = z.enum(["w1", "w2", "w3"]);
export const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD 형식이어야 합니다");
export const IsoStr = z.string().min(1);
export const ActorSchema = z.enum(["상담사A", "상담사B", "팀장"]);
export const ACTORS = ActorSchema.options;

export const LedgerCertaintySchema = z.enum(["잠정", "합의", "필수", "선호", "협의", "미확인"]);
export const CompetencyCertaintySchema = z.enum(["기록 있음", "증빙 가능", "본인 진술", "미기재"]);

// ---------- AI 분석 결과 (기획서 9.3) ----------
export const AnalysisResultSchema = z.object({
  core_question_suggestions: z
    .array(z.object({ id: z.string(), options: z.array(z.string()), quote: z.string().default("") }))
    .default([]),
  competencies: z
    .array(
      z.object({
        id: z.string(),
        value: z.string(),
        quote: z.string().default(""),
        certainty: CompetencyCertaintySchema,
      }),
    )
    .default([]),
  iap_draft: z
    .object({
      goal: z.string().default(""),
      scope: z.string().default(""),
      career: z.string().default(""),
      region: z.string().default(""),
      wage: z.string().default(""),
      hours: z.string().default(""),
      employment_type: z.string().default(""),
      support_needs: z.array(z.string()).default([]),
      plan: z.string().default(""),
    })
    .partial()
    .optional(),
  // posting_id, kind: R1 추가(선택한 공고별 안내문/일지를 고르기 위함)
  docs: z
    .array(
      z.object({
        t: z.string(),
        b: z.string(),
        posting_id: z.string().optional(),
        kind: z.enum(["guide", "log", "form"]).optional(),
      }),
    )
    .default([]),
  cards: z.array(z.object({ t: z.string(), items: z.array(z.tuple([z.string(), z.string()])) })).default([]),
  cands: z
    .array(
      z.object({
        job: z.string(),
        iap: z.enum(["일치", "다름", "판단 필요"]),
        state: z.enum(["추천 후보", "조건부", "보류"]),
        basis: z.string(),
        reason: z.string(),
      }),
    )
    .default([]),
  checks: z
    .array(z.object({ p: z.enum(["P0", "P1"]), t: z.string(), why: z.string(), posting_id: z.string().optional() }))
    .default([]),
  coach: z.array(z.object({ k: z.string(), t: z.string(), why: z.string(), q: z.string() })).max(3).default([]),
  qs: z.array(z.string()).default([]),
  draft: z.array(z.string()).default([]),
  ledger: z
    .object({
      goal: z.string().optional(),
      scope: z.string().optional(),
      conds: z.array(z.tuple([z.string(), z.string(), LedgerCertaintySchema])).optional(),
      driving: z.string().optional(),
      consent: z.string().optional(),
      pending: z.string().optional(),
      excluded: z.array(z.string()).optional(),
    })
    .optional(),
  next: z.array(z.tuple([z.string(), z.string()])).default([]),
  ok: z.string().default(""),
});

// ---------- 테이블 ----------
export const CaseSchema = z.object({
  id: z.string(),
  current_step: StepSchema,
  summary: z.string().default(""),
  created_by: ActorSchema,
  created_at: IsoStr,
  updated_at: IsoStr,
  is_example: z.boolean().default(false),
});

export const LedgerSchema = z.object({
  case_id: z.string(),
  goal: z.string().default(""),
  scope: z.string().default(""),
  conds: z.array(z.tuple([z.string(), z.string(), LedgerCertaintySchema])).default([]),
  driving: z.string().default(""),
  consent: z.string().default(""),
  pending: z.string().default(""),
  // R1 추가: 제외 업무, 확인 필요에서 확인된 결과
  excluded: z.array(z.string()).default([]),
  confirmed: z.array(z.tuple([z.string(), z.string()])).default([]),
  updated_at: IsoStr,
});

export const InputSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  step: StepSchema,
  body: z.string(),
  kinds: z.array(z.string()),
  created_by: ActorSchema,
  created_at: IsoStr,
});

export const AnalysisSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  step: StepSchema,
  input_id: z.string(),
  ai_status: z.enum(["pending", "done", "failed"]),
  result_json: AnalysisResultSchema.nullable(),
  created_at: IsoStr,
});

export const CompetencyItemSchema = z.object({
  id: z.string(),
  group: z.string(),
  title: z.string(),
  guide: z.string(),
  sort: z.number(),
});

export const CoreStatusSchema = z.enum(["unanswered", "suggested", "confirmed"]);
export const CoreAnswerSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  question_id: z.string(),
  options: z.array(z.string()),
  status: CoreStatusSchema,
  source_quote: z.string().nullable(),
  other_note: z.string().nullable(),
  confirmed_by: ActorSchema.nullable(),
  confirmed_at: IsoStr.nullable(),
  updated_at: IsoStr,
});

export const CheckSchema = z.object({
  id: z.string(),
  analysis_id: z.string().nullable(),
  // R1 추가: 사례·단계·출처·규칙 키·연결 공고
  case_id: z.string(),
  step: StepSchema,
  source: z.enum(["ai", "rule"]),
  rule_key: z.string().nullable().default(null),
  posting_id: z.string().nullable().default(null),
  priority: z.enum(["P0", "P1"]),
  title: z.string(),
  why: z.string(),
  status: z.enum(["open", "ok", "hold"]),
  note: z.string().default(""),
  updated_by: ActorSchema.nullable(),
  updated_at: IsoStr,
});

export const CoachEventSchema = z.object({
  id: z.string(),
  analysis_id: z.string(),
  card: z.string(),
  text: z.string(),
  why: z.string(),
  question: z.string(),
  action: z.enum(["shown", "adopted", "closed", "why"]),
  actor: ActorSchema,
  at: IsoStr,
});

export const CondFlagSchema = z.enum(["필수", "선호", "협의"]);
export const PackageSchema = z.object({
  goal: z.string(),
  scope: z.string(),
  required: z.array(z.string()),
  negotiable: z.array(z.string()),
  excluded: z.array(z.string()),
});

export const IapFieldsSchema = z.object({
  goal: z.string().default(""),
  scope: z.string().default(""),
  career: z.string().default(""),
  region: z.string().default(""),
  wage: z.string().default(""),
  hours: z.string().default(""),
  employment_type: z.string().default(""),
  cond_flags: z
    .object({ wage: CondFlagSchema, hours: CondFlagSchema, employment_type: CondFlagSchema })
    .default({ wage: "협의", hours: "협의", employment_type: "협의" }),
  support_needs: z.array(z.string()).default([]),
  support_note: z.string().default(""),
  plan: z.string().default(""),
  intensive_period: z.object({ start: z.string(), end: z.string() }).default({ start: "", end: "" }),
  change_reason: z.string().default(""),
});

export const IapVersionSchema = IapFieldsSchema.extend({
  id: z.string(),
  case_id: z.string(),
  version: z.number().int().positive(),
  core_answers_snapshot: z.array(CoreAnswerSchema),
  package: PackageSchema,
  created_by: ActorSchema,
  created_at: IsoStr,
});

export const PostingSchema = z.object({
  id: z.string(),
  source: z.enum(["jobkorea", "paste", "mock"]),
  external_id: z.string(),
  title: z.string(),
  company: z.string(),
  body: z.string(),
  region_title: z.string(),
  region_actual: z.string(),
  wage: z.string(),
  hours: z.string(),
  employment_type: z.string(),
  required: z.array(z.string()),
  preferred: z.array(z.string()),
  deadline: z.string(),
  fetched_at: IsoStr,
});

export const MatchSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  posting_id: z.string(),
  iap_relation: z.enum(["일치", "다름", "판단 필요"]),
  state: z.enum(["추천 후보", "조건부", "보류"]),
  basis: z.string(),
  reason: z.string(),
  selected: z.boolean(),
  decided_by: ActorSchema.nullable(),
});

export const APPLICATION_RESULTS = ["지원함", "서류탈락", "면접탈락", "채용예정", "입사", "지원 철회"] as const;
export const ApplicationSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  posting_id: z.string().nullable(),
  job: z.string(), // R1 추가: 같은 직무 반복 탈락 판별용
  result: z.enum(APPLICATION_RESULTS),
  reason: z.string().default(""),
  at: DateStr,
});

export const FollowupSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  ref_type: z.enum(["case", "posting", "retention"]),
  ref_id: z.string().nullable(),
  action: z.string().min(1, "무엇을 할지 입력하세요"),
  owner: ActorSchema,
  due_date: DateStr,
  status: z.enum(["open", "done"]),
  result: z.string().default(""),
  done_at: z.string().nullable(),
  created_at: IsoStr,
});

export const MILESTONES = ["week1", "m1", "m2", "m3", "m4", "m5", "m6"] as const;
export const MilestoneSchema = z.enum(MILESTONES);
export const EmploymentSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  application_id: z.string().nullable(),
  start_date: DateStr,
  company_alias: z.string().min(1),
  job: z.string().default(""),
  route: z.enum(["알선", "본인취업", "기타"]).default("알선"),
  conditions: z.string().default(""),
  note: z.string().default(""),
  owner: ActorSchema,
  status: z.enum(["active", "ended", "closed"]),
  end_date: DateStr.nullable(),
  end_reason: z.string().default(""),
  latest_verified_at: DateStr.nullable(),
  closed_at: IsoStr.nullable(),
  created_at: IsoStr,
  updated_at: IsoStr,
});

export const ItemStatusSchema = z.enum(["미확인", "이상 없음", "지원 필요", "해당 없음"]);
export const ChecklistEntrySchema = z.object({
  status: ItemStatusSchema,
  note: z.string().default(""),
  followup_id: z.string().nullable().default(null),
});
export const ReviewStatusSchema = z.enum(["scheduled", "in_progress", "unreachable", "completed", "cancelled"]);
export const ContactMethodSchema = z.enum(["전화", "문자", "대면", "기타"]);
export const EmploymentResultSchema = z.enum(["재직 확인", "확인 불가", "퇴사 확인"]);
export const RetentionReviewSchema = z.object({
  id: z.string(),
  employment_id: z.string(),
  milestone: MilestoneSchema,
  due_date: DateStr,
  status: ReviewStatusSchema,
  confirmed_at: DateStr.nullable(),
  contact_method: ContactMethodSchema.nullable(),
  employment_result: EmploymentResultSchema.nullable(),
  checklist_json: z.record(z.string(), ChecklistEntrySchema),
  support_needed: z.boolean(),
  note: z.string().default(""),
  completed_at: IsoStr.nullable(),
  updated_by: ActorSchema.nullable(),
  updated_at: IsoStr,
});

export const RetentionContactSchema = z.object({
  id: z.string(),
  review_id: z.string(),
  contacted_at: DateStr,
  method: ContactMethodSchema,
  result: z.string(),
  note: z.string().default(""),
  actor: ActorSchema,
  created_at: IsoStr,
});

export const AuditEntrySchema = z.object({
  id: z.string(),
  case_id: z.string().nullable(),
  actor: ActorSchema,
  action: z.string(),
  target: z.string(),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  reason: z.string().default(""),
  at: IsoStr,
});

// ---------- 사례 묶음 (localStorage `stepup:v1:case:{id}`) ----------
export const QuestionItemSchema = z.object({
  id: z.string(),
  text: z.string(),
  source: z.enum(["ai", "coach", "hold", "manual"]),
});
export const DocSchema = z.object({
  key: z.string(), // `${posting_id}:${kind}`
  title: z.string(),
  body: z.string(),
  updated_at: IsoStr,
});
export const CaseBundleSchema = z.object({
  case: CaseSchema,
  ledger: LedgerSchema,
  inputs: z.array(InputSchema),
  analyses: z.array(AnalysisSchema),
  checks: z.array(CheckSchema),
  core_answers: z.array(CoreAnswerSchema),
  coach_events: z.array(CoachEventSchema),
  iap_versions: z.array(IapVersionSchema),
  iap_work: z.object({ values: IapFieldsSchema, touched: z.array(z.string()) }).nullable(),
  postings: z.array(PostingSchema),
  matches: z.array(MatchSchema),
  applications: z.array(ApplicationSchema),
  docs: z.array(DocSchema),
  questions: z.array(QuestionItemSchema),
  next_actions: z.array(z.tuple([z.string(), z.string()])),
  drafts: z.object({ w1: z.string(), w2: z.string(), w3: z.string() }),
  pending_goal_change: z.string().nullable(),
  closed_coach: z.array(z.string()),
});

export const EmploymentStoreSchema = z.object({
  employments: z.array(EmploymentSchema),
  reviews: z.array(RetentionReviewSchema),
  contacts: z.array(RetentionContactSchema),
});

export const PrefsSchema = z.object({
  role: ActorSchema.default("상담사A"),
  quick_mode: z.boolean().default(false),
  last_case_id: z.string().nullable().default(null),
});

// ---------- 설정 파일 ----------
export const CoreQuestionDefSchema = z.object({
  id: z.string(),
  topic: z.string(),
  text: z.string(),
  type: z.enum(["single", "multi"]),
  options: z.array(z.string()).min(1),
  exclusive: z.string().optional(),
  other: z.string().optional(),
  sensitive: z.array(z.string()).optional(),
  iap_hint: z.string(),
});
export const CoreQuestionsFileSchema = z.object({
  questions: z.array(CoreQuestionDefSchema),
  actual_answer_labels: z.array(z.string()),
});
export const RetentionChecklistFileSchema = z.object({
  milestones: z.array(
    z.object({
      id: MilestoneSchema,
      label: z.string(),
      items: z.array(z.object({ id: z.string(), text: z.string() })).min(1),
    }),
  ),
});
export const CoachCardSchema = z.object({ id: z.string(), title: z.string(), source: z.string() });
