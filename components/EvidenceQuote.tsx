"use client";

import { verifyQuote } from "@/lib/domain/rules";

/** 근거 문장: 원문과 문자열 대조해 없으면 '근거 확인 불가'. 누르면 원문에서 강조. */
export function EvidenceQuote({ quote, source, onFocus }: { quote: string; source: string; onFocus?: (q: string) => void }) {
  if (!quote.trim()) return <span className="text-xs text-gray-400">—</span>;
  const ok = verifyQuote(quote, source);
  if (!ok)
    return (
      <span className="text-xs text-red-600" title={`AI가 낸 근거: ${quote}`}>
        ⚠ 근거 확인 불가
      </span>
    );
  return (
    <button type="button" onClick={() => onFocus?.(quote)} className="text-left text-xs text-gray-600 underline decoration-dotted underline-offset-2 hover:text-brand-700" title="원문에서 강조">
      “{quote}”
    </button>
  );
}
