"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { latestAnalysis } from "@/lib/domain/apply";
import { ensureGoalPrefix, hasGoalConflict } from "@/lib/domain/rules";

/** 구직자 안내문·알선상담일지(FR-9): 선택한 공고의 AI 초안을 편집·저장·복사. 공식기록 아님. */
export function DocEditor({ kind }: { kind: "guide" | "log" }) {
  const { bundle } = useCase();
  const selected = bundle.matches.filter((m) => m.selected);
  const [pid, setPid] = useState(selected[0]?.posting_id ?? "");
  const cur = selected.find((m) => m.posting_id === pid) ? pid : selected[0]?.posting_id ?? "";

  if (!selected.length) return <p className="text-sm text-gray-500">후보표에서 [알선 후보로 선택]한 공고가 있어야 문서를 만들 수 있습니다.</p>;
  return (
    <div>
      {selected.length > 1 && (
        <label className="mb-2 flex items-center gap-2 text-sm">
          공고
          <select className="input w-auto" value={cur} onChange={(e) => setPid(e.target.value)}>
            {selected.map((m) => <option key={m.posting_id}>{m.posting_id}</option>)}
          </select>
        </label>
      )}
      <DocBody key={`${cur}-${kind}`} postingId={cur} kind={kind} />
    </div>
  );
}

function DocBody({ postingId, kind }: { postingId: string; kind: "guide" | "log" }) {
  const { ds, notify } = useApp();
  const { bundle, act } = useCase();
  const key = `${postingId}:${kind}`;
  const saved = bundle.docs.find((d) => d.key === key);
  const ai = latestAnalysis(bundle, "w3")?.result_json?.docs.find((d) => d.posting_id === postingId && d.kind === kind);
  const conflict = hasGoalConflict(bundle.checks, bundle.pending_goal_change);
  const posting = bundle.postings.find((p) => p.id === postingId);
  const title = saved?.title ?? ai?.t ?? `${kind === "guide" ? "구직자 안내문" : "알선상담일지"} — ${postingId} ${posting?.title ?? ""}`;
  const initial = saved?.body ?? ai?.b ?? "";
  const [text, setText] = useState(kind === "guide" && conflict && initial ? ensureGoalPrefix(initial) : initial);

  async function copy() {
    await navigator.clipboard.writeText(text);
    notify("문서를 복사했습니다. 기존 시스템에 붙여넣어 공식기록으로 남기세요.", "ok");
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="tag-new">AI 초안 — 공식기록이 아닙니다</span>
        <h3 className="text-sm font-bold">{title}</h3>
        {saved && <span className="text-xs text-gray-400">수정본 저장 {new Date(saved.updated_at).toLocaleString("ko-KR")}</span>}
      </div>
      {!ai && !saved && <p className="mb-2 text-xs text-gray-500">이 공고의 AI 초안이 없습니다. 직접 작성할 수 있습니다.</p>}
      {kind === "guide" && conflict && <p className="mb-2 text-xs text-red-600">목표 충돌이 있어 첫 줄에 [목표 재상담 후 안내 권장]을 붙였습니다.</p>}
      <label htmlFor={`doc-${kind}`} className="sr-only">{title}</label>
      <textarea id={`doc-${kind}`} className="input h-72 font-mono text-[13px] leading-5" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <button className="btn-secondary" onClick={() => act(() => ds.saveDoc(bundle.case.id, key, title, text), "수정본을 사례에 저장했습니다.")}>수정본 저장</button>
        <button className="btn-primary" onClick={copy}>이 문서 복사</button>
      </div>
    </div>
  );
}
