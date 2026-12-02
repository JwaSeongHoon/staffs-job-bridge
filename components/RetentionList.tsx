"use client";

import Link from "next/link";
import { AlarmClock, CalendarClock, CircleCheckBig, HandHelping, Hourglass, Users, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import {
  buildRetentionRow, canClose, formatElapsed, MILESTONE_LABEL, REVIEW_STATUS_LABEL, sortRows, summarizeRows, type RetentionRow,
} from "@/lib/domain/retention";
import { ACTORS } from "@/lib/domain/schemas";
import type { EmploymentStore, Followup, Milestone } from "@/lib/domain/types";
import { RetentionChecklist } from "./RetentionChecklist";

type DueFilter = "" | "overdue" | "today" | "scheduled";

/** 취업자 사후관리 현황(FR-14) + 상세 패널 */
export function RetentionList({ initialEmp }: { initialEmp: string | null }) {
  const { ds, run, today } = useApp();
  const [store, setStore] = useState<EmploymentStore | null>(null);
  const [fus, setFus] = useState<Followup[]>([]);
  const [sel, setSel] = useState<string | null>(initialEmp);
  const [f, setF] = useState({ owner: "", band: "", due: "" as DueFilter, result: "", support: false });

  const load = useCallback(async () => {
    setStore((await run(() => ds.getEmployments())) ?? null);
    setFus((await run(() => ds.listFollowups())) ?? []);
  }, [ds, run]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(
    () => (store ? sortRows(store.employments.map((e) => buildRetentionRow(e, store.reviews, store.contacts, today))) : []),
    [store, today],
  );
  if (!store) return <p className="p-4 text-gray-500">불러오는 중…</p>;

  const summary = summarizeRows(rows);
  const bands = [...new Set(rows.map((r) => r.band))].filter((b) => b !== "-");
  const shown = rows.filter((r) =>
    (!f.owner || r.employment.owner === f.owner) &&
    (!f.band || r.band === f.band) &&
    (!f.due || (f.due === "overdue" ? r.overdue : f.due === "today" ? r.dueToday : !r.overdue && !r.dueToday && !!r.next)) &&
    (!f.result || (r.latestResult ?? "확인 전") === f.result) &&
    (!f.support || r.supportNeeded));
  const selected = rows.find((r) => r.employment.id === sel) ?? null;

  const cards: [string, number, LucideIcon, string][] = [
    ["관리 중", summary.active, Users, "bg-brand-50 text-brand-600"],
    ["오늘 관리 대상", summary.today, CalendarClock, "bg-brand-50 text-brand-600"],
    ["기한 초과", summary.overdue, AlarmClock, "bg-red-50 text-red-600"],
    ["지원 필요", summary.support, HandHelping, "bg-orange-50 text-orange-600"],
    ["6개월 도래·미확인", summary.m6Unverified, Hourglass, "bg-violet-50 text-violet-600"],
    ["6개월 관리완료", summary.closed, CircleCheckBig, "bg-green-50 text-green-700"],
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {cards.map(([label, n, Icon, tone]) => (
          <div key={label} className="card flex items-center gap-3 px-3 py-3 sm:px-4">
            <span className={`icon-tile max-sm:hidden ${tone}`}><Icon className="size-5" aria-hidden /></span>
            <div className="min-w-0">
              <div className="text-xs font-medium text-gray-500">{label}</div>
              <div className="text-xl font-bold text-gray-900">{n}<span className="ml-0.5 text-xs font-medium text-gray-400">명</span></div>
            </div>
          </div>
        ))}
      </div>

      <div className="card flex flex-wrap items-end gap-3 px-4 py-3 text-sm">
        <Filter label="담당자" value={f.owner} onChange={(v) => setF({ ...f, owner: v })} options={[...ACTORS]} />
        <Filter label="개월차" value={f.band} onChange={(v) => setF({ ...f, band: v })} options={bands} />
        <Filter label="기한" value={f.due} onChange={(v) => setF({ ...f, due: v as DueFilter })} options={[["overdue", "초과"], ["today", "오늘"], ["scheduled", "예정"]]} />
        <Filter label="근속 확인 상태" value={f.result} onChange={(v) => setF({ ...f, result: v })} options={["재직 확인", "확인 불가", "퇴사 확인", "확인 전"]} />
        <label className="flex items-center gap-1 pb-1.5"><input type="checkbox" checked={f.support} onChange={(e) => setF({ ...f, support: e.target.checked })} /> 지원 필요만</label>
        <span className="w-full pb-1.5 text-xs text-gray-500 sm:ml-auto sm:w-auto">정렬: 기한 초과 → 오늘 → 예정일 · 기준일 {today}</span>
      </div>

      <div className="card table-scroll">
        <table className="w-full min-w-[1080px] border-collapse text-sm max-lg:[&_td]:whitespace-nowrap max-lg:[&_th]:whitespace-nowrap">
          <thead>
            <tr>
              {["가명 ID", "취업처·직무", "취업일", "경과기간", "관리 구간", "다음 관리일", "최근 근속 확인", "완료 회차", "담당자", "상태", ""].map((h) => <th key={h} className="th">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td className="td text-gray-500" colSpan={11}>조건에 맞는 취업자가 없습니다.</td></tr>}
            {shown.map((r) => (
              <tr key={r.employment.id} className={r.employment.id === sel ? "bg-brand-50" : ""}>
                <td className="td font-bold"><Link className="text-brand-700 underline" href={`/?case=${r.employment.case_id}`}>{r.employment.case_id}</Link></td>
                <td className="td">{r.employment.company_alias}<div className="text-xs text-gray-500">{r.employment.job || "—"}</div></td>
                <td className="td whitespace-nowrap">{r.employment.start_date}</td>
                <td className="td">취업 후 {formatElapsed(r.elapsed)}<div className="text-xs text-gray-500">{r.elapsed.totalDays}일 경과{r.employment.status === "ended" ? " (퇴사일까지)" : ""}</div></td>
                <td className="td">{r.band}</td>
                <td className="td">
                  {r.next ? <>{r.next.due_date} <span className="text-xs text-gray-500">({MILESTONE_LABEL[r.next.milestone]})</span></> : "없음"}
                  <div className="flex gap-1">
                    {r.overdue && <span className="tag-solid-hot">기한 초과</span>}
                    {r.dueToday && <span className="tag-solid-brand">오늘</span>}
                  </div>
                </td>
                <td className="td">{r.employment.latest_verified_at ?? "—"}<div className="text-xs text-gray-500">{r.latestResult ?? "확인 전"}</div></td>
                <td className="td">{r.completedCount}/7</td>
                <td className="td">{r.employment.owner}</td>
                <td className="td"><span className={statusDot(r)}>{r.statusLabel}</span>{r.supportNeeded && <div className="mt-1"><span className="tag-new">지원 필요</span></div>}</td>
                <td className="td"><button className="btn-outline btn-xs" onClick={() => setSel(r.employment.id)}>사후관리 기록</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && <RetentionDetail key={selected.employment.id} row={selected} followups={fus} onChanged={load} />}
    </div>
  );
}

/** 상태 점: 진행중(초록) / 검토중(파랑) / 대기(주황) / 종료(회색) + 기한 초과(빨강) */
function statusDot(r: RetentionRow) {
  if (r.employment.status !== "active") return "dot-gray";
  if (r.overdue) return "dot-red";
  if (r.dueToday) return "dot-blue";
  if (r.supportNeeded) return "dot-orange";
  return "dot-green";
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: (string | [string, string])[] }) {
  const id = `flt-${label}`;
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="input w-32 py-1" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">전체</option>
        {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o}>{o}</option>))}
      </select>
    </div>
  );
}

