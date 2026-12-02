import { z } from "zod";

/** 공고 검색 요청(FR-7): 직무 키워드·지역·임금 범위만. 다른 필드가 오면 거부한다(.strict()) — 구직자 정보 유출 방지 */
export const JobQuerySchema = z.object({
  keyword: z.string().trim().min(1).max(100),
  region: z.string().max(100).optional(),
  wageMin: z.number().int().nonnegative().optional(),
  wageMax: z.number().int().nonnegative().optional(),
}).strict();
