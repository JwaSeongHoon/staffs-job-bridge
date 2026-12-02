import "server-only";
import fs from "node:fs";
import path from "node:path";
import { parseCoachCards, parseCompetencies, type AppConfig } from "./index";

/** data/*.csv를 서버에서 읽는다. 기업 확정본이 오면 파일만 교체한다. */
export function loadConfig(): AppConfig {
  const dir = path.join(process.cwd(), "data");
  return {
    competencies: parseCompetencies(fs.readFileSync(path.join(dir, "competencies.csv"), "utf8")),
    coachCards: parseCoachCards(fs.readFileSync(path.join(dir, "coach-cards.csv"), "utf8")),
  };
}
