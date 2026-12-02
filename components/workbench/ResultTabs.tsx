"use client";

import { useState } from "react";
import { ApplicationsPanel } from "@/components/ApplicationsPanel";
import { CandidateTable } from "@/components/CandidateTable";
import { CompetencyTable } from "@/components/CompetencyTable";
import { CoreQuestionsForm } from "@/components/CoreQuestionsForm";
import { DocEditor } from "@/components/DocEditor";
import { IapForm } from "@/components/IapForm";
import { PackageView } from "@/components/PackageView";
import { PostingsPanel } from "@/components/PostingsPanel";
import type { Step } from "@/lib/domain/types";
import { useCase } from "./CaseContext";

const TABS: Record<Step, { id: string; label: string; render: () => React.ReactNode }[]> = {
  w1: [
    { id: "comp", label: "구직역량", render: () => <CompetencyTable /> },
    { id: "core", label: "6대 핵심 질문", render: () => <CoreQuestionsForm /> },
  ],
  w2: [
    { id: "iap", label: "IAP 입력", render: () => <IapForm /> },
    { id: "pkg", label: "알선 기준 패키지", render: () => <PackageView /> },
  ],
  w3: [
    { id: "post", label: "공고", render: () => <PostingsPanel /> },
    { id: "cand", label: "후보표", render: () => <CandidateTable /> },
    { id: "guide", label: "안내문", render: () => <DocEditor kind="guide" /> },
    { id: "log", label: "알선일지", render: () => <DocEditor kind="log" /> },
    { id: "app", label: "지원 결과·후속조치", render: () => <ApplicationsPanel /> },
  ],
};

export function ResultTabs() {
  const { step } = useCase();
  const tabs = TABS[step];
  const [active, setActive] = useState(tabs[0].id);
  const cur = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div className="card">
      <div className="tabs px-2 pt-1 sm:px-4" role="tablist" aria-label="결과">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === cur.id} onClick={() => setActive(t.id)}
            className={`tab ${t.id === cur.id ? "tab-active" : ""}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="p-3 sm:p-4" role="tabpanel">{cur.render()}</div>
    </div>
  );
}
