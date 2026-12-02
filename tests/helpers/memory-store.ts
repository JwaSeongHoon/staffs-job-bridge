// 시험용 메모리 저장소(PRD §13.9). LocalStore와 같은 병합 규칙.
import { NotFoundError } from "@/lib/data/errors";
import { seedData, type Commit, type LoadedCase, type SeedData, type Store } from "@/lib/data/service";
import type { AuditEntry, CaseBundle, EmploymentStore, Followup } from "@/lib/domain/types";

const clone = <T>(v: T): T => structuredClone(v);
function mergeById<T extends { id: string }>(base: T[], add: T[] = []): T[] {
  const m = new Map(base.map((x) => [x.id, x]));
  for (const x of add) m.set(x.id, x);
  return [...m.values()];
}

export class MemoryStore implements Store {
  cases = new Map<string, CaseBundle>();
  followups: Followup[] = [];
  emp: EmploymentStore = { employments: [], reviews: [], contacts: [] };
  audit: AuditEntry[] = [];
  commits = 0;

  constructor(seed: SeedData = seedData()) {
    this.load(seed);
  }
  private load(seed: SeedData) {
    this.cases = new Map(seed.bundles.map((b) => [b.case.id, clone(b)]));
    this.followups = clone(seed.followups);
    this.emp = clone(seed.employments);
    this.audit = [];
  }
  async caseIds() { return [...this.cases.keys()]; }
  async loadCase(id: string): Promise<LoadedCase> {
    const b = this.cases.get(id);
    if (!b) throw new NotFoundError(`${id} 사례를 찾을 수 없습니다.`);
    return { bundle: clone(b), rev: null };
  }
  async loadAllCases() { return [...this.cases.values()].map(clone); }
  async loadFollowups() { return clone(this.followups); }
  async loadEmployments() { return clone(this.emp); }
  async loadAudit(caseId?: string) { return clone(caseId ? this.audit.filter((a) => a.case_id === caseId) : this.audit); }
  async nextCaseId() {
    const max = [...this.cases.keys()].filter((i) => /^N\d+$/.test(i)).map((i) => +i.slice(1)).reduce((a, b) => Math.max(a, b), 0);
    return `N${String(max + 1).padStart(2, "0")}`;
  }
  async commit(c: Commit) {
    this.commits++;
    for (const { next } of c.cases ?? []) this.cases.set(next.case.id, clone(next));
    this.followups = mergeById(this.followups, clone(c.followups));
    this.emp = {
      employments: mergeById(this.emp.employments, clone(c.employments)),
      reviews: mergeById(this.emp.reviews, clone(c.reviews)),
      contacts: mergeById(this.emp.contacts, clone(c.contacts)),
    };
    this.audit.push(...clone(c.audit ?? []));
  }
  async reset(seed: SeedData) { this.load(seed); }
}
