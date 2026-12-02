"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { RETENTION_CHECKLIST } from "@/lib/config";
import { checklistItems, completionProblems, entryOf, MILESTONE_LABEL, REVIEW_STATUS_LABEL } from "@/lib/domain/retention";
import { ACTORS } from "@/lib/domain/schemas";
import type { Actor, ContactMethod, Employment, EmploymentResult, ItemStatus, RetentionReview } from "@/lib/domain/types";

const ITEM_STATUSES: ItemStatus[] = ["미확인", "이상 없음", "지원 필요", "해당 없음"];
const METHODS: ContactMethod[] = ["전화", "문자", "대면", "기타"];
const RESULTS: EmploymentResult[] = ["재직 확인", "확인 불가", "퇴사 확인"];

/** 회차별 체크리스트(FR-13). 완료 조건이 안 맞으면 [완료] 비활성 + 부족한 것 안내. 날짜 경과로 상태를 바꾸지 않는다. */
export function RetentionChecklist({ review, employment, onChanged, onEndRequested }: {
  review: RetentionReview; employment: Employment; onChanged: () => void; onEndRequested: (date: string) => void;
}) {
  const { ds, run, today, prefs } = useApp();
  const [d, setD] = useState<RetentionReview>(review);
  const [fu, setFu] = useState<Record<string, { owner: Actor | ""; due: string }>>({});
  const [unreach, setUnreach] = useState<{ open: boolean; owner: Actor | ""; due: string }>({ open: false, owner: prefs.role, due: "" });
  const items = checklistItems(RETENTION_CHECKLIST, d.milestone);
  const readOnly = review.status === "cancelled" || review.status === "completed" || employment.status !== "active";
  const label = MILESTONE_LABEL[d.milestone];

  // [완료] 판단: 지원 필요 항목은 입력 중인 후속조치(담당·기한)가 있으면 충족으로 본다
  const virtual: RetentionReview = {
    ...d,
    checklist_json: Object.fromEntries(items.map((it) => {
      const e = entryOf(d, it.id);
      const pending = e.status === "지원 필요" && !e.followup_id && fu[it.id]?.owner && fu[it.id]?.due;
      return [it.id, pending ? { ...e, followup_id: "pending" } : e];
    })),
  };
  const problems = completionProblems(virtual, RETENTION_CHECKLIST);

  const setItem = (id: string, patch: Partial<ReturnType<typeof entryOf>>) =>
    setD({ ...d, checklist_json: { ...d.checklist_json, [id]: { ...entryOf(d, id), ...patch } } });

  /** 지원 필요 항목의 후속조치를 만들고 followup_id를 채운 사본을 돌려준다 */
  async function withFollowups(base: RetentionReview): Promise<RetentionReview | null> {
    const out = { ...base, checklist_json: { ...base.checklist_json } };
    for (const it of items) {
      const e = entryOf(out, it.id);
      if (e.status !== "지원 필요" || e.followup_id) continue;
      const f = fu[it.id];
      if (!e.note.trim() || !f?.owner || !f.due) continue; // 완료가 아니면 나중에 채워도 된다
      const saved = await run(() => ds.saveFollowup({ case_id: employment.case_id, ref_type: "retention", ref_id: review.id, action: `[${label}] ${it.text} 지원: ${e.note}`, owner: f.owner as Actor, due_date: f.due }));
      if (!saved) return null;
      out.checklist_json[it.id] = { ...e, followup_id: saved.id };
    }
    return out;
  }

  async function addContactIfNew(r: RetentionReview, result: string) {
    if (!r.confirmed_at || !r.contact_method) return true;
    if (review.confirmed_at === r.confirmed_at && review.contact_method === r.contact_method && review.employment_result === r.employment_result) return true;
    return !!(await run(() => ds.addRetentionContact({ review_id: review.id, contacted_at: r.confirmed_at!, method: r.contact_method!, result, note: r.note, actor: prefs.role })));
  }

  async function save(status: RetentionReview["status"]) {
    const r0 = await withFollowups({ ...d, status });
    if (!r0) return;
    if (!(await addContactIfNew(r0, r0.employment_result ?? "연락함"))) return;
    const saved = await run(() => ds.saveRetentionReview(r0), status === "completed" ? `${label} 회차를 완료했습니다.` : `${label} 회차를 저장했습니다.`);
    if (!saved) return;
    onChanged();
    if (saved.employment_result === "퇴사 확인") onEndRequested(saved.confirmed_at ?? today);
  }

  async function markUnreachable() {
    if (!unreach.owner || !unreach.due) return;
    const date = d.confirmed_at && d.confirmed_at <= today ? d.confirmed_at : today;
    const ok = await run(async () => {
      await ds.addRetentionContact({ review_id: review.id, contacted_at: date, method: d.contact_method ?? "전화", result: "연락 불가", note: d.note, actor: prefs.role });
      await ds.saveFollowup({ case_id: employment.case_id, ref_type: "retention", ref_id: review.id, action: `[${label}] 재연락(연락 불가)`, owner: unreach.owner as Actor, due_date: unreach.due });
      // 연락 실패는 퇴사가 아니다: 근속 결과는 '확인 불가', 확인일은 비워 둔다
      return ds.saveRetentionReview({ ...d, status: "unreachable", employment_result: "확인 불가", confirmed_at: null });
    }, "연락 불가로 기록하고 재연락 후속조치를 만들었습니다.");
    if (ok) { setUnreach({ ...unreach, open: false, due: "" }); onChanged(); }
  }

  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-bold">{label} 회차 · 예정일 {d.due_date}</h4>
        <span className="tag-neutral">{REVIEW_STATUS_LABEL[review.status]}</span>
        {review.status !== "completed" && review.status !== "cancelled" && review.due_date < today && <span className="tag-solid-hot">기한 초과</span>}
        {review.status !== "completed" && review.status !== "cancelled" && review.due_date === today && <span className="tag-solid-brand">오늘</span>}
        {readOnly && <span className="text-xs text-gray-500">{review.status === "cancelled" ? "취소된 회차(이력 보존, 수정 불가)" : review.status === "completed" ? "완료된 회차" : "관리 중이 아닌 취업 건"}</span>}
      </div>

      <div className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor={`rc-date-${review.id}`}>실제 연락·확인일</label>
          <input id={`rc-date-${review.id}`} type="date" max={today} className="input" disabled={readOnly} value={d.confirmed_at ?? ""} onChange={(e) => setD({ ...d, confirmed_at: e.target.value || null })} />
        </div>
        <div>
          <label className="label" htmlFor={`rc-m-${review.id}`}>방법</label>
          <select id={`rc-m-${review.id}`} className="input" disabled={readOnly} value={d.contact_method ?? ""} onChange={(e) => setD({ ...d, contact_method: (e.target.value || null) as ContactMethod | null })}>
            <option value="">선택</option>{METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`rc-r-${review.id}`}>근속 확인 결과</label>
          <select id={`rc-r-${review.id}`} className="input" disabled={readOnly} value={d.employment_result ?? ""} onChange={(e) => setD({ ...d, employment_result: (e.target.value || null) as EmploymentResult | null })}>
            <option value="">선택</option>{RESULTS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`rc-n-${review.id}`}>상담 내용 한 줄</label>
          <input id={`rc-n-${review.id}`} className="input" disabled={readOnly} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />
        </div>
      </div>

      <div className="table-scroll">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <thead><tr><th className="th">체크 항목</th><th className="th">상태</th><th className="th w-[40%]">사유·후속조치</th></tr></thead>
        <tbody>
          {items.map((it) => {
            const e = entryOf(d, it.id);
            return (
              <tr key={it.id}>
                <td className="td">{it.text}</td>
                <td className="td">
                  <fieldset className="flex flex-wrap gap-x-3 gap-y-1" disabled={readOnly}>
                    <legend className="sr-only">{it.text} 상태</legend>
                    {ITEM_STATUSES.map((s) => (
                      <label key={s} className="flex items-center gap-1 text-xs">
                        <input type="radio" name={`${review.id}-${it.id}`} checked={e.status === s} onChange={() => setItem(it.id, { status: s })} className="accent-brand-600" />
                        {s}
                      </label>
                    ))}
                  </fieldset>
                </td>
                <td className="td">
                  {(e.status === "지원 필요" || e.status === "해당 없음") && (
                    <input className="input py-1 text-xs" disabled={readOnly} aria-label={`${it.text} 사유`} placeholder={e.status === "지원 필요" ? "지원 필요 사유(필수)" : "해당 없음 사유 한 줄(필수)"}
                      value={e.note} onChange={(ev) => setItem(it.id, { note: ev.target.value })} />
                  )}
                  {e.status === "지원 필요" && (e.followup_id ? (
                    <div className="mt-1 text-xs text-brand-700">✓ 후속조치 연결됨</div>
                  ) : !readOnly && (
                    <div className="mt-1 flex gap-1">
                      <select className="input py-0.5 text-xs" aria-label="후속조치 담당" value={fu[it.id]?.owner ?? ""} onChange={(ev) => setFu({ ...fu, [it.id]: { owner: ev.target.value as Actor, due: fu[it.id]?.due ?? "" } })}>
                        <option value="">담당*</option>{ACTORS.map((a) => <option key={a}>{a}</option>)}
                      </select>
                      <input type="date" className="input py-0.5 text-xs" aria-label="후속조치 기한" value={fu[it.id]?.due ?? ""} onChange={(ev) => setFu({ ...fu, [it.id]: { owner: fu[it.id]?.owner ?? "", due: ev.target.value } })} />
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>

      {!readOnly && (
        <>
          {problems.length > 0 && (
            <ul className="mt-2 list-disc rounded bg-yellow-50 py-1 pl-6 text-xs text-yellow-900" aria-label="완료하려면">
              {problems.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn-secondary" onClick={() => save(review.status === "scheduled" || review.status === "unreachable" ? "in_progress" : review.status)}>저장(진행 중)</button>
            <button className="btn-outline" onClick={() => setUnreach({ ...unreach, open: !unreach.open })} aria-expanded={unreach.open}>연락 불가</button>
            {unreach.open && (
              <span className="flex flex-wrap items-center gap-1 rounded border border-orange-200 bg-orange-50 px-2 py-1 text-xs">
                재연락 담당*
                <select className="input w-24 py-0.5 text-xs" value={unreach.owner} onChange={(e) => setUnreach({ ...unreach, owner: e.target.value as Actor })}>
                  <option value="">선택</option>{ACTORS.map((a) => <option key={a}>{a}</option>)}
                </select>
                기한*
                <input type="date" className="input w-36 py-0.5 text-xs" value={unreach.due} onChange={(e) => setUnreach({ ...unreach, due: e.target.value })} />
                <button className="btn-primary btn-xs" disabled={!unreach.owner || !unreach.due} onClick={markUnreachable}>기록</button>
              </span>
            )}
            <button className="btn-primary w-full sm:ml-auto sm:w-auto" disabled={problems.length > 0} onClick={() => save("completed")} title={problems.join(", ")}>완료</button>
          </div>
          <p className="mt-1 text-xs text-gray-500">연락 실패는 퇴사로 처리하지 않습니다. ‘퇴사 확인’을 저장하면 퇴사 처리로 이어집니다.</p>
        </>
      )}
    </div>
  );
}
