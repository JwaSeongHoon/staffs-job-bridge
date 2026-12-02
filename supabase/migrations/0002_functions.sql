-- STEP-UP R2: 저장용 Postgres 함수(supabase.rpc). PRD §13.4 "트랜잭션과 이력"
--
-- 업무 규칙은 lib/data/service.ts(TypeScript, 브라우저 R1과 같은 코드)가 서버에서 다시 적용하고,
-- 그 결과(바뀐 행 + 이력)를 stepup_commit 하나로 넘긴다. 함수 한 번 = 트랜잭션 한 번이므로
-- 여러 행 쓰기(분석 병합, IAP 버전+원장+패키지, 취업+7개 회차 등)와 이력 기록이 함께 저장되거나 함께 실패한다.
-- 규칙을 SQL로 다시 쓰지 않는 이유: 같은 규칙을 두 언어로 두면 어긋나기 때문이다.
--
-- 모든 함수는 security invoker이고 anon·authenticated의 실행 권한을 거둔다(서버 전용 키로만 호출).

-- 표 이름 허용 목록
create or replace function public._stepup_check_table(p_table text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if not p_table = any (array[
    'cases', 'case_ledgers', 'inputs', 'analyses', 'checks', 'core_question_answers', 'coach_events', 'iap_versions',
    'postings', 'matches', 'applications', 'case_docs', 'case_questions', 'next_actions',
    'followups', 'employments', 'retention_reviews', 'retention_contacts', 'audit_log'
  ]) then
    raise exception 'stepup: unknown table %', p_table using errcode = '22023';
  end if;
end $$;

-- 행 묶음 upsert. 첫 행의 키에 있는 열만 쓰고 바꾼다(그 밖의 열, 예: analyses.usage·cases.rev는 보존).
create or replace function public._stepup_upsert(p_table text, p_rows jsonb, p_keys text[]) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  cols text[];
  col_list text;
  sets text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return; end if;
  perform public._stepup_check_table(p_table);
  select array_agg(a.attname::text order by a.attnum) into cols
  from pg_catalog.pg_attribute a
  where a.attrelid = format('public.%I', p_table)::regclass
    and a.attnum > 0 and not a.attisdropped
    and a.attname not in ('rev', 'seq')
    and a.attname in (select jsonb_object_keys(p_rows -> 0));
  select string_agg(format('%I', x), ', ') into col_list from unnest(cols) x;
  select string_agg(format('%I = excluded.%I', x, x), ', ') into sets from unnest(cols) x where not x = any (p_keys);
  execute format(
    'insert into public.%I as t (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict (%s) do %s',
    p_table, col_list, col_list, p_table,
    (select string_agg(format('%I', k), ', ') from unnest(p_keys) k),
    case when sets is null then 'nothing' else 'update set ' || sets end
  ) using p_rows;
end $$;

-- 사례 하위 표를 주어진 행 집합과 같게 맞춘다(없는 행 삭제 + upsert)
create or replace function public._stepup_sync(p_table text, p_case text, p_rows jsonb, p_key text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform public._stepup_check_table(p_table);
  execute format(
    'delete from public.%I t where t.case_id = $1 and not exists (select 1 from jsonb_array_elements($2) r where r ->> %L = t.%I)',
    p_table, p_key, p_key
  ) using p_case, coalesce(p_rows, '[]'::jsonb);
  perform public._stepup_upsert(p_table, p_rows, array['case_id', p_key]);
end $$;

-- 쓰기 한 번(= 트랜잭션 한 번)
-- p = {
--   reset?: boolean,                                    -- 전체 초기화 후 시드 적재
--   locks?: [{ case_id, rev }],                         -- 낙관적 잠금: rev가 다르면 40001
--   cases?: [{ case_id, case?: row, ledger?: row, tables?: { inputs: [...], ... } }],
--   upserts?: { followups?: [...], employments?: [...], retention_reviews?: [...], retention_contacts?: [...] },
--   analysis_meta?: [{ case_id, id, model, usage, latency_ms, error_code }],
--   audit?: [...]
-- }
create or replace function public.stepup_commit(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  l jsonb;
  c jsonb;
  m jsonb;
  t text;
  n int;
  case_tables constant text[] := array[
    'inputs', 'analyses', 'checks', 'core_question_answers', 'coach_events', 'iap_versions',
    'postings', 'matches', 'applications', 'case_docs', 'case_questions', 'next_actions'
  ];
begin
  if coalesce((p ->> 'reset')::boolean, false) then
    truncate public.cases, public.case_ledgers, public.inputs, public.analyses, public.checks, public.core_question_answers,
      public.coach_events, public.iap_versions, public.postings, public.matches, public.applications, public.case_docs,
      public.case_questions, public.next_actions, public.followups, public.employments, public.retention_reviews,
      public.retention_contacts, public.audit_log restart identity;
    perform pg_catalog.setval('public.case_n_seq', 1, false);
  end if;

  for l in select * from jsonb_array_elements(coalesce(p -> 'locks', '[]')) loop
    update public.cases set rev = rev + 1 where id = l ->> 'case_id' and rev = (l ->> 'rev')::bigint;
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'stepup_conflict' using errcode = '40001';
    end if;
  end loop;

  for c in select * from jsonb_array_elements(coalesce(p -> 'cases', '[]')) loop
    if c ? 'case' then
      perform public._stepup_upsert('cases', jsonb_build_array(c -> 'case'), array['id']);
    end if;
    if c ? 'ledger' then
      perform public._stepup_upsert('case_ledgers', jsonb_build_array(c -> 'ledger'), array['case_id']);
    end if;
    foreach t in array case_tables loop
      if (c -> 'tables') ? t then
        perform public._stepup_sync(t, c ->> 'case_id', c -> 'tables' -> t, case when t = 'case_docs' then 'key' else 'id' end);
      end if;
    end loop;
  end loop;

  -- 부모 → 자식 순서
  perform public._stepup_upsert('followups', p -> 'upserts' -> 'followups', array['id']);
  perform public._stepup_upsert('employments', p -> 'upserts' -> 'employments', array['id']);
  perform public._stepup_upsert('retention_reviews', p -> 'upserts' -> 'retention_reviews', array['id']);
  perform public._stepup_upsert('retention_contacts', p -> 'upserts' -> 'retention_contacts', array['id']);

  for m in select * from jsonb_array_elements(coalesce(p -> 'analysis_meta', '[]')) loop
    update public.analyses
       set model = m ->> 'model',
           usage = m -> 'usage',
           latency_ms = (m ->> 'latency_ms')::int,
           error_code = m ->> 'error_code'
     where case_id = m ->> 'case_id' and id = m ->> 'id';
  end loop;

  -- 이력은 덧붙이기만 한다
  if jsonb_array_length(coalesce(p -> 'audit', '[]')) > 0 then
    insert into public.audit_log (id, case_id, actor, action, target, before, after, reason, at)
    select id, case_id, actor, action, target, before, after, reason, at
    from jsonb_populate_recordset(null::public.audit_log, p -> 'audit');
  end if;
end $$;

-- 사례 묶음 읽기(사례 하나 또는 전체). 하위 표는 sort 순서로
create or replace function public.stepup_load_cases(p_ids text[] default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'case', to_jsonb(c),
    'ledger', (select to_jsonb(x) from public.case_ledgers x where x.case_id = c.id),
    'inputs', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.inputs x where x.case_id = c.id), '[]'),
    'analyses', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.analyses x where x.case_id = c.id), '[]'),
    'checks', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.checks x where x.case_id = c.id), '[]'),
    'core_question_answers', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.core_question_answers x where x.case_id = c.id), '[]'),
    'coach_events', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.coach_events x where x.case_id = c.id), '[]'),
    'iap_versions', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.iap_versions x where x.case_id = c.id), '[]'),
    'postings', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.postings x where x.case_id = c.id), '[]'),
    'matches', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.matches x where x.case_id = c.id), '[]'),
    'applications', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.applications x where x.case_id = c.id), '[]'),
    'case_docs', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.case_docs x where x.case_id = c.id), '[]'),
    'case_questions', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.case_questions x where x.case_id = c.id), '[]'),
    'next_actions', coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.next_actions x where x.case_id = c.id), '[]')
  ) order by c.seq), '[]'::jsonb)
  from public.cases c
  where p_ids is null or c.id = any (p_ids);
