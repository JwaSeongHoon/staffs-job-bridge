// R2 DataSource: 서버 API(/api/**)를 부른다. 브라우저는 Supabase를 직접 부르지 않는다(PRD §13.1).
// 역할·바로 쓰기 모드·마지막 사례는 api 모드에서도 localStorage(stepup:v1:prefs)에 둔다 [PRD 결정].
import { takeAnalysisMeta } from "@/lib/ai/analysis-meta";
import {
  ApplicationSchema, CoreAnswerSchema, EmploymentSchema, FollowupSchema, IapFieldsSchema, LedgerSchema, MatchSchema, PostingSchema,
  PrefsSchema, QuestionItemSchema, RetentionContactSchema, RetentionReviewSchema,
} from "@/lib/domain/schemas";
import type { Prefs } from "@/lib/domain/types";
import { getToday } from "@/lib/today";
import type { DataSource } from "./DataSource";
import { ConflictError, NotFoundError, PiiError, StorageError, ValidationError } from "./errors";

const PREFS_KEY = "stepup:v1:prefs";

/**
 * 스키마에 있는 키만 보낸다(서버는 모르는 필드를 거부한다). 형식 검사는 서버가 하고,
 * 업무 규칙 안내 문구(담당자·기한 누락 등)도 서버가 돌려준다.
 */
function only<T extends object>(schema: { shape: Record<string, unknown> }, obj: T, omit: string[] = []): Partial<T> {
  const keys = Object.keys(schema.shape).filter((k) => !omit.includes(k));
  return Object.fromEntries(Object.entries(obj).filter(([k]) => keys.includes(k))) as Partial<T>;
}

/** API 오류 → 저장 계층 오류(화면은 message를 그대로 보여 준다) */
function toError(status: number, code: string | undefined, message: string | undefined): Error {
  const m = message || "저장하지 못했습니다. 다시 시도해 주세요.";
  if (code === "pii_detected") return new PiiError(m);
  if (status === 404) return new NotFoundError(message || "찾을 수 없습니다.");
  if (status === 409) return new ConflictError();
  if (status === 400 || status === 422 || status === 403) return new ValidationError(m);
  if (status === 503) return new StorageError(m);
  return new Error(m);
}

