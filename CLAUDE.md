# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## 프로젝트 개요

STEP-UP 상담 실무 지원 앱(스탭스(주) 국민취업지원제도용 MVP). 상담사가 상담 메모를 붙여넣으면 ① 초기상담(구직역량·6대 핵심 질문·확인 필요) → ② IAP 수립(구조화 입력·숙련자 코칭) → ③ 알선·후속(공고 후보·안내문·후속조치) → 취업 후 6개월 사후관리까지 이어진다.

- 요구사항의 정본: `docs/PLAN_v1.4.md`(기획서, "무엇을·왜") → `docs/PRD_v1.4.md`(구현 명세, "어떻게"). 둘이 어긋나면 기획서가 우선. 기능 번호(F*, FR-*), 시험 번호(T1~T20), 불변 규칙 번호는 이 문서들을 가리킨다.
- `docs/index.html`은 기업 측 시안(예제 사례·공고·노하우 카드의 출처).
- UI 문구·주석·도메인 용어는 모두 한국어다. 기존 용어(확인 필요, 원장, 회차 등)를 그대로 쓸 것.

## 명령

```bash
npm run dev         # next dev
npm run build       # next build
npm test            # vitest run (tests/**/*.test.ts, node 환경)
npm run typecheck   # tsc --noEmit
npx vitest run tests/retention.test.ts        # 파일 하나
npx vitest run -t "시험 이름 일부"              # 이름으로 하나
npm run db:seed:gen  # 시드 → supabase/seed.sql 재생성
```

`npm run build` 전에 `scripts/check-env.mjs`(prebuild)가 `.env*`에서 `NEXT_PUBLIC_*KEY|SECRET|CODE|TOKEN*` 변수를 찾으면 빌드를 멈춘다. 환경변수 목록은 `.env.example`.

완료 조건: `npm run build`·`npm test`·`npm run typecheck` 통과, 새로고침 후 상태 유지.

