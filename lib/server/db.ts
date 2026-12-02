import "server-only";
// Supabase 저장소(R2). 서버 전용 키(secret)는 RLS를 우회하므로 이 모듈 밖으로 내보내지 않는다.
// 여러 행 쓰기와 이력은 stepup_commit 한 번(= 한 트랜잭션)으로 저장한다(supabase/migrations/0002_functions.sql).
import { createClient, type PostgrestError, type SupabaseClient } from "@supabase/supabase-js";
import { ConflictError, NotFoundError, StorageError, ValidationError } from "@/lib/data/errors";
import { auditFromRows, bundleFromRow, commitPayload, employmentsFromRow, followupsFromRows, seedPayload, type LoadedRow } from "@/lib/data/rows";
import type { Commit, LoadedCase, SeedData, Store } from "@/lib/data/service";
import type { AuditEntry, CaseBundle, EmploymentStore, Followup } from "@/lib/domain/types";
import { serverEnv } from "./env";

let client: SupabaseClient | null = null;

export function dbConfigured(): boolean {
  return !!(serverEnv.supabaseUrl() && serverEnv.supabaseSecretKey());
}

export function getDb(): SupabaseClient {
  if (!dbConfigured()) throw new StorageError("서버 저장소가 설정되지 않았습니다(SUPABASE_URL, SUPABASE_SECRET_KEY).");
  if (!client) {
    client = createClient(serverEnv.supabaseUrl(), serverEnv.supabaseSecretKey(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

/** DB 오류 → 저장 계층 오류. SQL·상세 내용은 화면으로 보내지 않고 코드만 로그에 남긴다 */
function fail(op: string, e: PostgrestError | null): never {
  const code = e?.code ?? "";
  console.error(`[db] ${op} 실패 code=${code || "unknown"}`);
  if (code === "40001" || code === "23505") throw new ConflictError();
  if (code.startsWith("22") || code.startsWith("23")) throw new ValidationError("저장할 수 없는 값이 있습니다. 입력을 확인해 주세요.");
  throw new StorageError("서버 저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export class SupabaseStore implements Store {
  constructor(private readonly db: SupabaseClient = getDb()) {}

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.db.rpc(fn, args);
    if (error) fail(fn, error);
    return data as T;
  }

  async caseIds(): Promise<string[]> {
    const { data, error } = await this.db.from("cases").select("id").order("seq");
    if (error) fail("caseIds", error);
    return (data ?? []).map((r) => String(r.id));
  }
  async loadCase(id: string): Promise<LoadedCase> {
    const rows = await this.rpc<LoadedRow[]>("stepup_load_cases", { p_ids: [id] });
    if (!rows?.length) throw new NotFoundError(`${id} 사례를 찾을 수 없습니다.`);
    return bundleFromRow(rows[0]);
  }
  async loadAllCases(): Promise<CaseBundle[]> {
    const rows = await this.rpc<LoadedRow[]>("stepup_load_cases", { p_ids: null });
    return (rows ?? []).map((r) => bundleFromRow(r).bundle);
  }
  async loadFollowups(): Promise<Followup[]> {
    const { data, error } = await this.db.from("followups").select("*").order("seq");
    if (error) fail("loadFollowups", error);
    return followupsFromRows(data ?? []);
  }
  async loadEmployments(): Promise<EmploymentStore> {
    return employmentsFromRow(await this.rpc("stepup_load_employments", {}));
  }
  async loadAudit(caseId?: string): Promise<AuditEntry[]> {
    let q = this.db.from("audit_log").select("*").order("seq", { ascending: false }).limit(2000);
    if (caseId) q = q.eq("case_id", caseId);
    const { data, error } = await q;
    if (error) fail("loadAudit", error);
    return auditFromRows((data ?? []).reverse());
  }
  async nextCaseId(): Promise<string> {
    return this.rpc<string>("stepup_next_case_id", {});
  }
  async commit(c: Commit): Promise<void> {
    await this.rpc("stepup_commit", { p: commitPayload(c) });
  }
  async reset(seed: SeedData): Promise<void> {
    await this.rpc("stepup_commit", { p: seedPayload(seed) });
  }
}

/** /api/health용: DB에 닿는지 */
export async function pingDb(): Promise<boolean> {
  if (!dbConfigured()) return false;
  try {
    const { error } = await getDb().from("cases").select("id", { head: true, count: "exact" }).limit(1);
    return !error;
  } catch {
    return false;
  }
}
