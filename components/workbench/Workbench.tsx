"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { useApp } from "@/components/AppProvider";
import type { CaseSummary } from "@/lib/domain/types";
import { CaseSelector } from "./CaseSelector";
import { CaseWorkspace } from "./CaseWorkspace";

/** S1 상담 작업대: 사례를 고르고, 사례마다 작업 공간을 새로 그린다(key=사례 ID → 이전 사례 정보가 남지 않음, T12). */
export function Workbench() {
  const { ds, prefs, setPrefs, run, version } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseId, setCaseId] = useState<string | null>(null);

  const loadCases = useCallback(async () => {
    const list = (await run(() => ds.listCases())) ?? [];
    setCases(list);
    return list;
  }, [ds, run]);

  useEffect(() => {
    (async () => {
      const list = await loadCases();
      const want = params.get("case") ?? prefs.last_case_id;
      const pick = list.find((c) => c.id === want)?.id ?? list[0]?.id ?? null;
      setCaseId(pick);
      if (pick) setPrefs({ last_case_id: pick });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  function select(id: string) {
    setCaseId(id);
    setPrefs({ last_case_id: id });
    const q = new URLSearchParams(params.toString());
    q.set("case", id);
    router.replace(`/?${q.toString()}`);
  }

  async function createCase() {
    const c = await run(() => ds.createCase(), "새 사례를 만들었습니다.");
    if (!c) return;
    await loadCases();
    select(c.id);
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader>
        <div className="flex flex-col gap-2 border-t border-gray-100 px-3 py-2 sm:px-5 md:h-14 md:flex-row md:items-center md:gap-4 md:py-0">
          <CaseSelector cases={cases} value={caseId} onChange={select} onCreate={createCase} />
          <div id="step-tabs-slot" className="no-scrollbar -mx-3 min-w-0 flex-1 overflow-x-auto px-3 sm:mx-0 sm:px-0" />
        </div>
      </AppHeader>
      {caseId ? (
        <CaseWorkspace key={caseId} caseId={caseId} onChanged={loadCases} />
      ) : (
        <div className="p-8 text-gray-500">사례가 없습니다. [+새 사례]를 눌러 시작하세요.</div>
      )}
    </div>
  );
}
