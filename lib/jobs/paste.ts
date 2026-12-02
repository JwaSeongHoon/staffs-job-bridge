// 공고 원문 붙여넣기 파서: `[공고 ID] 제목`으로 시작하는 블록 단위로 자른다. 파싱하지 못한 필드는 비워 둔다.
import type { Posting } from "@/lib/domain/types";
import type { JobSource } from "./JobSource";

const FIELD: Record<string, keyof Posting | "required" | "preferred"> = {
  회사: "company",
  근무지: "region_title",
  "제목 근무지": "region_title",
  "실제 근무지": "region_actual",
  임금: "wage",
  급여: "wage",
  근무시간: "hours",
  고용형태: "employment_type",
  필수: "required",
  필수요건: "required",
  우대: "preferred",
  우대요건: "preferred",
  마감: "deadline",
};

export function parsePostings(raw: string, source: Posting["source"], fetchedAt: string): Posting[] {
  const text = raw.replace(/\r\n?/g, "\n");
  const starts = [...text.matchAll(/^\s*\[공고 ([^\]\s]+)\]\s*(.*)$/gm)];
  return starts.map((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index! : text.length;
    // 블록 안의 다른 머리말([알선 이력] 등)에서 끊는다
    let block = text.slice(m.index!, end);
    const stop = block.slice(m[0].length).search(/^\s*\[(?!공고 )[^\]]+\]/m);
    if (stop >= 0) block = block.slice(0, m[0].length + stop);
    const p: Posting = {
      id: m[1], source, external_id: m[1], title: m[2].trim(), company: "", body: block.trim(),
      region_title: "", region_actual: "", wage: "", hours: "", employment_type: "", required: [], preferred: [],
      deadline: "", fetched_at: fetchedAt,
    };
    for (const line of block.split("\n").slice(1)) {
      const lm = /^\s*[-·]?\s*([^:：]+)[:：]\s*(.+)$/.exec(line);
      if (!lm) continue;
      const key = FIELD[lm[1].trim()];
      if (!key) continue;
      const val = lm[2].trim();
      if (key === "required" || key === "preferred") p[key] = [...p[key], ...val.split(/\s*\/\s*/).filter(Boolean)];
      else (p as Record<string, unknown>)[key] = val;
    }
    if (!p.region_actual) p.region_actual = "";
    return p;
  });
}

export const pasteJobSource: JobSource = {
  id: "paste",
  available: () => true,
  async fetch(query) {
    if (!("raw" in query)) return [];
    return parsePostings(query.raw, "paste", new Date().toISOString());
  },
};
