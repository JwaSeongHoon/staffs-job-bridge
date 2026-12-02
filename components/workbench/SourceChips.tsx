export function SourceChips({ kinds }: { kinds: string[] }) {
  if (!kinds.length) return <span className="text-xs text-gray-400">자료를 붙여넣으면 종류가 표시됩니다</span>;
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label="자료 종류">
      <span className="text-xs text-gray-500">칩:</span>
      {kinds.map((k) => <span key={k} className="tag-label">{k}</span>)}
    </div>
  );
}