export class ApiSource implements DataSource {
  readonly mode = "api" as const;

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        method,
        cache: "no-store",
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          // 헤더 값은 ASCII만 허용되므로 한글 역할명은 인코딩한다
          "x-stepup-actor": encodeURIComponent(this.getPrefs().role),
          "x-stepup-today": getToday(),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new StorageError("서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도해 주세요.");
    }
    if (res.status === 401) {
      window.location.href = `/access?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      throw new ValidationError("접근 코드를 입력해야 합니다.");
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw toError(res.status, json?.error?.code, json?.error?.message);
    return json as T;
  }
  private get = <T,>(p: string) => this.call<T>("GET", p);
  private enc = encodeURIComponent;

  // ---------- 사례 ----------
  listCases: DataSource["listCases"] = () => this.get("/cases");
  getCase: DataSource["getCase"] = (id) => this.get(`/cases/${this.enc(id)}`);
  createCase: DataSource["createCase"] = () => this.call("POST", "/cases");
  setStep: DataSource["setStep"] = async (caseId, step) => {
    await this.call("PATCH", `/cases/${this.enc(caseId)}`, { current_step: step });
    this.setPrefs({ last_case_id: caseId });
  };
  saveDraft: DataSource["saveDraft"] = async (caseId, step, body) => {
    await this.call("PATCH", `/cases/${this.enc(caseId)}`, { draft: { step, body } });
  };

  // ---------- 입력·분석 ----------
  saveInput: DataSource["saveInput"] = (caseId, step, body, kinds) => this.call("POST", `/cases/${this.enc(caseId)}/inputs`, { step, body, kinds });
  saveAnalysis: DataSource["saveAnalysis"] = (caseId, step, inputId, result, failed = false) => {
    // AI 호출 기록(모델·토큰·지연)은 api-analyzer가 남겨 둔 값을 함께 보낸다
    const meta = takeAnalysisMeta(caseId, step);
    return this.call("POST", `/cases/${this.enc(caseId)}/analyses`, { step, input_id: inputId, result: failed ? null : result, failed, ...(meta ? { meta } : {}) });
  };

  // ---------- 확인 필요 ----------
  updateCheck: DataSource["updateCheck"] = (caseId, id, patch) =>
    this.call("PATCH", `/cases/${this.enc(caseId)}/checks/${this.enc(id)}`, { status: patch.status, ...(patch.note !== undefined ? { note: patch.note } : {}) });
  upsertRuleChecks: DataSource["upsertRuleChecks"] = async (caseId, step, checks, prefix) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/rule-checks`, { step, prefix, checks });
  };

  // ---------- 6대 질문·원장 ----------
  saveCoreAnswer: DataSource["saveCoreAnswer"] = (caseId, answer) =>
    this.call("PUT", `/cases/${this.enc(caseId)}/core-answers/${this.enc(answer.question_id)}`, only(CoreAnswerSchema, answer));
  saveLedger: DataSource["saveLedger"] = (caseId, ledger) => this.call("PUT", `/cases/${this.enc(caseId)}/ledger`, only(LedgerSchema, ledger));
  resolveGoalChange: DataSource["resolveGoalChange"] = async (caseId, accept) => {
    await this.call("POST", `/cases/${this.enc(caseId)}/goal-change`, { accept });
  };

  // ---------- 다음 상담 질문·코칭 ----------
  saveQuestions: DataSource["saveQuestions"] = async (caseId, questions) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/questions`, { questions: questions.map((q) => only(QuestionItemSchema, q)) });
  };
  logCoach: DataSource["logCoach"] = async (caseId, analysisId, card, action) => {
    await this.call("POST", `/cases/${this.enc(caseId)}/coach-events`, { analysis_id: analysisId, card: { k: card.k, t: card.t, why: card.why, q: card.q }, action });
  };

  // ---------- IAP ----------
  saveIapWork: DataSource["saveIapWork"] = async (caseId, values, touched) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/iap-work`, { values: only(IapFieldsSchema, values), touched });
  };
  saveIap: DataSource["saveIap"] = (caseId, iap) => this.call("POST", `/cases/${this.enc(caseId)}/iap`, only(IapFieldsSchema, iap));

  // ---------- 공고·후보·문서 ----------
  savePostings: DataSource["savePostings"] = async (caseId, postings) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/postings`, { postings: postings.map((p) => only(PostingSchema, p)) });
  };
  saveMatches: DataSource["saveMatches"] = async (caseId, matches) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/matches`, { matches: matches.map((m) => only(MatchSchema, m)) });
  };
  selectMatch: DataSource["selectMatch"] = async (caseId, postingId) => {
    await this.call("POST", `/cases/${this.enc(caseId)}/matches/select`, { posting_id: postingId });
  };
  saveDoc: DataSource["saveDoc"] = async (caseId, key, title, body) => {
    await this.call("PUT", `/cases/${this.enc(caseId)}/docs/${this.enc(key)}`, { title, body });
  };
  addNextAction: DataSource["addNextAction"] = async (caseId, text, due) => {
    await this.call("POST", `/cases/${this.enc(caseId)}/next-actions`, { text, due });
  };

  // ---------- 지원 결과·후속조치 ----------
  saveApplication: DataSource["saveApplication"] = (caseId, app) =>
    this.call("POST", `/cases/${this.enc(caseId)}/applications`, only(ApplicationSchema, app, ["id", "case_id"]));
  listFollowups: DataSource["listFollowups"] = () => this.get("/followups");
  saveFollowup: DataSource["saveFollowup"] = (f) =>
    this.call("POST", "/followups", only(FollowupSchema, f, ["id", "status", "result", "done_at", "created_at"]));
  completeFollowup: DataSource["completeFollowup"] = (id, result) => this.call("POST", `/followups/${this.enc(id)}/complete`, { result });

  // ---------- 취업·사후관리 ----------
  getEmployments: DataSource["getEmployments"] = () => this.get("/employments");
  createEmployment: DataSource["createEmployment"] = (e) =>
    this.call("POST", "/employments", only(EmploymentSchema, e, ["id", "status", "end_date", "end_reason", "latest_verified_at", "closed_at", "created_at", "updated_at"]));
  correctStartDate: DataSource["correctStartDate"] = async (id, startDate, reason) => {
    await this.call("PATCH", `/employments/${this.enc(id)}/start-date`, { start_date: startDate, reason });
  };
  endEmployment: DataSource["endEmployment"] = async (id, endDate, reason) => {
    await this.call("POST", `/employments/${this.enc(id)}/end`, { end_date: endDate, reason });
  };
  closeEmployment: DataSource["closeEmployment"] = async (id) => {
    await this.call("POST", `/employments/${this.enc(id)}/close`, {});
  };
  saveRetentionReview: DataSource["saveRetentionReview"] = (r) => this.call("PUT", `/retention-reviews/${this.enc(r.id)}`, only(RetentionReviewSchema, r));
  addRetentionContact: DataSource["addRetentionContact"] = (c) =>
    this.call("POST", "/retention-contacts", only(RetentionContactSchema, c, ["id", "created_at"]));

  // ---------- 이력 ----------
  appendAudit: DataSource["appendAudit"] = async ({ actor: _a, ...entry }) => {
    await this.call("POST", "/audit", entry);
  };
  listAudit: DataSource["listAudit"] = (caseId) => this.get(`/audit${caseId ? `?case=${this.enc(caseId)}` : ""}`);
  resetAll: DataSource["resetAll"] = async () => {
    await this.call("POST", "/admin/reset", {});
    this.setPrefs({ last_case_id: null });
  };

  // ---------- 화면 설정(브라우저에만) ----------
  getPrefs(): Prefs {
    if (typeof window === "undefined") return PrefsSchema.parse({});
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      const v = PrefsSchema.safeParse(raw ? JSON.parse(raw) : {});
      return v.success ? v.data : PrefsSchema.parse({});
    } catch {
      return PrefsSchema.parse({});
    }
  }
  setPrefs(p: Partial<Prefs>) {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...this.getPrefs(), ...p }));
    } catch {
      /* 설정 저장 실패는 무시(업무 데이터 아님) */
    }
  }
  consumeNotices(): string[] {
    return [];
  }
}