$$;

-- 취업·회차·연락 이력
create or replace function public.stepup_load_employments() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'employments', coalesce((select jsonb_agg(to_jsonb(x) order by x.seq) from public.employments x), '[]'),
    'reviews', coalesce((select jsonb_agg(to_jsonb(x) order by x.seq) from public.retention_reviews x), '[]'),
    'contacts', coalesce((select jsonb_agg(to_jsonb(x) order by x.seq) from public.retention_contacts x), '[]')
  );
$$;

-- 가명 ID: N + 두 자리 이상 숫자(N01, N99, N100)
create or replace function public.stepup_next_case_id() returns text
language sql volatile security invoker set search_path = '' as $$
  select 'N' || case when v < 10 then '0' || v::text else v::text end
  from (select pg_catalog.nextval('public.case_n_seq') as v) s;
$$;

-- 서버 전용 키로만 호출
revoke all on function public._stepup_check_table(text) from public, anon, authenticated;
revoke all on function public._stepup_upsert(text, jsonb, text[]) from public, anon, authenticated;
revoke all on function public._stepup_sync(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.stepup_commit(jsonb) from public, anon, authenticated;
revoke all on function public.stepup_load_cases(text[]) from public, anon, authenticated;
revoke all on function public.stepup_load_employments() from public, anon, authenticated;
revoke all on function public.stepup_next_case_id() from public, anon, authenticated;
grant execute on function public._stepup_check_table(text) to service_role;
grant execute on function public._stepup_upsert(text, jsonb, text[]) to service_role;
grant execute on function public._stepup_sync(text, text, jsonb, text) to service_role;
grant execute on function public.stepup_commit(jsonb) to service_role;
grant execute on function public.stepup_load_cases(text[]) to service_role;
grant execute on function public.stepup_load_employments() to service_role;
grant execute on function public.stepup_next_case_id() to service_role;