`api` 모드 로컬 실행은 `.env.local`에 `NEXT_PUBLIC_DATA_MODE=api`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY`가 있어야 한다. API를 curl로 부를 때 `x-stepup-actor`는 `상담사A|상담사B|팀장` 중 하나를 URI 인코딩해서 보낸다. 서버 상태는 `GET /api/health`(`{db, ai, jobs}`).

개발자 URL 스위치: `?fail=1`(AI 분석 실패 시뮬레이션, T8), `?today=YYYY-MM-DD`(기준일 고정, sessionStorage에 유지; `?today=`로 해제).

## 아키텍처

**프론트엔드 퍼스트**: 서버가 필요한 세 가지(저장·AI 분석·공고 검색)는 인터페이스 뒤에 숨겨 두고, 릴리스마다 **인터페이스를 바꾸지 않고 구현체만 추가**한다. 화면 코드는 구현체를 몰라야 한다. R1(목 + `localStorage`)·R2(Supabase)·R3(Claude)은 구현 완료, R4(잡코리아)는 API 규격 확정 전이라 뼈대만 있다.

| 교체 지점 | 정의 | mock 모드 | api 모드 |
|---|---|---|---|
| `DataSource` | `lib/data/DataSource.ts` | `lib/data/mock-source.ts` (시드 + `localStorage`, 키 접두어 `stepup:v1:`) | `lib/data/api-source.ts` → `/api/*` → Supabase |
| `AnalysisSource` | `lib/ai/AnalysisSource.ts` | `lib/ai/mock-analyzer.ts` | `lib/ai/api-analyzer.ts` → `/api/analyze` → `claude-analyzer` |
| `JobSource` | `lib/jobs/JobSource.ts` | `mock.ts`, `paste.ts` | `jobkorea.ts` → `/api/jobs/search` (현재 503) |

- 구현체 선택은 `lib/data/index.ts`의 `getDataSource()`/`getAnalysisSource()`에서 `NEXT_PUBLIC_DATA_MODE=mock|api`로 한다. `api` 모드는 `ApiSource`(`lib/data/api-source.ts`, fetch `/api/*`)와 `api-analyzer`(POST `/api/analyze`)를 쓴다.
- **업무 규칙은 `lib/data/service.ts`의 `CaseService` 한 곳**에 있다. 브라우저(mock: `LocalStore`)와 서버(api: `SupabaseStore`, `lib/server/db.ts`)가 같은 서비스를 저장소만 바꿔 쓴다. 쓰기는 `Store.commit(Commit)` 한 번 = 한 트랜잭션(이력 포함). 시험은 `tests/helpers/memory-store.ts`.
- 서버(`lib/server/`): `router.ts`(경로 표 + `.strict()` 본문 검사, `app/api/[...path]/route.ts`가 호출), `http.ts`(오류 → 상태 코드), `env.ts`(서버 환경변수), `access.ts` + `proxy.ts`(접근 코드 쿠키). `x-stepup-actor`(URI 인코딩)·`x-stepup-today`·`x-stepup-fail`은 운영에서 기준일·실패 스위치를 무시한다.
- `proxy.ts`의 matcher는 `_next/` 전체를 제외해야 한다. `_next/webpack-hmr`가 proxy를 거치면 개발 서버에서 페이지가 무한 새로고침된다.
- `claude-analyzer.ts`·`db.ts`는 `import "server-only"`라 tsx·vitest로 직접 실행할 수 없다. 시험할 로직은 순수 모듈(`analyze-core.ts`, `rows.ts`, `service.ts`)에 둔다.
- DB(Supabase): `supabase/migrations/0001_init.sql`(표), `0002_functions.sql`(`stepup_commit` 범용 트랜잭션: `cases.rev` 낙관적 잠금 → 40001 = ConflictError, 하위 표 동기화, 이력). RLS 켜고 정책 없음, anon/authenticated 권한 회수 — 서버 secret 키로만 접근. 행 변환은 `lib/data/rows.ts`.
- AI(R3): `lib/ai/analyze-core.ts`(요청 검사·프롬프트 조립·후처리, 순수), `claude-analyzer.ts`(server-only, 스트리밍 + `fallbacks: "default"` + JSON 추출·Zod 검사, 불일치 시 1회 재요청. 구조화 출력 `output_config.format`은 이 스키마에서 "grammar too large" 400이라 쓰지 않고 JSON Schema를 system에 넣는다), `output-schema.ts`(튜플 필드를 객체로 바꾼 모델용 스키마), 프롬프트는 `lib/ai/prompts/*.md`. `AI_PROVIDER=mock`이면 서버에서도 목 분석기(예제 외 입력은 422 `not_example`).
- 공고 검색(R4): `lib/jobs/server/jobkorea.ts`의 `ADAPTER_READY`가 false인 동안 `/api/jobs/search`는 503, `/api/health`의 `jobs=false`로 화면 버튼이 비활성.
- 클라이언트 진입: `app/layout.tsx`(서버)가 `lib/config/server.ts`로 `data/*.csv`를 읽어 `components/AppProvider.tsx`에 넘긴다. 컴포넌트는 `useApp()`으로 `ds`, `config`, `today`, `run()`(오류·알림 처리 래퍼)을 얻는다. 전역 상태 라이브러리는 쓰지 않는다.
- 화면: `/` = S1 상담 작업대(`components/workbench/`), `/cases` = 사례 목록, `/followups` = 후속조치/사후관리 탭.
- `lib/domain/`: React·브라우저 API에 의존하지 않는 순수 함수만 둔다(`rules.ts` 업무 규칙, `retention.ts` 사후관리 날짜 계산, `apply.ts` 분석 결과 병합, `request.ts` 분석 요청 생성, `core-questions.ts`). "오늘"은 반드시 인자로 받는다(시험에서 기준일 고정). 단위 시험은 이 계층을 대상으로 한다.
- `lib/domain/schemas.ts`(Zod)가 목 응답·폼 입력·저장 데이터 복원을 모두 검사한다. 타입은 `types.ts`. 필드 이름은 기획서 8.2 테이블 이름/필드와 같게 유지(나중에 Supabase로 옮길 때 화면을 고치지 않기 위해).
- `data/`의 설정 파일(competencies.csv, coach-cards.csv, core-questions.json, retention-checklist.json)은 기업 확정본이 오면 파일만 교체하는 구조다. `core-questions.json`의 질문·선택지 문구는 현업 제공 원문이므로 고치지 않는다.

### 목 분석기 동작

예제 사례(C01·C02·C07)의 예제 자료가 원문 그대로 들어 있을 때만 `lib/data/mock/examples.ts`의 검증된 출력을 반환하고, 그 외 입력에는 `NotExampleError`를 던진다. 임의 입력에 그럴듯한 가짜 결과를 만들어 내지 않는다(불변 규칙 1). 분석 결과가 없어도 수동 기능은 모두 쓸 수 있어야 한다.

## 배포·DB 운영

- Vercel에 GitHub `main`이 연동되어 api 모드로 운영 배포된다. 환경변수는 Vercel 대시보드에서 관리하며, 바꾼 뒤에는 **재배포해야 반영**된다(`NEXT_PUBLIC_DATA_MODE`는 빌드 때 번들에 박힌다).
- api 모드 + 운영에서 `APP_ACCESS_CODE`가 비어 있으면 `instrumentation.ts`가 서버 시작을 막는다(모든 요청 500). Preview 배포도 이 변수가 필요하다.
- Supabase 프로젝트 ID `ycdhptaiaqtnssctepfi`. 마이그레이션은 Supabase MCP(`apply_migration`)로 적용했다(로컬 Supabase CLI 미사용). 스키마를 바꿀 때는 `supabase/migrations/`에 새 번호 파일을 추가해 적용하고, `rows.ts`·`schemas.ts`를 함께 맞춘 뒤 `npm run db:seed:gen`으로 시드를 다시 만든다.
- 서버 데이터 초기화(`POST /api/admin/reset`)는 `ALLOW_RESET=1`일 때만 된다. 운영에는 두지 않는다.

## 불변 규칙 (PRD §7.2)

1. 원문에 없는 값을 만들지 않는다 — 근거 문장은 `verifyQuote`로 원문 대조.
2. 확인 필요를 `확인됨`으로 바꾸는 것은 상담사(UI 이벤트)뿐. 분석 결과 병합 시 기존 `ok`/`hold` 상태와 확인된 6대 질문 응답을 보존한다(`apply.ts`).
3. 필수요건 불충족·미확인 공고는 추천 후보로 확정하지 않는다.
4. 민감 정보(6대 질문 Q05 민감 선택지·기타 메모 등)는 매칭·코칭 근거로 쓰지 않는다 — `buildAnalyzeRequest`에서 제외.
5. 후속조치는 담당자·기한 필수.
6. DataSource의 모든 쓰기 함수는 이력을 함께 남긴다(`CaseService`가 `Commit.audit`에 넣어 같은 트랜잭션으로 저장).
7. 입사·근속·퇴사·사후관리 완료는 상담사 확인으로만. 날짜 경과로 상태를 자동으로 바꾸는 코드를 두지 않는다.

또한 주민등록번호·전화번호·이메일 형식이 있으면 분석·저장하지 않는다(`lib/guard.ts`, `service.ts`의 `guardPii`, `/api/analyze`의 `checkAnalyzeRequest`). API 키는 클라이언트 코드에 넣지 않으며, R3 이후에도 `NEXT_PUBLIC_` 접두어 없이 `.env.local`에만 둔다.
