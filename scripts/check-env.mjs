// 빌드 전 검사: 비밀 값이 NEXT_PUBLIC_ 접두어로 브라우저 번들에 들어가지 않게 막는다(CLAUDE.md, PRD §13.1).
import fs from "node:fs";

const BAD = /^\s*(NEXT_PUBLIC_[A-Z0-9_]*(KEY|SECRET|CODE|TOKEN|PASSWORD)[A-Z0-9_]*)\s*=/;
const files = fs.readdirSync(".").filter((f) => f === ".env" || f.startsWith(".env."));
const found = [];
for (const f of files) {
  fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
    const m = BAD.exec(line);
    if (m) found.push(`${f}:${i + 1} ${m[1]}`);
  });
}
for (const [k] of Object.entries(process.env)) {
  if (BAD.test(`${k}=`)) found.push(`환경변수 ${k}`);
}
if (found.length) {
  console.error("비밀 값으로 보이는 NEXT_PUBLIC_ 변수가 있습니다. 접두어를 빼고 서버 전용으로 두세요:\n  " + found.join("\n  "));
  process.exit(1);
}
