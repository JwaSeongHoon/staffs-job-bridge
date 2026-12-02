// R1 DataSource: 시드 + localStorage(키 접두어 stepup:v1:). 업무 규칙은 service.ts(서버와 공유)에 있고,
// 여기는 localStorage 저장소와 화면 설정(역할·바로 쓰기 모드·마지막 사례)만 맡는다.
import { z } from "zod";
import { AuditEntrySchema, CaseBundleSchema, EmploymentStoreSchema, FollowupSchema, PrefsSchema } from "@/lib/domain/schemas";
import type { Actor, AuditEntry, CaseBundle, EmploymentStore, Followup, Prefs } from "@/lib/domain/types";
import { getToday } from "@/lib/today";
import type { DataSource } from "./DataSource";
import { NotFoundError, StorageError } from "./errors";
import { emptyBundle, seedBundles, seedEmployments, seedFollowups } from "./mock/seed";
import { CaseService, type Commit, type LoadedCase, type SeedData, type Store } from "./service";

export { StorageError, ValidationError } from "./errors";

const P = "stepup:v1:";
const K = {
  cases: `${P}cases`,
  case: (id: string) => `${P}case:${id}`,
  followups: `${P}followups`,
  employments: `${P}employments`,
  audit: `${P}audit`,
  prefs: `${P}prefs`,
};

function mergeById<T extends { id: string }>(list: T[], rows: T[] | undefined): T[] {
  if (!rows?.length) return list;
  const map = new Map(rows.map((r) => [r.id, r]));
  const out = list.map((x) => map.get(x.id) ?? x);
  const have = new Set(list.map((x) => x.id));
  return [...out, ...rows.filter((r) => !have.has(r.id))];
}

/** localStorage 저장소. 손상된 데이터는 사례 단위로 시드(또는 빈 사례)로 되돌리고 알림을 남긴다. */
class LocalStore implements Store {
  constructor(private readonly notices: string[], private readonly actor: () => Actor) {}

  private get ls(): Storage {
    if (typeof window === "undefined") throw new Error("브라우저에서만 사용할 수 있습니다.");
    return window.localStorage;
  }
  private read(key: string): unknown {
    const raw = this.ls.getItem(key);
    if (raw == null) return undefined;
    try { return JSON.parse(raw); } catch { return Symbol.for("corrupt"); }
  }
  write(key: string, value: unknown) {
    try {
      this.ls.setItem(key, JSON.stringify(value));
    } catch {
      throw new StorageError("저장하지 못했습니다(저장 공간 부족 등). 일부 변경이 반영되지 않았을 수 있습니다.");
    }
  }
  private ensureSeed() {
    if (this.ls.getItem(K.cases) != null) return;
    this.writeSeed({ bundles: seedBundles(), followups: seedFollowups(), employments: seedEmployments() });
  }
  private writeSeed(seed: SeedData) {
    for (const b of seed.bundles) this.write(K.case(b.case.id), b);
    this.write(K.cases, seed.bundles.map((b) => b.case.id));
    this.write(K.followups, seed.followups);
    this.write(K.employments, seed.employments);
    this.write(K.audit, []);
  }

