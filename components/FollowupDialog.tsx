"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ACTORS } from "@/lib/domain/schemas";
import type { Actor, Followup } from "@/lib/domain/types";

/** 후속조치 입력: 무엇을 / 누가 / 언제까지. 담당자·기한이 비면 저장 버튼이 동작하지 않는다(불변 규칙 5). */
export function FollowupDialog({ caseId, refType, refId, defaultAction = "", onSaved, compact }: {
  caseId: string; refType: Followup["ref_type"]; refId: string | null; defaultAction?: string;
  onSaved?: (f: Followup) => void; compact?: boolean;
}) {
  const { ds, run, prefs } = useApp();
  const [action, setAction] = useState(defaultAction);
  const [owner, setOwner] = useState<Actor | "">(prefs.role);
  const [due, setDue] = useState("");
  const ok = action.trim() && owner && due;

  async function save() {
    if (!ok) return;
    const f = await run(() => ds.saveFollowup({ case_id: caseId, ref_type: refType, ref_id: refId, action: action.trim(), owner: owner as Actor, due_date: due }), "후속조치를 등록했습니다.");
    if (f) { setAction(""); setDue(""); onSaved?.(f); }
  }

  return (
    <div className={`flex flex-wrap items-end gap-2 ${compact ? "" : "rounded-lg border border-gray-200 p-2"}`}>
      <div className="w-full min-w-48 flex-1 sm:w-auto">
        <label className="label" htmlFor={`fu-a-${refId ?? caseId}`}>무엇을</label>
        <input id={`fu-a-${refId ?? caseId}`} className="input" value={action} onChange={(e) => setAction(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor={`fu-o-${refId ?? caseId}`}>누가 *</label>
        <select id={`fu-o-${refId ?? caseId}`} className="input w-28" value={owner} onChange={(e) => setOwner(e.target.value as Actor)}>
          <option value="">선택</option>
          {ACTORS.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`fu-d-${refId ?? caseId}`}>언제까지 *</label>
        <input id={`fu-d-${refId ?? caseId}`} type="date" className="input w-40" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <button className="btn-primary" onClick={save} disabled={!ok} title={ok ? "" : "무엇을·담당자·기한이 모두 있어야 저장됩니다"}>후속조치 등록</button>
    </div>
  );
}
