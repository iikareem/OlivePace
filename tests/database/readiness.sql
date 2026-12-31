-- Read-only catalog audit for the isolated OlivePace project. Returns booleans only.
with expected(relation) as (
  select unnest(array[
    'preferences','devices','sync_operations','tasks','goals','habits','focus_profiles',
    'inbox_items','time_blocks','sessions','milestones','task_goals','task_habits',
    'session_intervals','habit_checkins','habit_sources','reward_events','inventory','garden_state',
    'task_categories','focus_categories','habit_categories','goal_categories'
  ])
), endpoints(signature) as (
  values ('public.olive_read(bigint,uuid,uuid,boolean)'),
         ('public.olive_commit(uuid,bigint,uuid,jsonb,text[])'),
         ('public.olive_read_v2(bigint,uuid,uuid,boolean)'),
         ('public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[])'),
         ('public.olive_read_v3(bigint,uuid,uuid,boolean)'),
         ('public.olive_commit_v3(uuid,bigint,uuid,jsonb,text[])'),
         ('olivepace.read_categories(bigint,uuid,uuid,boolean)'),
         ('olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[])'),
         ('public.olive_read_v4(bigint,uuid,uuid,boolean)'),
         ('public.olive_commit_v4(uuid,bigint,uuid,jsonb,text[])'),
         ('olivepace.read_planning(bigint,uuid,uuid,boolean)'),
         ('olivepace.commit_planning(uuid,bigint,uuid,jsonb,text[])'),
         ('public.olive_delete_account(uuid,text)')
)
select
  not exists (
    select 1 from expected e
    left join pg_catalog.pg_class c on c.oid = to_regclass('olivepace.' || e.relation)
    where c.relkind is distinct from 'r' or c.relrowsecurity is not true
       or has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
       or has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
  ) as private_rls,
  exists (
    select 1 from pg_catalog.pg_class c
    where c.oid = to_regclass('public.profiles') and c.relrowsecurity
      and not has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
      and has_table_privilege('authenticated', c.oid, 'SELECT')
      and not has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE')
      and exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid and p.polname = 'read_own_profile')
  ) as profile_rls,
  exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = to_regclass('auth.users') and tgname = 'olivepace_verified' and tgenabled in ('O', 'A')
  ) as profile_trigger,
  not exists (
    select 1 from endpoints e
    left join pg_catalog.pg_proc p on p.oid = to_regprocedure(e.signature)
    where p.prosecdef is distinct from (e.signature !~ '^public\.olive_(read|commit)_v[34]\(')
       or has_function_privilege('anon', p.oid, 'EXECUTE')
       or not has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ) and not exists (
    select from (values
      ('olivepace.olive_commit(uuid,bigint,uuid,jsonb,text[])'),
      ('olivepace.olive_commit_v2(uuid,bigint,uuid,jsonb,text[])'),
      ('olivepace.commit_category_data(uuid,bigint,uuid,jsonb,text[])'),
      ('olivepace.legacy_planning_patch(uuid,bigint,uuid,jsonb,text[],boolean)')
    ) internal(signature)
    left join pg_catalog.pg_proc p on p.oid=to_regprocedure(internal.signature)
    where p.oid is null or has_function_privilege('anon',p.oid,'EXECUTE')
      or has_function_privilege('authenticated',p.oid,'EXECUTE')
  ) as rpc_grants,
  exists (
    select 1 from pg_catalog.pg_publication_tables t join pg_catalog.pg_publication p using (pubname)
    where t.pubname = 'supabase_realtime' and t.schemaname = 'public'
      and t.tablename = 'profiles' and p.pubupdate
  ) as realtime;
