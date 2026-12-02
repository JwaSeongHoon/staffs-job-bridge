// 사례 묶음(CaseBundle) ↔ DB 행 변환과 stepup_commit 요청 만들기. 순수 함수(서버 저장소·시드 스크립트·시험이 함께 쓴다).
// DB 열 이름은 Zod 스키마 필드 이름과 같다. 화면 배열 순서는 sort 열로 보존한다.
import { AuditEntrySchema, CaseBundleSchema, EmploymentStoreSchema, FollowupSchema } from "@/lib/domain/schemas";
import type { AuditEntry, CaseBundle, EmploymentStore, Followup } from "@/lib/domain/types";
import type { Commit, SeedData } from "./service";

type Row = Record<string, unknown>;

export const CASE_TABLES = [
  "inputs", "analyses", "checks", "core_question_answers", "coach_events", "iap_versions",
  "postings", "matches", "applications", "case_docs", "case_questions", "next_actions",
] as const;
export type CaseTable = (typeof CASE_TABLES)[number];

/** 모든 행이 같은 열을 갖도록 빠진 키를 null로 채운다(stepup_commit은 첫 행의 키로 열을 정한다) */
export function uniform(rows: Row[]): Row[] {
  const keys = new Set(rows.flatMap((r) => Object.keys(r)));
  return rows.map((r) => Object.fromEntries([...keys].map((k) => [k, r[k] === undefined ? null : r[k]])));
}

const indexed = <T extends object>(caseId: string, list: T[]): Row[] => list.map((x, sort) => ({ ...x, case_id: caseId, sort }));

export function caseRow(b: CaseBundle): Row {
  return {
    ...b.case,
    drafts: b.drafts, iap_work: b.iap_work, pending_goal_change: b.pending_goal_change, closed_coach: b.closed_coach,
  };
}

export function caseTables(b: CaseBundle): Record<CaseTable, Row[]> {
  const id = b.case.id;
  return {
    inputs: indexed(id, b.inputs),
    analyses: indexed(id, b.analyses),
    checks: indexed(id, b.checks),
    core_question_answers: indexed(id, b.core_answers),
    coach_events: indexed(id, b.coach_events),
    iap_versions: indexed(id, b.iap_versions),
    postings: indexed(id, b.postings),
    matches: indexed(id, b.matches),
    applications: indexed(id, b.applications),
    case_docs: indexed(id, b.docs),
    case_questions: indexed(id, b.questions),
    next_actions: b.next_actions.map(([text, due], sort) => ({ case_id: id, id: String(sort), sort, text, due })),
  };
}

/** stepup_commit의 cases[] 한 항목. prev가 있으면 바뀐 표만 보낸다 */
export function caseChange(next: CaseBundle, prev: CaseBundle | null): Row {
  const out: Row = { case_id: next.case.id, case: caseRow(next) };
  if (!prev || JSON.stringify(prev.ledger) !== JSON.stringify(next.ledger)) out.ledger = next.ledger;
  const nt = caseTables(next);
  const pt = prev ? caseTables(prev) : null;
  const tables: Row = {};
  for (const t of CASE_TABLES) {
    if (!pt || JSON.stringify(pt[t]) !== JSON.stringify(nt[t])) tables[t] = uniform(nt[t]);
  }
  if (Object.keys(tables).length) out.tables = tables;
  return out;
}

const audits = (list: AuditEntry[] = []) =>
  list.map((a) => ({ ...a, before: a.before === undefined ? null : a.before, after: a.after === undefined ? null : a.after }));

/** Commit → stepup_commit 요청 본문 */
export function commitPayload(c: Commit, opts: { reset?: boolean } = {}): Row {
  const p: Row = {};
  if (opts.reset) p.reset = true;
  const locks = (c.cases ?? []).filter((x) => x.rev !== null).map((x) => ({ case_id: x.next.case.id, rev: x.rev }));
  if (locks.length) p.locks = locks;
  if (c.cases?.length) p.cases = c.cases.map((x) => caseChange(x.next, x.prev));
  const upserts: Row = {};
  if (c.followups?.length) upserts.followups = uniform(c.followups);
  if (c.employments?.length) upserts.employments = uniform(c.employments);
  if (c.reviews?.length) upserts.retention_reviews = uniform(c.reviews);
  if (c.contacts?.length) upserts.retention_contacts = uniform(c.contacts);
  if (Object.keys(upserts).length) p.upserts = upserts;
  if (c.analysisMeta?.length) p.analysis_meta = c.analysisMeta;
  if (c.audit?.length) p.audit = audits(c.audit);
  return p;
}

export function seedPayload(seed: SeedData): Row {
  return commitPayload({
    cases: seed.bundles.map((b) => ({ next: b, prev: null, rev: null })),
    followups: seed.followups,
    employments: seed.employments.employments,
    reviews: seed.employments.reviews,
    contacts: seed.employments.contacts,
  }, { reset: true });
}

// ---------- DB → 화면 타입 ----------

interface LoadedRow {
  case: Row & { rev: number; drafts: unknown; iap_work: unknown; pending_goal_change: unknown; closed_coach: unknown };
  ledger: Row | null;
  [table: string]: unknown;
}

const emptyLedger = (caseId: string, at: unknown) => ({
  case_id: caseId, goal: "", scope: "", conds: [], driving: "", consent: "", pending: "", excluded: [], confirmed: [], updated_at: at,
});

/** stepup_load_cases 한 항목 → 사례 묶음. 모르는 열(sort·rev·seq·usage 등)은 Zod가 걸러 낸다 */
export function bundleFromRow(r: LoadedRow): { bundle: CaseBundle; rev: number } {
  const c = r.case;
  const bundle = CaseBundleSchema.parse({
    case: c,
    ledger: r.ledger ?? emptyLedger(String(c.id), c.updated_at),
    inputs: r.inputs,
    analyses: r.analyses,
    checks: r.checks,
    core_answers: r.core_question_answers,
    coach_events: r.coach_events,
    iap_versions: r.iap_versions,
    iap_work: c.iap_work ?? null,
    postings: r.postings,
    matches: r.matches,
    applications: r.applications,
    docs: r.case_docs,
    questions: r.case_questions,
    next_actions: (r.next_actions as { text: string; due: string }[]).map((x) => [x.text, x.due]),
    drafts: c.drafts,
    pending_goal_change: c.pending_goal_change ?? null,
    closed_coach: c.closed_coach ?? [],
  });
  return { bundle, rev: Number(c.rev) };
}

export function employmentsFromRow(r: unknown): EmploymentStore {
  return EmploymentStoreSchema.parse(r);
}
export function followupsFromRows(r: unknown[]): Followup[] {
  return FollowupSchema.array().parse(r);
}
export function auditFromRows(r: unknown[]): AuditEntry[] {
  return AuditEntrySchema.array().parse(r.map((x) => ({ ...(x as Row), before: (x as Row).before ?? undefined, after: (x as Row).after ?? undefined })));
}
export type { LoadedRow };