  async caseIds(): Promise<string[]> {
    this.ensureSeed();
    const v = z.array(z.string()).safeParse(this.read(K.cases));
    if (v.success) return v.data;
    this.notices.push("사례 목록이 손상되어 시드 사례 목록으로 되돌렸습니다.");
    const ids = seedBundles().map((b) => b.case.id);
    this.write(K.cases, ids);
    return ids;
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
    if (raw === undefined) throw new NotFoundError(`${id} 사례를 찾을 수 없습니다.`);
    const fresh = emptyBundle(id, this.actor(), false);
    this.write(K.case(id), fresh);
    this.notices.push(`${id} 사례 데이터가 손상되어 빈 사례로 되돌렸습니다.`);
    return fresh;
  }
  async loadCase(id: string): Promise<LoadedCase> {
    return { bundle: this.loadBundle(id), rev: null };
  }
  async loadAllCases(): Promise<CaseBundle[]> {
    return (await this.caseIds()).map((id) => this.loadBundle(id));
  }
  async loadFollowups(): Promise<Followup[]> {
    this.ensureSeed();
    const v = z.array(FollowupSchema).safeParse(this.read(K.followups));
    if (v.success) return v.data;
    this.notices.push("후속조치 데이터가 손상되어 시드로 되돌렸습니다.");
    const s = seedFollowups();
    this.write(K.followups, s);
    return s;
  }
  async loadEmployments(): Promise<EmploymentStore> {
    this.ensureSeed();
    const v = EmploymentStoreSchema.safeParse(this.read(K.employments));
    if (v.success) return v.data;
    this.notices.push("취업·사후관리 데이터가 손상되어 시드로 되돌렸습니다.");
    const s = seedEmployments();
    this.write(K.employments, s);
    return s;
  }
  async loadAudit(caseId?: string): Promise<AuditEntry[]> {
    const v = z.array(AuditEntrySchema).safeParse(this.read(K.audit));
    const all = v.success ? v.data : [];
    return caseId ? all.filter((a) => a.case_id === caseId) : all;
  }
  async nextCaseId(): Promise<string> {
    const ids = await this.caseIds();
    const max = ids.filter((i) => /^N\d+$/.test(i)).map((i) => +i.slice(1)).reduce((a, b) => Math.max(a, b), 0);
    return `N${String(max + 1).padStart(2, "0")}`;
  }
  async commit(c: Commit): Promise<void> {
    const ids = await this.caseIds();
    for (const { next } of c.cases ?? []) {
      this.write(K.case(next.case.id), next);
      if (!ids.includes(next.case.id)) this.write(K.cases, [...ids, next.case.id]);
    }
    if (c.followups?.length) this.write(K.followups, mergeById(await this.loadFollowups(), c.followups));
    if (c.employments?.length || c.reviews?.length || c.contacts?.length) {
      const s = await this.loadEmployments();
      this.write(K.employments, {
        employments: mergeById(s.employments, c.employments),
        reviews: mergeById(s.reviews, c.reviews),
        contacts: mergeById(s.contacts, c.contacts),
      });
    }
    if (c.audit?.length) this.write(K.audit, [...(await this.loadAudit()), ...c.audit].slice(-2000));
  }
  async reset(seed: SeedData): Promise<void> {
    Object.keys(this.ls).filter((k) => k.startsWith(P) && k !== K.prefs).forEach((k) => this.ls.removeItem(k));
    this.writeSeed(seed);
  }
}

export class MockSource implements DataSource {
  readonly mode = "mock" as const;
  private notices: string[] = [];
  private readonly store = new LocalStore(this.notices, () => this.getPrefs().role);

  /** 호출마다 역할·기준일을 새로 읽는다 */
  private get svc(): CaseService {
    return new CaseService(this.store, { actor: this.getPrefs().role, today: getToday() });
  }

