-- STEP-UP 상담 실무 지원 앱 R2: 테이블·제약·인덱스·RLS (PRD §13.5)
-- 정본은 lib/domain/schemas.ts(Zod)다. 필드 이름은 기획서 8.2 테이블과 같다.
-- 공통 규칙
--   · ID는 text(crypto.randomUUID 값, 가명 C01·N01, 공고 J01A를 그대로 넣는다)
--   · 날짜 date, 시각 timestamptz, 목록 text[], 구조체 jsonb
--   · 상태·선택지는 enum 대신 text + check(기업 확정본이 오면 제약만 바꾼다)
--   · case_id → cases.id on delete cascade
--   · sort: 화면에 보이는 배열 순서. seq: 입력 순서(목록 정렬용)
--   · 경과기간·관리 구간·6개월 도래일·기한 초과는 저장하지 않는다(FR-12, lib/domain/retention.ts로 계산)

create sequence if not exists public.case_n_seq start 1;

-- ---------- 사례 ----------
create table public.cases (
  id text primary key,
  current_step text not null check (current_step in ('w1', 'w2', 'w3')),
  summary text not null default '',
  created_by text not null check (created_by in ('상담사A', '상담사B', '팀장')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  is_example boolean not null default false,
  drafts jsonb not null default '{"w1": "", "w2": "", "w3": ""}',
  iap_work jsonb,
  pending_goal_change text,
  closed_coach text[] not null default '{}',
  rev bigint not null default 0,               -- 낙관적 잠금(동시 저장 감지)
  seq bigint generated always as identity
);

create table public.case_ledgers (
  case_id text primary key references public.cases (id) on delete cascade,
  goal text not null default '',
  scope text not null default '',
  conds jsonb not null default '[]',           -- [항목, 값, 확실성][]
  driving text not null default '',
  consent text not null default '',
  pending text not null default '',
  excluded text[] not null default '{}',
  confirmed jsonb not null default '[]',       -- [제목, 확인 결과][]
  updated_at timestamptz not null
);

create table public.inputs (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  step text not null check (step in ('w1', 'w2', 'w3')),
  body text not null,
  kinds text[] not null default '{}',
  created_by text not null check (created_by in ('상담사A', '상담사B', '팀장')),
  created_at timestamptz not null,
  primary key (case_id, id)
);

create table public.analyses (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  step text not null check (step in ('w1', 'w2', 'w3')),
  input_id text not null,
  ai_status text not null check (ai_status in ('pending', 'done', 'failed')),
  result_json jsonb,
  created_at timestamptz not null,
  -- R3: 비용·속도 추적(원문·응답 본문은 남기지 않는다)
  model text,
  usage jsonb,                                 -- 입력·출력·캐시 토큰
  latency_ms int,
  error_code text,
  primary key (case_id, id)
);

create table public.checks (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  analysis_id text,                            -- 규칙 확인 필요는 null
  step text not null check (step in ('w1', 'w2', 'w3')),
  source text not null check (source in ('ai', 'rule')),
  rule_key text,
  posting_id text,
  priority text not null check (priority in ('P0', 'P1')),
  title text not null,
  why text not null,
  status text not null check (status in ('open', 'ok', 'hold')),
  note text not null default '',
  updated_by text check (updated_by in ('상담사A', '상담사B', '팀장')),
  updated_at timestamptz not null,
  primary key (case_id, id)
);

create table public.core_question_answers (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  question_id text not null,
  options text[] not null default '{}',
  status text not null check (status in ('unanswered', 'suggested', 'confirmed')),
  source_quote text,
  other_note text,
  confirmed_by text check (confirmed_by in ('상담사A', '상담사B', '팀장')),
  confirmed_at timestamptz,
  updated_at timestamptz not null,
  primary key (case_id, id),
  unique (case_id, question_id)
);

create table public.coach_events (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  analysis_id text not null,
  card text not null,
  text text not null,
  why text not null,
  question text not null,
  action text not null check (action in ('shown', 'adopted', 'closed', 'why')),
  actor text not null check (actor in ('상담사A', '상담사B', '팀장')),
  at timestamptz not null,
  primary key (case_id, id)
);

create table public.iap_versions (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  version int not null check (version > 0),
  goal text not null default '',
  scope text not null default '',
  career text not null default '',
  region text not null default '',
  wage text not null default '',
  hours text not null default '',
  employment_type text not null default '',
  cond_flags jsonb not null,
  support_needs text[] not null default '{}',
  support_note text not null default '',
  plan text not null default '',
  intensive_period jsonb not null,
  change_reason text not null default '',
  core_answers_snapshot jsonb not null default '[]',
  package jsonb not null,
  created_by text not null check (created_by in ('상담사A', '상담사B', '팀장')),
  created_at timestamptz not null,
  primary key (case_id, id),
  unique (case_id, version)
);

-- 사례별로 가져온 공고 [PRD 결정]
create table public.postings (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  source text not null check (source in ('jobkorea', 'paste', 'mock')),
  external_id text not null default '',
  title text not null default '',
  company text not null default '',
  body text not null default '',
  region_title text not null default '',
  region_actual text not null default '',
  wage text not null default '',
  hours text not null default '',
  employment_type text not null default '',
  required text[] not null default '{}',
  preferred text[] not null default '{}',
  deadline text not null default '',           -- 원문 그대로('상시' 등)
  fetched_at timestamptz not null,
  primary key (case_id, id)
);

create table public.matches (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  posting_id text not null,
  iap_relation text not null check (iap_relation in ('일치', '다름', '판단 필요')),
  state text not null check (state in ('추천 후보', '조건부', '보류')),
  basis text not null default '',
  reason text not null default '',
  selected boolean not null default false,
  decided_by text check (decided_by in ('상담사A', '상담사B', '팀장')),
  primary key (case_id, id)
);

create table public.applications (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  posting_id text,
  job text not null,
  result text not null check (result in ('지원함', '서류탈락', '면접탈락', '채용예정', '입사', '지원 철회')),
  reason text not null default '',
  at date not null,
  primary key (case_id, id)
);

create table public.case_docs (
  case_id text not null references public.cases (id) on delete cascade,
  key text not null,                           -- {posting_id}:{kind}
  sort int not null,
  title text not null,
  body text not null,
  updated_at timestamptz not null,
  primary key (case_id, key)
);

create table public.case_questions (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  text text not null,
  source text not null check (source in ('ai', 'coach', 'hold', 'manual')),
  primary key (case_id, id)
);

create table public.next_actions (
  case_id text not null references public.cases (id) on delete cascade,
  id text not null,
  sort int not null,
  text text not null,
  due text not null default '',
  created_at timestamptz not null default now(),
  primary key (case_id, id)
);

-- ---------- 후속조치 ----------
create table public.followups (
  id text primary key,
  case_id text not null references public.cases (id) on delete cascade,
  ref_type text not null check (ref_type in ('case', 'posting', 'retention')),
  ref_id text,
  action text not null check (action <> ''),
  owner text not null check (owner in ('상담사A', '상담사B', '팀장')),   -- 담당자 필수(불변 규칙 5)
  due_date date not null,                                                -- 기한 필수(불변 규칙 5)
  status text not null check (status in ('open', 'done')),
  result text not null default '',
  done_at timestamptz,
  created_at timestamptz not null,
  seq bigint generated always as identity
);

-- ---------- 취업·사후관리 ----------
create table public.employments (
  id text primary key,
  case_id text not null references public.cases (id) on delete cascade,
  application_id text,
  start_date date not null,
  company_alias text not null check (company_alias <> ''),
  job text not null default '',
  route text not null check (route in ('알선', '본인취업', '기타')),
  conditions text not null default '',
  note text not null default '',
  owner text not null check (owner in ('상담사A', '상담사B', '팀장')),
  status text not null check (status in ('active', 'ended', 'closed')),
  end_date date,
  end_reason text not null default '',
  latest_verified_at date,
  closed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  seq bigint generated always as identity
);

create table public.retention_reviews (
  id text primary key,
  employment_id text not null references public.employments (id) on delete cascade,
  milestone text not null check (milestone in ('week1', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6')),
  due_date date not null,
  status text not null check (status in ('scheduled', 'in_progress', 'unreachable', 'completed', 'cancelled')),
  confirmed_at date,
  contact_method text check (contact_method in ('전화', '문자', '대면', '기타')),
  employment_result text check (employment_result in ('재직 확인', '확인 불가', '퇴사 확인')),
  checklist_json jsonb not null default '{}',
  support_needed boolean not null default false,
  note text not null default '',
  completed_at timestamptz,
  updated_by text check (updated_by in ('상담사A', '상담사B', '팀장')),
  updated_at timestamptz not null,
  seq bigint generated always as identity,
  unique (employment_id, milestone)
);

create table public.retention_contacts (
  id text primary key,
  review_id text not null references public.retention_reviews (id) on delete cascade,
  contacted_at date not null,
  method text not null check (method in ('전화', '문자', '대면', '기타')),
  result text not null default '',
  note text not null default '',
  actor text not null check (actor in ('상담사A', '상담사B', '팀장')),
  created_at timestamptz not null,
  seq bigint generated always as identity
);

-- ---------- 이력(불변 규칙 6) ----------
create table public.audit_log (
  id text primary key,
  case_id text references public.cases (id) on delete cascade,
  actor text not null check (actor in ('상담사A', '상담사B', '팀장')),
  action text not null,
  target text not null default '',
  before jsonb,
  after jsonb,
  reason text not null default '',
  at timestamptz not null,
  seq bigint generated always as identity
);

-- ---------- 인덱스 ----------
-- 사례 하위 테이블은 기본 키가 (case_id, …)로 시작하므로 case_id 인덱스를 겸한다.
create index followups_case_id_idx on public.followups (case_id);
create index followups_status_due_idx on public.followups (status, due_date);
create index employments_case_id_idx on public.employments (case_id);
create index retention_reviews_status_due_idx on public.retention_reviews (status, due_date);
create index retention_contacts_review_id_idx on public.retention_contacts (review_id);
create index audit_log_case_id_idx on public.audit_log (case_id, seq);

-- ---------- RLS ----------
-- 모든 테이블에서 RLS를 켜고 정책을 하나도 만들지 않는다.
-- 공개 키(anon·authenticated)로는 아무것도 읽거나 쓸 수 없고, 서버 전용 키로만 접근한다(기획서 8.2).
do $$
declare t text;
begin
  foreach t in array array[
    'cases', 'case_ledgers', 'inputs', 'analyses', 'checks', 'core_question_answers', 'coach_events', 'iap_versions',
    'postings', 'matches', 'applications', 'case_docs', 'case_questions', 'next_actions',
    'followups', 'employments', 'retention_reviews', 'retention_contacts', 'audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.case_n_seq from anon, authenticated;
