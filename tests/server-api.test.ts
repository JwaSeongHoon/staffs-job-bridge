import { describe, expect, it } from "vitest";
import { errorResult, type ApiResult } from "@/lib/server/http";
import { handleApi } from "@/lib/server/router";
import { MemoryStore } from "./helpers/memory-store";

const TODAY = "2026-12-02";

function api(store = new MemoryStore(), allowReset = false) {
  const call = async (method: string, path: string, body?: unknown): Promise<ApiResult> => {
    const [p, q = ""] = path.split("?");
    try {
      return await handleApi({ method, path: p.split("/").filter(Boolean), query: new URLSearchParams(q), body }, { store, actor: "상담사A", today: TODAY, allowReset });
    } catch (e) {
      return errorResult(e, "test");
    }
  };
  return { store, call };
}
const code = (r: ApiResult) => (r.body as { error?: { code: string; message: string } }).error;

describe("저장 API 라우터(R2, §13.4)", () => {
  it("사례 목록·상세를 돌려준다", async () => {
    const { call } = api();
    const list = await call("GET", "cases");
    expect(list.status).toBe(200);
    expect((list.body as unknown[]).length).toBe(3);
    expect((await call("GET", "cases/C01")).status).toBe(200);
    expect((await call("GET", "cases/ZZZ")).status).toBe(404);
  });
  it("새 사례는 N01부터 발급하고 이력을 남긴다(불변 규칙 6)", async () => {
    const { call, store } = api();
    const r = await call("POST", "cases", {});
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).toContain("N01");
    expect(store.audit.length).toBeGreaterThan(0);
  });
  it("모르는 경로는 404, 메서드가 다르면 405", async () => {
    const { call } = api();
    expect((await call("GET", "nope")).status).toBe(404);
    expect((await call("DELETE", "cases")).status).toBe(405);
  });
  it("모르는 필드는 거부한다(.strict)", async () => {
    const { call } = api();
    const r = await call("PATCH", "cases/C01", { current_step: "w2", hack: 1 });
    expect(r.status).toBe(400);
  });
  it("불변 규칙 5: 담당자·기한 없는 후속조치는 저장하지 않는다", async () => {
    const { call, store } = api();
    const before = store.followups.length;
    const r = await call("POST", "followups", { case_id: "C01", ref_type: "case", ref_id: "C01", action: "연락", owner: "", due_date: "" });
    expect(r.status).toBe(400);
    expect(code(r)?.message).toContain("담당자");
    expect(store.followups.length).toBe(before);
  });
  it("주민번호·전화번호 형식이 있으면 저장하지 않는다", async () => {
    const { call, store } = api();
    const r = await call("POST", "cases/C01/inputs", { step: "w1", body: "연락처 010-1234-5678", kinds: [] });
    expect(r.status).toBe(422);
    expect(JSON.stringify(store.cases.get("C01"))).not.toContain("010-1234-5678");
  });
  it("미래 날짜는 취업일로 등록할 수 없다", async () => {
    const { call } = api();
    const r = await call("POST", "employments", {
      case_id: "C01", application_id: null, job: "사무", route: "알선", conditions: "", note: "", owner: "상담사A",
      start_date: "2026-12-03", company_alias: "가상(주)",
    });
    expect(r.status).toBe(400);
    expect(code(r)?.message).toContain("미래");
  });
  it("취업자 등록 시 회차 7개를 함께 만든다", async () => {
    const { call, store } = api();
    const r = await call("POST", "employments", {
      case_id: "C01", application_id: null, job: "사무", route: "알선", conditions: "", note: "", owner: "상담사A",
      start_date: "2026-12-01", company_alias: "가상(주)",
    });
    expect(r.status).toBe(201);
    const id = (r.body as { id: string }).id;
    expect(store.emp.reviews.filter((x) => x.employment_id === id)).toHaveLength(7);
  });
  it("불변 규칙 7: 6개월 회차 확인 전에는 종결할 수 없다", async () => {
    const { call, store } = api();
    const r = await call("POST", "employments/seed-emp-C07/close", {});
    expect(r.status).toBe(400);
    expect(store.emp.employments.find((e) => e.id === "seed-emp-C07")?.status).toBe("active");
  });
  it("사후관리 완료는 체크리스트 조건을 채워야 한다", async () => {
    const { call, store } = api();
    const rv = store.emp.reviews.find((x) => x.id === "seed-rv-C07-m6")!;
    const r = await call("PUT", `retention-reviews/${rv.id}`, { ...rv, status: "completed" });
    expect(r.status).toBe(400);
    expect(code(r)?.message).toContain("완료할 수 없습니다");
  });
  it("회차 저장은 예정일을 바꾸지 않는다", async () => {
    const { call, store } = api();
    const rv = store.emp.reviews.find((x) => x.id === "seed-rv-C01-m3")!;
    const r = await call("PUT", `retention-reviews/${rv.id}`, { ...rv, due_date: "2030-01-01", note: "메모" });
    expect(r.status).toBe(200);
    expect(store.emp.reviews.find((x) => x.id === rv.id)?.due_date).toBe(rv.due_date);
  });
  it("초기화는 ALLOW_RESET일 때만", async () => {
    expect((await api().call("POST", "admin/reset", {})).status).toBe(403);
    expect((await api(new MemoryStore(), true).call("POST", "admin/reset", {})).status).toBe(200);
  });
});
