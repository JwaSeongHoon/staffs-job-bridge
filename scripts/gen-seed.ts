// supabase/seed.sql 생성: 시드의 원본은 lib/data/mock/seed.ts 하나다. seed.sql은 손으로 고치지 않는다(PRD §13.5).
// 실행: npm run db:seed:gen
// seed.sql은 stepup_commit(reset)을 한 번 부른다 → 모든 표를 비우고 시드를 넣는다.
import fs from "node:fs";
import path from "node:path";
import { seedPayload } from "@/lib/data/rows";
import { seedData } from "@/lib/data/service";

const json = JSON.stringify(seedPayload(seedData()));
let tag = "seed";
while (json.includes(`$${tag}$`)) tag += "_";

const sql = `-- 자동 생성 파일: scripts/gen-seed.ts (원본 lib/data/mock/seed.ts). 손으로 고치지 마세요.
-- 모든 표를 비우고 시드(예제 사례 C01·C02·C07, 후속조치, 취업 3건)를 넣는다.
select public.stepup_commit($${tag}$${json}$${tag}$::jsonb);
`;
const out = path.join(process.cwd(), "supabase", "seed.sql");
fs.writeFileSync(out, sql, "utf8");
console.log(`seed.sql 생성: ${out} (${sql.length.toLocaleString()}자)`);
