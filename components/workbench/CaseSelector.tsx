"use client";

import type { CaseSummary } from "@/lib/domain/types";

export function CaseSelector({ cases, value, onChange, onCreate }: {
  cases: CaseSummary[]; value: string | null; onChange: (id: string) => void; onCreate: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">
        사례
        <select className="input w-36 min-w-0 py-1" value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-label="사례 선택">
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}{c.is_example ? " (예제)" : ""}
            </option>
          ))}
        </select>
      </label>
      <button className="btn-outline btn-xs py-1" onClick={onCreate}>+ 새 사례</button>
    </div>
  );
}
