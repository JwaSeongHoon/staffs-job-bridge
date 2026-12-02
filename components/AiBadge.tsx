/** AI가 만든 영역 표시 */
export function AiBadge({ text = "AI 제안 — 상담사 확인 필요" }: { text?: string }) {
  return (
    <span className="tag-violet" title="AI가 만든 초안입니다. 상담사가 확인해야 합니다.">
      ✦ {text}
    </span>
  );
}
