import { z } from "zod";
import { CoachCardSchema, CompetencyItemSchema, CoreQuestionsFileSchema, RetentionChecklistFileSchema } from "@/lib/domain/schemas";
import type { CoachCard, CompetencyItem, CoreQuestionsFile, RetentionChecklistFile } from "@/lib/domain/types";
import { parseCsv } from "./csv";
import coreQuestionsJson from "@/data/core-questions.json";
import retentionJson from "@/data/retention-checklist.json";

/** data/core-questions.json — 현업 제공 원문 그대로 */
export const CORE_QUESTIONS: CoreQuestionsFile = CoreQuestionsFileSchema.parse(coreQuestionsJson);
/** data/retention-checklist.json — 기획서 F16 초안 */
export const RETENTION_CHECKLIST: RetentionChecklistFile = RetentionChecklistFileSchema.parse(retentionJson);

export function parseCompetencies(csv: string): CompetencyItem[] {
  return z.array(CompetencyItemSchema).parse(parseCsv(csv).map((r, i) => ({ ...r, sort: i })));
}
export function parseCoachCards(csv: string): CoachCard[] {
  return z.array(CoachCardSchema).parse(parseCsv(csv));
}

export interface AppConfig {
  competencies: CompetencyItem[];
  coachCards: CoachCard[];
}
