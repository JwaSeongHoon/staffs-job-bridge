"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { useCase } from "@/components/workbench/CaseContext";
import { findPii, piiMessage } from "@/lib/guard";
import { loadHealth } from "@/lib/health";
import { jobkoreaSource } from "@/lib/jobs/jobkorea";
import { JOB_SEARCH_UNAVAILABLE } from "@/lib/jobs/JobSource";
import { mockJobSource } from "@/lib/jobs/mock";
import { pasteJobSource } from "@/lib/jobs/paste";

/** 공고 가져오기(FR-7): 목 공고 / 원문 붙여넣기 / (R4) 잡코리아 검색 */
export function PostingsPanel() {
  const { ds, run, notify } = useApp();
  const { bundle, act } = useCase();
  const [paste, setPaste] = useState(false);
  const [raw, setRaw] = useState("");
  const [searchMsg, setSearchMsg] = useState("");
  const [canSearch, setCanSearch] = useState(false);
  const [searching, setSearching] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [region, setRegion] = useState("");
  useEffect(() => { void loadHealth().then(() => setCanSearch(jobkoreaSource.available())); }, []);

  async function loadMock() {
    const ps = (await run(() => mockJobSource.fetch({ caseId: bundle.case.id }))) ?? [];
    if (!ps.length) return notify("이 사례에 연결된 목 공고가 없습니다. 공고 원문을 붙여넣어 주세요.");
    await act(() => ds.savePostings(bundle.case.id, ps), `목 공고 ${ps.length}건을 불러왔습니다.`);
  }
  async function importPaste() {
    const pii = findPii(raw);
    if (pii.length) return run(async () => { throw new Error(piiMessage(pii)); });
    const ps = (await run(() => pasteJobSource.fetch({ raw }))) ?? [];
    if (!ps.length) return notify("‘[공고 ID] 제목’으로 시작하는 블록을 찾지 못했습니다.");
    const r = await act(async () => { await ds.savePostings(bundle.case.id, ps); return true; }, `공고 ${ps.length}건을 가져왔습니다.`);
    if (r) { setRaw(""); setPaste(false); }
  }
  function search() {
    // 잡코리아(R4): 서버 Route Handler에서만, JobQuery(직무 키워드·지역·임금 범위)만 전송. /api/health의 jobs가 거짓이면 사용 불가.
    if (!jobkoreaSource.available()) return setSearchMsg(JOB_SEARCH_UNAVAILABLE);
    setSearchMsg("");
    setSearching(!searching);
  }
  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!keyword.trim()) return notify("직무 키워드를 입력하세요.");
    let ps: Awaited<ReturnType<typeof jobkoreaSource.fetch>> = [];
    try {
      ps = await jobkoreaSource.fetch({ keyword: keyword.trim(), region: region.trim() || undefined });
    } catch (err) {
      return setSearchMsg(err instanceof Error ? err.message : JOB_SEARCH_UNAVAILABLE);
    }
    if (!ps.length) return notify("검색 결과가 없습니다.");
    const r = await act(async () => { await ds.savePostings(bundle.case.id, ps); return true; }, `공고 ${ps.length}건을 가져왔습니다.`);
    if (r) setSearching(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-secondary" onClick={loadMock}>목 공고 불러오기</button>
        <button className="btn-secondary" onClick={() => setPaste(!paste)} aria-expanded={paste}>원문 붙여넣기</button>
        <button
          className={canSearch ? "btn-secondary" : "btn border border-dashed border-gray-300 text-gray-400"}
          aria-disabled={!canSearch} aria-expanded={canSearch ? searching : undefined} onClick={search}
          title={canSearch ? "직무 키워드·지역만 서버로 보냅니다" : "잡코리아 API가 연결되지 않았습니다"}
        >
          공고 검색 (잡코리아)
        </button>
        {searchMsg && <span className="text-sm text-orange-brand" role="status">{searchMsg}</span>}
      </div>
      {searching && (
        <form onSubmit={runSearch} className="flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 p-2">
          <div><label className="label" htmlFor="job-keyword">직무 키워드</label><input id="job-keyword" className="input h-8" value={keyword} onChange={(e) => setKeyword(e.target.value)} /></div>
          <div><label className="label" htmlFor="job-region">지역(선택)</label><input id="job-region" className="input h-8" value={region} onChange={(e) => setRegion(e.target.value)} /></div>
          <button className="btn-primary btn-xs">검색</button>
          <span className="text-xs text-gray-500">구직자 정보는 보내지 않습니다.</span>
        </form>
      )}
      {paste && (
        <div className="rounded-lg border border-gray-200 p-2">
          <label className="label" htmlFor="posting-raw">공고 원문 (블록마다 ‘[공고 ID] 제목’으로 시작, ‘회사: / 근무지: / 실제 근무지: / 필수: / 우대: / 임금: / 근무시간: / 고용형태: / 마감:’ 줄을 읽습니다)</label>
          <textarea id="posting-raw" className="input h-32 font-mono text-xs" value={raw} onChange={(e) => setRaw(e.target.value)} />
          <div className="mt-1 text-right"><button className="btn-primary btn-xs" onClick={importPaste}>가져오기</button></div>
        </div>
      )}
      {bundle.postings.length === 0 ? (
        <p className="text-sm text-gray-500">공고가 없습니다. 목 공고를 불러오거나 원문을 붙여넣으세요. ③ 자료 붙여넣기 칸의 공고도 분석 시 함께 저장됩니다.</p>
      ) : (
        <div className="table-scroll">
        <table className="w-full min-w-[720px] table-fixed border-collapse text-xs">
          <colgroup><col className="w-14" /><col className="w-[22%]" /><col className="w-[24%]" /><col /><col className="w-24" /><col className="w-20" /></colgroup>
          <thead><tr><th className="th">ID</th><th className="th">제목·회사</th><th className="th">근무지(제목 / 본문 실제)</th><th className="th">필수 / 우대</th><th className="th">임금·시간·형태</th><th className="th">마감·출처</th></tr></thead>
          <tbody>
            {bundle.postings.map((p) => {
              const differ = p.region_actual && p.region_title && !p.region_actual.startsWith(p.region_title.slice(0, 5));
              return (
                <tr key={p.id}>
                  <td className="td font-bold">{p.id}</td>
                  <td className="td">{p.title}<div className="text-gray-500">{p.company || "—"}</div></td>
                  <td className="td">
                    {p.region_title || "—"}
                    <div className={differ ? "font-semibold text-red-600" : "text-gray-500"}>{differ ? "⚠ 본문: " : "본문: "}{p.region_actual || "미기재"}</div>
                  </td>
                  <td className="td">{p.required.join(" / ") || "—"}<div className="text-gray-500">우대: {p.preferred.join(" / ") || "—"}</div></td>
                  <td className="td">{p.wage || "—"}<div className="text-gray-500">{p.hours || "—"} · {p.employment_type || "—"}</div></td>
                  <td className="td">{p.deadline || "—"}<div className="text-gray-400">{p.source}</div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
