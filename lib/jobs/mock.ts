import { CASE_POSTINGS, POSTING_TEXT } from "@/lib/data/mock/postings";
import type { JobSource } from "./JobSource";
import { parsePostings } from "./paste";

/** 사례에 연결된 가상 공고(J01A~J07A) */
export const mockJobSource: JobSource = {
  id: "mock",
  available: () => true,
  async fetch(query) {
    if (!("caseId" in query)) return [];
    const ids = CASE_POSTINGS[query.caseId] ?? [];
    return parsePostings(ids.map((i) => POSTING_TEXT[i]).join("\n\n"), "mock", new Date().toISOString());
  },
};
