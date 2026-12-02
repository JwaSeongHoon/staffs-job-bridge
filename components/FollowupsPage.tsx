"use client";

import Link from "next/link";
import { AlarmClock, CalendarDays, CircleCheckBig, ListTodo } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { useApp } from "@/components/AppProvider";
import { followupStats, isFollowupOverdue } from "@/lib/domain/rules";
import { ACTORS } from "@/lib/domain/schemas";
import type { Followup } from "@/lib/domain/types";
import { RetentionList } from "./RetentionList";

/** S3 후속조치: [알선 후속] / [취업자 사후관리] */
export function FollowupsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "retention" ? "retention" : "followups";
  const go = (t: string) => router.replace(`/followups?tab=${t}`);
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="flex flex-col gap-3 p-3 sm:gap-4 sm:p-5">
        <div className="tabs" role="tablist" aria-label="후속조치 구분">
          {[["followups", "알선 후속"], ["retention", "취업자 사후관리"]].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => go(id)}
              className={`tab ${tab === id ? "tab-active" : ""}`}>{label}</button>
          ))}
        </div>
        {tab === "retention" ? <RetentionList initialEmp={params.get("emp")} /> : <FollowupsTab />}
      </main>
    </div>
  );
}

function Stat({ icon, tone, label, value }: { icon: React.ReactNode; tone: string; label: string; value: React.ReactNode }) {
  return (
    <div className="card flex items-center gap-3 px-3 py-3 sm:px-4">
      <span className={`icon-tile max-sm:hidden ${tone}`} aria-hidden>{icon}</span>
      <div className="min-w-0"><div className="text-xs font-medium text-gray-500">{label}</div><div className="text-xl font-bold text-gray-900">{value}</div></div>
    </div>
  );
}

function FollowupsTab() {
  const { ds, run, today } = useApp();
  const [list, setList] = useState<Followup[]>([]);
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("open");
  const [text, setText] = useState<Record<string, string>>({});
  const load = useCallback(async () => setList((await run(() => ds.listFollowups())) ?? []), [ds, run]);
  useEffect(() => { void load(); }, [load]);

  const stats = followupStats(list, today);
  const shown = list
    .filter((f) => (!owner || f.owner === owner) && (!status || (status === "overdue" ? isFollowupOverdue(f, today) : f.status === status)))
    .sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));

  async function complete(f: Followup) {
    const r = await run(() => ds.completeFollowup(f.id, text[f.id] ?? ""), "후속조치를 완료했습니다.");
    if (r) { setText({ ...text, [f.id]: "" }); await load(); }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat icon={<CircleCheckBig className="size-5" />} tone="bg-brand-50 text-brand-600" label="기한 내 완료 / 기한 도래" value={<>{stats.onTime} <span className="text-sm font-medium text-gray-400">/ {stats.due}</span></>} />
        <Stat icon={<ListTodo className="size-5" />} tone="bg-orange-50 text-orange-600" label="미완료" value={list.filter((f) => f.status === "open").length} />
        <Stat icon={<AlarmClock className="size-5" />} tone="bg-red-50 text-red-600" label="기한 초과" value={list.filter((f) => isFollowupOverdue(f, today)).length} />
        <Stat icon={<CalendarDays className="size-5" />} tone="bg-gray-100 text-gray-600" label="기준일" value={today} />
      </div>
      <div className="card flex flex-wrap items-end gap-3 px-4 py-3 text-sm">
        <div>
          <label className="label" htmlFor="fo">담당자</label>
          <select id="fo" className="input w-32 py-1" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">전체</option>{ACTORS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="fs">상태</label>
          <select id="fs" className="input w-32 py-1" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">전체</option><option value="open">미완료</option><option value="overdue">기한 초과</option><option value="done">완료</option>
          </select>
        </div>
        <span className="w-full pb-1.5 text-xs text-gray-500 sm:ml-auto sm:w-auto">기한순 · 완료 처리에는 결과 한 줄이 필요합니다</span>
      </div>
      <div className="card table-scroll">
        <table className="w-full min-w-[860px] border-collapse text-sm [&_th]:whitespace-nowrap">
          <thead><tr>{["기한", "사례", "무엇을", "연결", "담당자", "상태", "결과·완료 처리"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td className="td text-gray-500" colSpan={7}>후속조치가 없습니다.</td></tr>}
            {shown.map((f) => {
              const over = isFollowupOverdue(f, today);
              return (
                <tr key={f.id}>
                  <td className="td whitespace-nowrap">{f.due_date}</td>
                  <td className="td"><Link className="text-brand-700 underline" href={`/?case=${f.case_id}`}>{f.case_id}</Link></td>
                  <td className="td">{f.action}</td>
                  <td className="td text-xs">{f.ref_type === "retention" ? "사후관리 회차" : f.ref_type === "posting" ? `공고 ${f.ref_id}` : "사례"}</td>
                  <td className="td">{f.owner}</td>
                  <td className="td"><span className={`chip ${f.status === "done" ? "bg-gray-100 text-gray-500" : over ? "bg-red-50 text-red-600" : "bg-brand-50 text-brand-600"}`}>{f.status === "done" ? "완료" : over ? "기한 초과" : "진행"}</span></td>
                  <td className="td">
                    {f.status === "done" ? <span className="text-xs">{f.result} <span className="text-gray-400">({f.done_at?.slice(0, 10)})</span></span> : (
                      <span className="flex gap-1">
                        <input className="input min-w-36 py-0.5 text-xs" aria-label="완료 결과" placeholder="결과 한 줄(필수)" value={text[f.id] ?? ""} onChange={(e) => setText({ ...text, [f.id]: e.target.value })} />
                        <button className="btn-secondary btn-xs" disabled={!(text[f.id] ?? "").trim()} onClick={() => complete(f)}>완료</button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