  listCases: DataSource["listCases"] = () => this.svc.listCases();
  getCase: DataSource["getCase"] = (id) => this.svc.getCase(id);
  createCase: DataSource["createCase"] = () => this.svc.createCase();
  setStep: DataSource["setStep"] = async (caseId, step) => {
    await this.svc.setStep(caseId, step);
    this.setPrefs({ last_case_id: caseId });
  };
  saveDraft: DataSource["saveDraft"] = (caseId, step, body) => this.svc.saveDraft(caseId, step, body);
  saveInput: DataSource["saveInput"] = (caseId, step, body, kinds) => this.svc.saveInput(caseId, step, body, kinds);
  saveAnalysis: DataSource["saveAnalysis"] = (caseId, step, inputId, result, failed) => this.svc.saveAnalysis(caseId, step, inputId, result, failed);
  updateCheck: DataSource["updateCheck"] = (caseId, id, patch) => this.svc.updateCheck(caseId, id, patch);
  upsertRuleChecks: DataSource["upsertRuleChecks"] = (caseId, step, rules, prefix) => this.svc.upsertRuleChecks(caseId, step, rules, prefix);
  saveCoreAnswer: DataSource["saveCoreAnswer"] = (caseId, answer) => this.svc.saveCoreAnswer(caseId, answer);
  saveLedger: DataSource["saveLedger"] = (caseId, ledger) => this.svc.saveLedger(caseId, ledger);
  resolveGoalChange: DataSource["resolveGoalChange"] = (caseId, accept) => this.svc.resolveGoalChange(caseId, accept);
  saveQuestions: DataSource["saveQuestions"] = (caseId, qs) => this.svc.saveQuestions(caseId, qs);
  logCoach: DataSource["logCoach"] = (caseId, analysisId, card, action) => this.svc.logCoach(caseId, analysisId, card, action);
  saveIapWork: DataSource["saveIapWork"] = (caseId, values, touched) => this.svc.saveIapWork(caseId, values, touched);
  saveIap: DataSource["saveIap"] = (caseId, iap) => this.svc.saveIap(caseId, iap);
  savePostings: DataSource["savePostings"] = (caseId, postings) => this.svc.savePostings(caseId, postings);
  saveMatches: DataSource["saveMatches"] = (caseId, matches) => this.svc.saveMatches(caseId, matches);
  selectMatch: DataSource["selectMatch"] = (caseId, postingId) => this.svc.selectMatch(caseId, postingId);
  saveDoc: DataSource["saveDoc"] = (caseId, key, title, body) => this.svc.saveDoc(caseId, key, title, body);
  addNextAction: DataSource["addNextAction"] = (caseId, text, due) => this.svc.addNextAction(caseId, text, due);
  saveApplication: DataSource["saveApplication"] = (caseId, app) => this.svc.saveApplication(caseId, app);
  listFollowups: DataSource["listFollowups"] = () => this.svc.listFollowups();
  saveFollowup: DataSource["saveFollowup"] = (f) => this.svc.saveFollowup(f);
  completeFollowup: DataSource["completeFollowup"] = (id, result) => this.svc.completeFollowup(id, result);
  getEmployments: DataSource["getEmployments"] = () => this.svc.getEmployments();
  createEmployment: DataSource["createEmployment"] = (e) => this.svc.createEmployment(e);
  correctStartDate: DataSource["correctStartDate"] = (id, d, r) => this.svc.correctStartDate(id, d, r);
  endEmployment: DataSource["endEmployment"] = (id, d, r) => this.svc.endEmployment(id, d, r);
  closeEmployment: DataSource["closeEmployment"] = (id) => this.svc.closeEmployment(id);
  saveRetentionReview: DataSource["saveRetentionReview"] = (r) => this.svc.saveRetentionReview(r);
  addRetentionContact: DataSource["addRetentionContact"] = (c) => this.svc.addRetentionContact(c);
  appendAudit: DataSource["appendAudit"] = ({ actor: _a, ...entry }) => this.svc.appendAudit(entry);
  listAudit: DataSource["listAudit"] = (caseId) => this.svc.listAudit(caseId);

  getPrefs(): Prefs {
    if (typeof window === "undefined") return PrefsSchema.parse({});
    try {
      const raw = window.localStorage.getItem(K.prefs);
      const v = PrefsSchema.safeParse(raw ? JSON.parse(raw) : {});
      return v.success ? v.data : PrefsSchema.parse({});
    } catch {
      return PrefsSchema.parse({});
    }
  }
  setPrefs(p: Partial<Prefs>) {
    this.store.write(K.prefs, { ...this.getPrefs(), ...p });
  }
  consumeNotices() {
    return this.notices.splice(0);
  }
  async resetAll() {
    await this.svc.resetAll();
    this.setPrefs({ last_case_id: null });
  }
}
