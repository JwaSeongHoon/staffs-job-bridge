"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { isFollowupOverdue } from "@/lib/domain/rules";
import { APPLICATION_RESULTS } from "@/lib/domain/schemas";
import { formatElapsed, elapsed } from "@/lib/domain/retention";
import type { ApplicationResult, Employment, EmploymentStore, Followup } from "@/lib/domain/types";
import { EmploymentForm } from "./EmploymentForm";
import { FollowupDialog } from "./FollowupDialog";

/** 지원 결과·후속조치(FR-10) + 취업자 등록 진입(FR-12) */
export function ApplicationsPanel() {
  const { ds, run, today } = useApp();
  const { bundle, act } = useCase();
  const caseId = bundle.case.id;
  const [fus, setFus] = useState<Followup[]>([]);
  const [emp, setEmp] = useState<EmploymentStore | null>(null);
  const [form, setForm] = useState({ posting_id: "", job: "", result: "지원함" as ApplicationResult, reason: "", at: today });
  const [register, setRegister] = useState<{ applicationId: string | null; postingId: string | null } | null>(null);
  const [doneText, setDoneText] = useState<Record<string, string>>({});

  async function loadSide() {
    setFus(((await run(() => ds.listFollowups())) ?? []).filter((f) => f.case_id === caseId));
    setEmp((await run(() => ds.getEmployments())) ?? null);
  }
  useEffect(() => { void loadSide(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [caseId, bundle.case.updated_at]);

  function pickPosting(id: string) {
    const p = bundle.postings.find((x) => x.id === id);
    setForm({ ...form, posting_id: id, job: p ? p.title : form.job });
  }
  async function saveApp() {
    const a = await act(() => ds.saveApplication(caseId, { posting_id: form.posting_id || null, job: form.job, result: form.result, reason: form.reason, at: form.at }), "지원 결과를 기록했습니다.");
    if (!a) return;
    if (a.result === "입사") setRegister({ applicationId: a.id, postingId: a.posting_id });
    setForm({ ...form, reason: "" });
  }
  async function complete(f: Followup) {
    const r = await run(() => ds.completeFollowup(f.id, doneText[f.id] ?? ""), "후속조치를 완료했습니다.");
    if (r) { setDoneText({ ...doneText, [f.id]: "" }); await loadSide(); }
  }

  const regPosting = register?.postingId ? bundle.postings.find((p) => p.id === register.postingId) : undefined;
  const myEmps = emp?.employments.filter((e) => e.case_id === caseId) ?? [];

  return (
    <div className="flex flex-col gap-4">
      {/* 지원 결과 */}
      <section>
        <h3 className="mb-1 text-sm font-bold">지원 결과</h3>
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 p-2">
          <div>
            <label className="label" htmlFor="app-post">공고</label>
            <select id="app-post" className="input w-36 max-w-full" value={form.posting_id} onChange={(e) => pickPosting(e.target.value)}>
              <option value="">(공고 없음)</option>
              {bundle.postings.map((p) => <option key={p.id} value={p.id}>{p.id} {p.title}</option>)}
            </select>
          </div>
          <div className="min-w-40 flex-1">
            <label className="label" htmlFor="app-job">직무 *</label>
            <input id="app-job" className="input" value={form.job} onChange={(e) => setForm({ ...form, job: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="app-res">결과</label>
            <select id="app-res" className="input w-28" value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value as ApplicationResult })}>
              {APPLICATION_RESULTS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="app-at">날짜</label>
            <input id="app-at" type="date" className="input w-36" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} />
          </div>
          <div className="min-w-32 flex-1">
            <label className="label" htmlFor="app-reason">사유·메모</label>
            <input id="app-reason" className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
          <button className="btn-primary" onClick={saveApp} disabled={!form.job.trim()}>기록</button>
          <button className="btn-outline" onClick={() => setRegister({ applicationId: null, postingId: null })}>취업자 등록 (공고 없는 취업)</button>
        </div>
        {form.result === "채용예정" && <p className="mt-1 text-xs text-orange-700">채용예정은 취업으로 세지 않으며 사후관리 일정을 만들지 않습니다. 실제 입사를 확인한 뒤 ‘입사’로 기록하세요.</p>}
        {form.result === "입사" && <p className="mt-1 text-xs text-brand-700">‘입사’를 기록하면 취업자 등록 폼이 열립니다.</p>}
        {register && (
          <div className="mt-2">
            <EmploymentForm
              caseId={caseId}
              applicationId={register.applicationId}
              defaults={{
                owner: bundle.case.created_by,
                company_alias: regPosting?.company,
                job: regPosting?.title ?? (bundle.ledger.goal || undefined),
                conditions: regPosting ? [regPosting.wage, regPosting.hours, regPosting.employment_type].filter(Boolean).join(" / ") : "",
                route: register.applicationId ? "알선" : "본인취업",
              }}
              onCancel={() => setRegister(null)}
              onDone={() => { setRegister(null); void loadSide(); }}
            />
          </div>
        )}
        {bundle.applications.length > 0 && (
          <div className="table-scroll mt-2">
          <table className="w-full min-w-[480px] border-collapse text-xs">
            <thead><tr><th className="th">날짜</th><th className="th">공고</th><th className="th">직무</th><th className="th">결과</th><th className="th">사유</th></tr></thead>
            <tbody>{[...bundle.applications].reverse().map((a) => (
              <tr key={a.id}><td className="td whitespace-nowrap">{a.at}</td><td className="td">{a.posting_id ?? "—"}</td><td className="td">{a.job}</td><td className="td font-semibold">{a.result}</td><td className="td">{a.reason || "—"}</td></tr>
            ))}</tbody>
          </table>
          </div>
        )}
      </section>

      {/* 취업·사후관리 */}
      {myEmps.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-bold">취업·사후관리</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {myEmps.map((e: Employment) => {
              const done = emp!.reviews.filter((r) => r.employment_id === e.id && r.status === "completed").length;
              return (
                <li key={e.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 px-2 py-1">
                  <b>{e.company_alias}</b> {e.job} · 취업일 {e.start_date} · 취업 후 {formatElapsed(elapsed(e.start_date, e.end_date ?? today))} · 완료 {done}/7
                  <span className="tag-neutral">{{ active: "관리 중", ended: "퇴사", closed: "6개월 관리완료" }[e.status]}</span>
                  <Link className="btn-ghost btn-xs ml-auto" href={`/followups?tab=retention&emp=${e.id}`}>사후관리 기록 →</Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* 후속조치 */}
      <section>
        <h3 className="mb-1 text-sm font-bold">후속조치 (담당자·기한 필수)</h3>
        <FollowupDialog caseId={caseId} refType="case" refId={null} onSaved={() => void loadSide()} />
        <ul className="mt-2 flex flex-col gap-1">
          {fus.sort((a, b) => (a.due_date < b.due_date ? -1 : 1)).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 px-2 py-1 text-sm">
              <span className={`chip ${f.status === "done" ? "bg-gray-100 text-gray-500" : isFollowupOverdue(f, today) ? "bg-red-50 text-red-600" : "bg-brand-50 text-brand-600"}`}>
                {f.status === "done" ? "완료" : isFollowupOverdue(f, today) ? "기한 초과" : "진행"}
              </span>
              <span className={f.status === "done" ? "text-gray-500" : ""}>{f.action}</span>
              <span className="text-xs text-gray-500">{f.owner} · {f.due_date}{f.ref_id ? ` · 연결 ${f.ref_type}:${f.ref_id}` : ""}</span>
              {f.status === "done" ? (
                <span className="ml-auto text-xs text-gray-600">결과: {f.result}</span>
              ) : (
                <span className="flex w-full gap-1 sm:ml-auto sm:w-auto">
                  <input className="input py-0.5 text-xs sm:w-48" aria-label="완료 결과" placeholder="결과 한 줄(필수)" value={doneText[f.id] ?? ""} onChange={(e) => setDoneText({ ...doneText, [f.id]: e.target.value })} />
                  <button className="btn-secondary btn-xs" disabled={!(doneText[f.id] ?? "").trim()} onClick={() => complete(f)}>완료</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* 다음 행동 */}
      <section>
        <h3 className="mb-1 text-sm font-bold">다음 행동</h3>
        {bundle.next_actions.length === 0 ? <p className="text-xs text-gray-500">없음</p> : (
          <ul className="list-disc pl-5 text-sm">{bundle.next_actions.map(([t, d], i) => <li key={i}>{t} <span className="text-xs text-gray-500">({d})</span></li>)}</ul>
        )}
      </section>
    </div>
  );
}
