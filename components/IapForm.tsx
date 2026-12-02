"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { CORE_QUESTIONS } from "@/lib/config";
import { latestAnalysis, latestIap } from "@/lib/domain/apply";
import { answersFor, isSensitiveOption } from "@/lib/domain/core-questions";
import { iapDiff, iapTexts, prefillIap, scopeConflictChecks } from "@/lib/domain/rules";
import { IapFieldsSchema } from "@/lib/domain/schemas";
import { findPiiIn, piiMessage } from "@/lib/guard";
import type { CondFlag, IapFields } from "@/lib/domain/types";
import { AiBadge } from "./AiBadge";

const SUPPORT = ["직업훈련", "일경험", "구직기술", "바로 입사지원", "기타"]; // 기획서 초안 [확정 필요]
const FLAGS: CondFlag[] = ["필수", "선호", "협의"];

export function IapForm() {
  const { bundle } = useCase();
  const a = latestAnalysis(bundle, "w2");
  // 분석·확정·목표 변경 결정이 바뀔 때만 입력란을 다시 채운다(입력 중 포커스 유지)
  return <IapFormInner key={`${a?.id ?? "none"}-${bundle.iap_versions.length}-${bundle.pending_goal_change ?? ""}`} />;
}

function IapFormInner() {
  const { ds, run } = useApp();
  const { bundle, act } = useCase();
  const caseId = bundle.case.id;
  const prev = latestIap(bundle);
  const draft = latestAnalysis(bundle, "w2")?.result_json?.iap_draft;
  const base: IapFields = bundle.iap_work?.values ?? (prev ? IapFieldsSchema.parse({ ...prev, change_reason: "" }) : IapFieldsSchema.parse({}));
  const [touched, setTouched] = useState<string[]>(bundle.iap_work?.touched ?? []);
  const [v, setV] = useState<IapFields>(() => prefillIap(base, bundle.iap_work?.touched ?? [], bundle.ledger, draft));
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function set<K extends keyof IapFields>(k: K, value: IapFields[K]) {
    const nv = { ...v, [k]: value };
    const nt = touched.includes(k) ? touched : [...touched, k];
    setV(nv);
    setTouched(nt);
    setErr(null);
    if (timer.current) clearTimeout(timer.current);
    // 개인정보 형식이 있으면 작성 중 내용도 저장하지 않는다(FR-11). 입력 중 경고창 대신 아래 문구로 알린다.
    if (findPiiIn(...iapTexts(nv)).length) return;
    timer.current = setTimeout(() => void run(() => ds.saveIapWork(caseId, nv, nt)), 400);
  }
  const pii = findPiiIn(...iapTexts(v));

  const checkScope = () =>
    act(() => ds.upsertRuleChecks(caseId, "w2", scopeConflictChecks(caseId, v.scope, bundle.ledger.excluded), "rule:scope"));

  async function confirmIap() {
    if (pii.length) return setErr(piiMessage(pii));
    if (!v.goal.trim()) return setErr("목표 직무를 입력하세요.");
    if (prev && !v.change_reason.trim()) return setErr("이전 버전이 있으면 변경사유를 입력해야 합니다.");
    if (timer.current) clearTimeout(timer.current);
    await act(() => ds.saveIap(caseId, v), `IAP v${(prev?.version ?? 0) + 1}을 확정했습니다. 알선 기준 패키지를 만들었습니다.`);
  }

  const diff = prev ? iapDiff(IapFieldsSchema.parse({ ...prev, change_reason: "" }), { ...v, change_reason: "" }) : [];

  return (
    <div className="flex flex-col gap-3">
      <CoreSummary />
      <GoalChangeBanner />
      {draft && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
          <AiBadge /> 원장 값 → AI 초안(iap_draft) 순으로 미리 채웠습니다. 상담사가 고친 칸은 덮어쓰지 않습니다.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="목표 직무 *" id="goal"><input id="goal" className="input" value={v.goal} onChange={(e) => set("goal", e.target.value)} /></Field>
        <Field label="동일직무 범위" id="scope" hint="알선 때 공고 대조 범위. 제외 업무는 '(운전 제외)'처럼 괄호로">
          <input id="scope" className="input" value={v.scope} onChange={(e) => set("scope", e.target.value)} onBlur={checkScope} />
        </Field>
        <Field label="희망지역·통근" id="region"><input id="region" className="input" value={v.region} onChange={(e) => set("region", e.target.value)} /></Field>
        {(["wage", "hours", "employment_type"] as const).map((k) => (
          <Field key={k} label={{ wage: "희망임금", hours: "근무시간", employment_type: "고용형태" }[k]} id={k}>
            <div className="flex gap-1">
              <input id={k} className="input" value={v[k]} onChange={(e) => set(k, e.target.value)} />
              <select className="input w-20 shrink-0" aria-label="조건 구분" value={v.cond_flags[k]} onChange={(e) => set("cond_flags", { ...v.cond_flags, [k]: e.target.value as CondFlag })}>
                {FLAGS.map((f) => <option key={f}>{f}</option>)}
              </select>
            </div>
          </Field>
        ))}
        <div className="sm:col-span-2 lg:col-span-3">
          <Field label="경력 (자유 서술)" id="career"><textarea id="career" className="input h-16" value={v.career} onChange={(e) => set("career", e.target.value)} /></Field>
        </div>
        <fieldset className="sm:col-span-2 lg:col-span-3">
          <legend className="label">필요한 도움 (복수 선택)</legend>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {SUPPORT.map((s) => (
              <label key={s} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" className="accent-brand-600" checked={v.support_needs.includes(s)}
                  onChange={(e) => set("support_needs", e.target.checked ? SUPPORT.filter((x) => x === s || v.support_needs.includes(x)) : v.support_needs.filter((x) => x !== s))} />
                {s}
              </label>
            ))}
            <input className="input min-w-40 flex-1" aria-label="필요한 도움 메모" placeholder="메모" value={v.support_note} onChange={(e) => set("support_note", e.target.value)} />
          </div>
        </fieldset>
        <div className="sm:col-span-2">
          <Field label="활동계획·기간 (예시 기간을 넣지 않습니다)" id="plan"><textarea id="plan" className="input h-16" value={v.plan} onChange={(e) => set("plan", e.target.value)} /></Field>
        </div>
        <Field label="집중취업알선 희망 기간 (앱이 계산하지 않음)" id="ip-start">
          <div className="flex items-center gap-1">
            <input id="ip-start" type="date" className="input" value={v.intensive_period.start} onChange={(e) => set("intensive_period", { ...v.intensive_period, start: e.target.value })} />
            <span>~</span>
            <input type="date" aria-label="집중취업알선 끝" className="input" value={v.intensive_period.end} onChange={(e) => set("intensive_period", { ...v.intensive_period, end: e.target.value })} />
          </div>
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <Field label={`변경사유${prev ? " * (이전 버전이 있어 필수)" : ""}`} id="reason">
            <input id="reason" className={`input ${err?.includes("변경사유") ? "border-red-500" : ""}`} value={v.change_reason} onChange={(e) => set("change_reason", e.target.value)} />
          </Field>
        </div>
      </div>
      {diff.length > 0 && (
        <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-2">
          <div className="mb-1 text-xs font-bold text-orange-800">이전 버전(v{prev!.version}) 대비 바뀐 칸 {diff.length}개</div>
          <div className="table-scroll">
          <table className="w-full min-w-[420px] text-xs">
            <thead><tr><th className="th w-32">항목</th><th className="th">v{prev!.version}</th><th className="th">지금 입력</th></tr></thead>
            <tbody>{diff.map((d) => <tr key={d.field}><td className="td font-semibold">{d.field}</td><td className="td text-gray-500">{d.before || "—"}</td><td className="td">{d.after || "—"}</td></tr>)}</tbody>
          </table>
          </div>
        </div>
      )}
      {pii.length > 0 && (
        <p className="rounded-md border border-red-300 bg-red-50 px-2 py-1.5 text-sm text-red-700" role="alert">
          ⚠ {piiMessage(pii)} 해당 내용을 지우거나 가명으로 바꾸면 다시 저장됩니다.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {err && <span className="text-sm text-red-600" role="alert">{err}</span>}
        {bundle.iap_versions.length > 0 && (
          <span className="text-xs text-gray-500">
            확정 이력: {[...bundle.iap_versions].sort((x, y) => x.version - y.version).map((x) => `v${x.version} ${x.created_at.slice(0, 10)} ${x.created_by}${x.change_reason ? `(${x.change_reason})` : ""}`).join(" · ")}
          </span>
        )}
        <button className="btn-primary w-full sm:ml-auto sm:w-auto" onClick={confirmIap}>IAP 확정 (새 버전 저장)</button>
      </div>
    </div>
  );
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="mt-0.5 text-[11px] text-gray-400">{hint}</p>}
    </div>
  );
}

/** ② 위쪽: 상담사 확인 응답 읽기 전용 요약 + 검토 방향 한 줄 + 미확인 n건 (FR-3 IAP 연계) */
function CoreSummary() {
  const { bundle } = useCase();
  const defs = CORE_QUESTIONS.questions;
  const answers = answersFor(defs, bundle.core_answers, bundle.case.id, bundle.case.updated_at);
  const unconfirmed = defs.filter((_, i) => answers[i].status !== "confirmed");
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-2">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <b>6대 핵심 질문 (상담사 확인 응답, 읽기 전용)</b>
        {unconfirmed.length > 0 && <span className="tag-new">미확인 {unconfirmed.length}건: {unconfirmed.map((d) => d.id).join(", ")}</span>}
        <span className="text-gray-400 sm:ml-auto">자동 점수화·유형 분류·필요한 도움 자동 선택은 하지 않습니다</span>
      </div>
      <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 gap-y-0.5 text-xs">
        {defs.map((d, i) => {
          const a = answers[i];
          return (
            <li key={d.id} className="flex gap-1">
              <span className="w-24 shrink-0 font-semibold text-gray-700">{d.id.slice(1)}. {d.topic}</span>
              <span className="min-w-0">
                {a.status === "confirmed"
                  ? a.options.map((o) => (isSensitiveOption(d, o) ? `${o}🔒` : o)).join(", ") + (a.other_note ? ` (기타: ${a.other_note}🔒)` : "")
                  : <em className="text-yellow-700">미확인</em>}
                <span className="block text-gray-400">↳ {d.iap_hint}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 새 희망직무가 IAP 목표와 다르면 덮어쓰지 않고 변경 여부를 묻는다(FR-5) */
function GoalChangeBanner() {
  const { ds } = useApp();
  const { bundle, act } = useCase();
  const pending = bundle.pending_goal_change;
  if (!pending) return null;
  const cur = latestIap(bundle)?.goal ?? bundle.ledger.goal;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 p-2 text-sm" role="alert">
      <span>⚠ 새 희망직무 <b>“{pending}”</b>가 현재 IAP 목표 <b>“{cur}”</b>와 다릅니다. IAP와 원장을 덮어쓰지 않았습니다. 목표를 바꿀까요?</span>
      <button className="btn-primary btn-xs ml-auto shrink-0" onClick={() => act(() => ds.resolveGoalChange(bundle.case.id, true), "IAP 입력란 목표에 반영했습니다. 변경사유를 적고 확정하세요.")}>변경 상담으로 반영</button>
      <button className="btn-secondary btn-xs shrink-0" onClick={() => act(() => ds.resolveGoalChange(bundle.case.id, false))}>지금은 유지</button>
    </div>
  );
}
