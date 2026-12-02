// 모델 출력 스키마(R3, PRD §13.6). AnalysisResultSchema(기획서 9.3)에서 만든다.
// 구조화 출력은 튜플(prefixItems)을 받지 않으므로 튜플 필드만 객체로 바꿔 모델에 주고,
// 응답을 받은 뒤 원래 튜플 모양으로 되돌려 AnalysisResultSchema로 다시 검사한다.
import { z } from "zod";
import { AnalysisResultSchema, LedgerCertaintySchema } from "@/lib/domain/schemas";
import type { AnalysisResult } from "@/lib/domain/types";

const base = AnalysisResultSchema.shape;

export const ModelOutputSchema = AnalysisResultSchema.extend({
  cards: z.array(z.object({
    t: z.string(),
    items: z.array(z.object({ label: z.string(), value: z.string() })),
  })),
  ledger: base.ledger.unwrap().extend({
    conds: z.array(z.object({ item: z.string(), value: z.string(), certainty: LedgerCertaintySchema })).optional(),
  }).optional(),
  next: z.array(z.object({ text: z.string(), due: z.string() })),
  // 최대 3개 제한은 후처리에서 자른다(4개가 왔다고 전체를 실패로 만들지 않는다)
  coach: z.array(base.coach.unwrap().element),
});
export type ModelOutput = z.infer<typeof ModelOutputSchema>;

/** 모델 출력 → AnalysisResult(튜플 복원). 검사에 실패하면 ZodError */
export function fromModelOutput(o: ModelOutput): AnalysisResult {
  return AnalysisResultSchema.parse({
    ...o,
    cards: o.cards.map((c) => ({ t: c.t, items: c.items.map((i) => [i.label, i.value]) })),
    ledger: o.ledger ? { ...o.ledger, conds: o.ledger.conds?.map((c) => [c.item, c.value, c.certainty]) } : undefined,
    next: o.next.map((n) => [n.text, n.due]),
    coach: o.coach.filter((c) => /^K(0[1-9]|1\d|2[0-4])$/.test(c.k)).slice(0, 3),
  });
}
