"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ACTORS } from "@/lib/domain/schemas";
import type { Actor, Employment } from "@/lib/domain/types";

/** 취업자 등록(FR-12): 실제 취업일(미래 불가)·취업처(가상명)·담당 상담사 필수. 등록하면 7개 관리 회차 생성. */
export function EmploymentForm({ caseId, defaults, applicationId, onDone, onCancel }: {
  caseId: string;
  defaults: { company_alias?: string; job?: string; conditions?: string; owner: Actor; route?: Employment["route"] };
  applicationId: string | null;
  onDone: (e: Employment) => void;
  onCancel: () => void;
}) {
  const { ds, run, today } = useApp();
  const [f, setF] = useState({
    start_date: "", company_alias: defaults.company_alias ?? "", owner: defaults.owner, route: defaults.route ?? ("알선" as Employment["route"]),
    job: defaults.job ?? "", conditions: defaults.conditions ?? "", note: "",
  });
  const future = !!f.start_date && f.start_date > today;
  const ok = f.start_date && !future && f.company_alias.trim() && f.owner;

  async function submit() {
    if (!ok) return;
    const e = await run(() => ds.createEmployment({ ...f, case_id: caseId, application_id: applicationId }), "취업자를 등록하고 7개 관리 회차를 만들었습니다.");
    if (e) onDone(e);
  }

  return (
    <div className="rounded-lg border-2 border-brand-200 bg-brand-50/40 p-3" role="group" aria-label="취업자 등록">
      <h3 className="mb-2 text-sm font-bold text-brand-700">취업자 등록 — 실제 입사 확인 후 등록합니다 (채용예정은 등록하지 않음)</h3>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="emp-start">실제 취업일 *</label>
          <input id="emp-start" type="date" max={today} className={`input ${future ? "border-red-500" : ""}`} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
          {future && <p className="text-xs text-red-600" role="alert">미래 날짜는 등록할 수 없습니다.</p>}
        </div>
        <div>
          <label className="label" htmlFor="emp-co">취업처(가상명) *</label>
          <input id="emp-co" className="input" value={f.company_alias} onChange={(e) => setF({ ...f, company_alias: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="emp-owner">담당 상담사 *</label>
          <select id="emp-owner" className="input" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value as Actor })}>
            {ACTORS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="emp-route">취업경로</label>
          <select id="emp-route" className="input" value={f.route} onChange={(e) => setF({ ...f, route: e.target.value as Employment["route"] })}>
            {["알선", "본인취업", "기타"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="emp-job">직무</label>
          <input id="emp-job" className="input" value={f.job} onChange={(e) => setF({ ...f, job: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="emp-cond">근무조건</label>
          <input id="emp-cond" className="input" value={f.conditions} onChange={(e) => setF({ ...f, conditions: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="emp-note">비고</label>
          <input id="emp-note" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
      </div>
      <p className="mt-2 text-xs text-gray-500">1주 회차(입사일 + 7일)가 ‘1주 이내 근무조건 확인’ 후속조치를 겸합니다. 경과기간은 저장하지 않고 입사일과 기준일로 매번 계산합니다.</p>
      <div className="mt-2 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onCancel}>취소</button>
        <button className="btn-primary" onClick={submit} disabled={!ok}>등록</button>
      </div>
    </div>
  );
}