function RetentionDetail({ row, followups, onChanged }: { row: RetentionRow; followups: Followup[]; onChanged: () => Promise<void> }) {
  const { ds, run, today } = useApp();
  const emp = row.employment;
  const [m, setM] = useState<Milestone>(row.next?.milestone ?? "week1");
  const [panel, setPanel] = useState<"" | "correct" | "end">("");
  const [form, setForm] = useState({ date: "", reason: "" });
  const review = row.reviews.find((r) => r.milestone === m)!;
  const ids = new Set(row.reviews.map((r) => r.id));
  const myFus = followups.filter((x) => x.ref_type === "retention" && x.ref_id && ids.has(x.ref_id));

  async function correct() {
    const ok = await run(async () => { await ds.correctStartDate(emp.id, form.date, form.reason); return true; }, "취업일을 정정하고 미완료 회차 예정일을 다시 계산했습니다.");
    if (ok) { setPanel(""); await onChanged(); }
  }
  async function end() {
    const ok = await run(async () => { await ds.endEmployment(emp.id, form.date, form.reason); return true; }, "퇴사를 기록했습니다. 미완료 회차는 취소(이력 보존)했습니다.");
    if (ok) { setPanel(""); await onChanged(); }
  }
  async function close() {
    if (!confirm("6개월 회차 재직 확인을 바탕으로 사후관리를 종결합니다. 계속할까요?")) return;
    const ok = await run(async () => { await ds.closeEmployment(emp.id); return true; }, "6개월 관리완료로 종결했습니다.");
    if (ok) await onChanged();
  }

  return (
    <section className="card p-3 sm:p-4" aria-label="사후관리 상세">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <h3 className="text-base font-bold">{emp.case_id} · {emp.company_alias}</h3>
        <span>직무 {emp.job || "—"}</span>
        <span>취업일 <b>{emp.start_date}</b> ({emp.route})</span>
        <span>취업 후 <b>{formatElapsed(row.elapsed)}</b> · {row.elapsed.totalDays}일 경과 · {row.band}</span>
        <span>6개월 도래 <b>{row.m6Date}</b></span>
        <span>담당 {emp.owner}</span>
        <span className="tag-neutral">{{ active: "관리 중", ended: `퇴사 ${emp.end_date} (${emp.end_reason})`, closed: `6개월 관리완료 ${emp.closed_at?.slice(0, 10)}` }[emp.status]}</span>
        <span className="flex flex-wrap gap-1 sm:ml-auto">
          {emp.status === "active" && <>
            <button className="btn-ghost btn-xs" onClick={() => { setPanel(panel === "correct" ? "" : "correct"); setForm({ date: emp.start_date, reason: "" }); }}>취업일 정정</button>
            <button className="btn-ghost btn-xs" onClick={() => { setPanel(panel === "end" ? "" : "end"); setForm({ date: today, reason: "" }); }}>퇴사 확인</button>
            <button className="btn-primary btn-xs" disabled={!canClose(emp, row.reviews)} onClick={close}
              title="6개월 도래일 이후 날짜로 6개월 회차 재직 확인이 완료되어야 합니다">종결 확인</button>
          </>}
        </span>
      </div>
      {panel && (
        <div className="mb-2 flex flex-wrap items-end gap-2 rounded border border-orange-200 bg-orange-50 p-2 text-sm">
          <div>
            <label className="label" htmlFor="emp-d">{panel === "correct" ? "정정 취업일" : "퇴사일"}</label>
            <input id="emp-d" type="date" max={today} className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          <div className="min-w-48 flex-1">
            <label className="label" htmlFor="emp-r">{panel === "correct" ? "정정 사유" : "퇴사 사유"} *</label>
            <input id="emp-r" className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
          <button className="btn-primary" disabled={!form.date || !form.reason.trim()} onClick={panel === "correct" ? correct : end}>저장</button>
          <span className="text-xs text-gray-600">{panel === "correct" ? "완료된 회차는 그대로, 미완료 회차 예정일만 다시 계산합니다." : "경과기간은 퇴사일까지로 고정되고 미완료 회차는 취소됩니다. 재취업은 새 취업 건으로 등록하세요."}</span>
        </div>
      )}

      <div className="no-scrollbar mb-2 flex gap-1 overflow-x-auto" role="tablist" aria-label="관리 회차">
        {row.reviews.map((r) => (
          <button key={r.id} role="tab" aria-selected={r.milestone === m} onClick={() => setM(r.milestone)}
            className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs whitespace-nowrap transition-colors ${r.milestone === m ? "border-brand-600 bg-brand-600 text-white shadow-sm" : "border-gray-200 bg-white text-gray-700 hover:border-brand-200 hover:bg-brand-50"}`}>
            <div className="font-bold">{MILESTONE_LABEL[r.milestone]}</div>
            <div>{r.due_date.slice(5)} · {REVIEW_STATUS_LABEL[r.status]}{r.status !== "completed" && r.status !== "cancelled" && r.due_date < today ? " ⚠" : ""}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
        <RetentionChecklist key={`${review.id}-${review.updated_at}`} review={review} employment={emp} onChanged={() => void onChanged()}
          onEndRequested={(date) => { setPanel("end"); setForm({ date, reason: "" }); }} />
        <div className="flex flex-col gap-3">
          <div>
            <h4 className="mb-1 text-sm font-bold">연락 이력</h4>
            {row.contacts.length === 0 ? <p className="text-xs text-gray-500">없음</p> : (
              <ul className="flex flex-col gap-1 text-xs">
                {[...row.contacts].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map((c) => {
                  const rv = row.reviews.find((r) => r.id === c.review_id);
                  return <li key={c.id} className="rounded border border-gray-100 px-2 py-1"><b>{c.contacted_at}</b> {rv ? MILESTONE_LABEL[rv.milestone] : ""} · {c.method} · {c.result}{c.note ? ` · ${c.note}` : ""} <span className="text-gray-400">({c.actor})</span></li>;
                })}
              </ul>
            )}
          </div>
          <div>
            <h4 className="mb-1 text-sm font-bold">후속조치</h4>
            {myFus.length === 0 ? <p className="text-xs text-gray-500">없음</p> : (
              <ul className="flex flex-col gap-1 text-xs">
                {myFus.map((x) => <li key={x.id} className="rounded border border-gray-100 px-2 py-1">{x.status === "done" ? "✓" : x.due_date < today ? "⚠" : "•"} {x.action} · {x.owner} · {x.due_date}{x.status === "done" ? ` · ${x.result}` : ""}</li>)}
              </ul>
            )}
            <p className="mt-1 text-[11px] text-gray-400">완료 처리는 [알선 후속] 탭에서 합니다.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
