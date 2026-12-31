-- Keep v1-v3 record payloads readable. Planning data uses the same owner and revision lock.
begin;

alter table olivepace.tasks add column pinned_on date
  check (pinned_on between date '1900-01-01' and date '9998-12-31');
alter table olivepace.habits add column schedule jsonb;

create table olivepace.habit_categories (
  user_id uuid, habit_id uuid, category_id uuid, position integer not null,
  primary key (user_id,habit_id,category_id),
  foreign key (user_id,habit_id) references olivepace.habits on delete cascade,
  foreign key (user_id,category_id) references olivepace.task_categories deferrable initially deferred
);
create table olivepace.goal_categories (
  user_id uuid, goal_id uuid, category_id uuid, position integer not null,
  primary key (user_id,goal_id,category_id),
  foreign key (user_id,goal_id) references olivepace.goals on delete cascade,
  foreign key (user_id,category_id) references olivepace.task_categories deferrable initially deferred
);
create index habit_categories_owner_category on olivepace.habit_categories(user_id,category_id);
create index goal_categories_owner_category on olivepace.goal_categories(user_id,category_id);
alter table olivepace.habit_categories enable row level security;
alter table olivepace.goal_categories enable row level security;
revoke all on olivepace.habit_categories,olivepace.goal_categories from public,anon,authenticated;

-- Full weeks plus at most six extra weekdays, even for long custom periods.
create function olivepace.day_slots(days jsonb,weekday integer,span integer)
returns integer language sql immutable strict set search_path='' as $$
  select (span/7)*jsonb_array_length(days) +
    count(*) filter (where (value::int+7-weekday)%7 < span%7)::int
  from jsonb_array_elements_text(days);
$$;

create function olivepace.check_schedule(h jsonb) returns void
language plpgsql set search_path='' as $$
declare
  rule jsonb;
  boundary date := (h->>'since')::date;
  span integer;
  maximum integer;
begin
  if boundary is null or jsonb_typeof(coalesce(h->'previous','[]')) <> 'array'
     or jsonb_typeof(coalesce(h->'categoryIds','[]')) <> 'array' then
    raise exception 'Invalid habit schedule';
  end if;
  for rule in
    select value from jsonb_array_elements(coalesce(h->'previous','[]') || jsonb_build_array(h))
  loop
    if rule <> h then
      if rule-array['days','target','period','every','until'] <> '{}' or
        (rule->>'until' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') is not true or
        (rule->>'until')::date <= boundary or (rule->>'until')::date > date '9998-12-31' then
        raise exception 'Invalid habit schedule history';
      end if;
      boundary := (rule->>'until')::date;
    end if;
    if jsonb_typeof(rule->'days') is distinct from 'array'
      or jsonb_array_length(rule->'days') not between 1 and 7
      or (select count(distinct value) from jsonb_array_elements(rule->'days')
          where value::text ~ '^[0-6]$') <> jsonb_array_length(rule->'days')
      or jsonb_typeof(rule->'target') is distinct from 'number'
      or (rule ? 'period' and coalesce(rule->>'period','') not in ('week','month','custom'))
      or (rule ? 'every') <> (coalesce(rule->>'period','week')='custom')
      or (rule ? 'every' and (jsonb_typeof(rule->'every') <> 'number' or (rule->>'every')::int not between 1 and 3650))
    then raise exception 'Invalid habit schedule'; end if;
    span := case rule->>'period' when 'month' then 31 when 'custom' then (rule->>'every')::int else 7 end;
    select max(olivepace.day_slots(rule->'days',d,span)) into maximum from generate_series(0,6) as d;
    if (rule->>'target')::int not between 1 and maximum then raise exception 'Invalid habit target'; end if;
  end loop;
end;
$$;

-- A schedule change starts a new period on that day. Don't lower the threshold
-- in the previous period when editing the schedule. Only natural short periods cap it.
create function olivepace.habit_period(h jsonb,day_key date,saturday boolean)
returns table(first_day date,target integer) language plpgsql stable set search_path='' as $$
declare
  rule jsonb := h;
  earlier jsonb;
  anchor date := (h->>'since')::date;
  span integer;
begin
  for earlier in select value from jsonb_array_elements(h->'previous') loop
    if day_key < (earlier->>'until')::date then
      rule := earlier;
      exit;
    end if;
    anchor := (earlier->>'until')::date;
  end loop;
  case rule->>'period'
    when 'month' then
      first_day := day_key - (extract(day from day_key)::int-1);
      span := (first_day + interval '1 month')::date - first_day;
    when 'custom' then
      span := (rule->>'every')::int;
      first_day := day_key - (((day_key-anchor)%span+span)%span);
    else
      span := 7;
      first_day := day_key - (extract(dow from day_key)::int + case when saturday then 1 else 0 end)%7;
  end case;
  target := least((rule->>'target')::int,olivepace.day_slots(rule->'days',extract(dow from first_day)::int,span));
  -- The first calendar week keeps the original reward key, even for a
  -- midweek start. Only a later schedule change splits a calendar bucket.
  if anchor > (h->>'since')::date and anchor > first_day then first_day := anchor; end if;
  return next;
end;
$$;

create or replace function olivepace.credits(actor uuid,settings jsonb)
returns table(rule_key text,source_key text,xp bigint)
language sql stable set search_path='' as $$
  with focus as (
    select s.id, min(i.started_ms) as started, sum(i.ended_ms-i.started_ms)::bigint as duration
    from olivepace.sessions s join olivepace.session_intervals i on s.user_id=i.user_id and s.id=i.session_id
    where s.user_id=actor and not s.live and i.kind='focus' group by s.id
  ), timed as (
    select *,sum(duration) over(order by started,id)::bigint as elapsed from focus
  ), periods as (
    select c.habit_id,p.first_day,p.target
    from olivepace.habit_checkins c
    join olivepace.habits h on h.user_id=c.user_id and h.id=c.habit_id
    cross join lateral olivepace.habit_period(h.payload || coalesce(h.schedule,'{}'),c.local_date,
      settings->>'weekLocale'='ar-EG') p
    where c.user_id=actor
  ), matched_tasks as (
    select goal_id,task_id from olivepace.task_goals where user_id=actor
    union
    select l.goal_id,t.id from olivepace.goal_categories l
      join olivepace.tasks t on t.user_id=l.user_id and l.category_id=
        case when t.payload->>'done'='true' and t.category_completion_day=t.payload->>'completed'
          then t.completed_category_id else t.category_id end
      where l.user_id=actor
  ), linked_tasks as (
    select l.goal_id,bool_and((t.payload->>'done')::boolean) complete
    from matched_tasks l join olivepace.tasks t on t.user_id=actor and l.task_id=t.id
    where not coalesce((t.payload->>'archived')::boolean,false) or (t.payload->>'done')::boolean
    group by l.goal_id
  ), stages as (
    select goal_id,bool_and((payload->>'done')::boolean) complete
    from olivepace.milestones where user_id=actor group by goal_id
  )
  -- Whole minutes are floored once across the full history, preserving split seconds.
  select 'minute',id::text,elapsed/60000-(elapsed-duration)/60000 from timed
  union all select 'task',id::text,10 from olivepace.tasks where user_id=actor and (payload->>'done')::boolean
  union all select 'habit',habit_id::text||'/'||local_date::text,10 from olivepace.habit_checkins where user_id=actor
  union all select 'weeklyHabit',w.habit_id::text||'/'||w.first_day::text,30
    from periods w where w.target > 0
    group by w.habit_id,w.first_day,w.target having count(*) >= w.target
  union all select 'milestone',id::text,50 from olivepace.milestones where user_id=actor and (payload->>'done')::boolean
  union all select 'goal',g.id::text,100 from olivepace.goals g
    left join stages s on s.goal_id=g.id left join linked_tasks t on t.goal_id=g.id
    where g.user_id=actor and coalesce(s.complete,t.complete,(g.payload->>'done')::boolean)
  union all select 'review',r.key,20 from jsonb_each_text(settings->'reviews') r
    where r.key ~ '^week-[0-9]{4}-[0-9]{2}-[0-9]{2}$' and btrim(r.value)<>'';
$$;

-- The nested commits update the revision before the outer RPC writes category
-- snapshots and schedules. Reconcile once, after all layers, even on a v3 write.
drop trigger reconcile_rewards on public.profiles;
create constraint trigger reconcile_rewards after update on public.profiles
  deferrable initially deferred for each row when (old.revision is distinct from new.revision)
  execute function olivepace.reconcile_rewards();

-- Use the same distinct assignment pairs as the app. Splits, notes and
-- time corrections alone must not change an earned habit check-in.
create function olivepace.focus_assignments(doc jsonb,has_ids boolean)
returns jsonb language sql immutable strict set search_path='' as $$
  select jsonb_agg(pair order by pair) from (
    select distinct jsonb_build_array(value->'taskId',
      value->(case when has_ids then 'categoryId' else 'category' end)) as pair
    from jsonb_array_elements(doc->'intervals')
  ) assignments;
$$;

-- Legacy clients never see live category links. Enrich new finishes and
-- explicit reassignments. Full restores preserve their own snapshots.
create function olivepace.legacy_planning_patch(
  actor uuid,expected bigint,operation uuid,doc jsonb,fields text[],has_ids boolean
) returns jsonb language plpgsql set search_path='' as $$
declare revision_now bigint;
begin
  if actor is null or actor is distinct from auth.uid() then raise exception 'Account mismatch'; end if;
  if not (doc ?| array['habits','history']) then return doc; end if;
  select revision into strict revision_now from public.profiles where user_id=actor for update;
  -- The original commit returns the established conflict or replay receipt.
  if expected is distinct from revision_now or exists(
    select from olivepace.sync_operations where user_id=actor and operation_id=operation
  ) then return doc; end if;

  if doc ? 'habits' and exists(
    select from jsonb_array_elements(doc->'habits') i
    join olivepace.habits h on h.user_id=actor and h.id=(i.value->>'id')::uuid
    where h.schedule is not null and
      (i.value->'days',i.value->'target',i.value->'since') is distinct from
      (h.payload->'days',h.payload->'target',h.payload->'since')
  ) then raise exception 'Update OlivePace before changing this habit schedule'; end if;

  if fields is null or not (doc ? 'history') then return doc; end if;
  return jsonb_set(doc,'{history}',coalesce((
    select jsonb_agg(
      case when old.id is not null then
        case when old.payload ? 'habitIds' then jsonb_set(i.value,'{habitIds}',old.payload->'habitIds')
          else i.value-'habitIds' end
      when extra.ids is null then i.value
      else jsonb_set(i.value,'{habitIds}',coalesce(i.value->'habitIds','[]') || extra.ids) end
      order by i.ordinality)
    from jsonb_array_elements(doc->'history') with ordinality i
    left join olivepace.sessions old on old.user_id=actor and old.id=(i.value->>'id')::uuid and not old.live
      and olivepace.focus_assignments(i.value,has_ids)=olivepace.focus_assignments(
        case when has_ids then olivepace.focus_with_categories(actor,old.payload) else old.payload end,has_ids)
    left join lateral (
      select jsonb_agg(distinct h.id) ids
      from jsonb_array_elements(i.value->'intervals') span
      join olivepace.task_categories c on c.user_id=actor and
        case when has_ids then c.id=(span.value->>'categoryId')::uuid
          else c.name_key=olivepace.category_key(span.value->>'category') end
      join olivepace.habit_categories link on link.user_id=actor and link.category_id=c.id
      join olivepace.habits h on h.user_id=actor and h.id=link.habit_id
      where old.id is null and h.payload->>'archived' is distinct from 'true'
        and not coalesce(i.value->'habitIds' ? h.id::text,false)
    ) extra on true
  ),'[]'));
end;
$$;

-- Each version projects the record once at its own entry point. Keep the
-- original v3 -> v2 -> v1 chain private so it never re-enters a legacy
-- adapter, even when several versions share a connection or transaction.
alter function olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[]) rename to commit_category_data;
alter function public.olive_commit(uuid,bigint,uuid,jsonb,text[]) set schema olivepace;
alter function public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[]) set schema olivepace;

-- The existing PL/pgSQL bodies qualify their callees by schema. Rebind
-- just those two calls, retaining the reviewed validation and sync logic.
-- Abort rather than installing an incomplete chain on a different baseline.
do $bind$
declare
  display_fn text := pg_catalog.pg_get_functiondef(
    'olivepace.olive_commit_v2(uuid,bigint,uuid,jsonb,text[])'::regprocedure);
  category_fn text := pg_catalog.pg_get_functiondef(
    'olivepace.commit_category_data(uuid,bigint,uuid,jsonb,text[])'::regprocedure);
begin
  if strpos(display_fn,'public.olive_commit(')=0 or strpos(category_fn,'public.olive_commit_v2(')=0 then
    raise exception 'Unexpected OlivePace commit functions';
  end if;
  execute replace(display_fn,'public.olive_commit(','olivepace.olive_commit(');
  execute replace(category_fn,'public.olive_commit_v2(','olivepace.olive_commit_v2(');
end;
$bind$;

create function public.olive_commit(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return olivepace.olive_commit(p_owner,p_revision,p_operation,
    olivepace.legacy_planning_patch(p_owner,p_revision,p_operation,p_record,p_fields,false),p_fields);
end;
$$;

create function public.olive_commit_v2(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return olivepace.olive_commit_v2(p_owner,p_revision,p_operation,
    olivepace.legacy_planning_patch(p_owner,p_revision,p_operation,p_record,p_fields,false),p_fields);
end;
$$;

create function olivepace.commit_categories(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return olivepace.commit_category_data(p_owner,p_revision,p_operation,
    olivepace.legacy_planning_patch(p_owner,p_revision,p_operation,p_record,p_fields,true),p_fields);
end;
$$;

-- SQL-standard bodies bind the function OID at creation. Point the v3
-- entry point at the compatibility adapter, leaving the core private.
create or replace function public.olive_commit_v3(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null
) returns jsonb language sql security invoker set search_path=''
return olivepace.commit_categories(p_owner,p_revision,p_operation,p_record,p_fields);

revoke all on function olivepace.focus_assignments(jsonb,boolean),
  olivepace.legacy_planning_patch(uuid,bigint,uuid,jsonb,text[],boolean),
  olivepace.olive_commit(uuid,bigint,uuid,jsonb,text[]),olivepace.olive_commit_v2(uuid,bigint,uuid,jsonb,text[]),
  olivepace.commit_category_data(uuid,bigint,uuid,jsonb,text[]),olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[]),
  public.olive_commit(uuid,bigint,uuid,jsonb,text[]),public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[])
  from public,anon,authenticated;
grant execute on function public.olive_commit(uuid,bigint,uuid,jsonb,text[]),
  public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[]),
  olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[]) to authenticated;

create function olivepace.read_planning(p_since bigint,p_owner uuid,p_device uuid,p_alerts boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); snapshot jsonb; doc jsonb;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  snapshot:=public.olive_read_v3(p_since,actor,p_device,p_alerts);
  doc:=snapshot->'record';
  if jsonb_typeof(doc) is distinct from 'object' then return snapshot; end if;

  doc:=doc || jsonb_build_object(
    'tasks',(select coalesce(jsonb_agg(i.value ||
      case when t.pinned_on is null then '{}'::jsonb else jsonb_build_object('pinnedOn',t.pinned_on) end
      order by i.ordinality),'[]')
      from jsonb_array_elements(doc->'tasks') with ordinality i
      join olivepace.tasks t on t.user_id=actor and t.id=(i.value->>'id')::uuid),
    'habits',(select coalesce(jsonb_agg(h.payload || coalesce(h.schedule,'{}') ||
      case when links.ids is null then '{}'::jsonb else jsonb_build_object('categoryIds',links.ids) end
      order by h.position),'[]')
      from olivepace.habits h left join (
        select habit_id,jsonb_agg(category_id order by position) as ids
        from olivepace.habit_categories where user_id=actor group by habit_id
      ) links on links.habit_id=h.id where h.user_id=actor),
    'goals',(select coalesce(jsonb_agg(g.payload ||
      case when links.ids is null then '{}'::jsonb else jsonb_build_object('categoryIds',links.ids) end
      order by g.position),'[]')
      from olivepace.goals g left join (
        select goal_id,jsonb_agg(category_id order by position) as ids
        from olivepace.goal_categories where user_id=actor group by goal_id
      ) links on links.goal_id=g.id where g.user_id=actor)
  );
  return jsonb_set(snapshot,'{record}',doc);
end;
$$;

create function olivepace.commit_planning(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); doc jsonb:=p_record; receipt jsonb; version bigint;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  if doc ? 'tasks' then
    doc:=jsonb_set(doc,'{tasks}',coalesce((select jsonb_agg(value-'pinnedOn' order by ordinality)
      from jsonb_array_elements(doc->'tasks') with ordinality),'[]'));
  end if;
  if doc ? 'habits' then
    -- Project a valid weekly rule for installed clients. Never put extended
    -- fields in the original payloads. Old edits preserve the separate columns.
    doc:=jsonb_set(doc,'{habits}',coalesce((select jsonb_agg(
      (value-array['period','previous','every','categoryIds']) ||
      jsonb_build_object('target',least((value->>'target')::int,jsonb_array_length(value->'days')))
      order by ordinality) from jsonb_array_elements(doc->'habits') with ordinality),'[]'));
  end if;
  if doc ? 'goals' then
    doc:=jsonb_set(doc,'{goals}',coalesce((select jsonb_agg(value-'categoryIds' order by ordinality)
      from jsonb_array_elements(doc->'goals') with ordinality),'[]'));
  end if;

  receipt:=olivepace.commit_category_data(actor,p_revision,p_operation,doc,p_fields);
  if receipt->>'status'<>'ok' then return receipt; end if;
  version:=(receipt->>'revision')::bigint;
  if doc ? 'tasks' then
    if exists(select from jsonb_array_elements(p_record->'tasks') where value ? 'pinnedOn'
      and (value->>'pinnedOn' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') is not true)
    then raise exception 'Invalid pin date'; end if;
    update olivepace.tasks t set pinned_on=(i.value->>'pinnedOn')::date,revision=version,updated_at=now()
      from jsonb_array_elements(p_record->'tasks') i
      where t.user_id=actor and t.id=(i.value->>'id')::uuid
        and t.pinned_on is distinct from (i.value->>'pinnedOn')::date;
  end if;
  if doc ? 'habits' then
    perform olivepace.check_schedule(value) from jsonb_array_elements(p_record->'habits');
    with incoming as (
      select (value->>'id')::uuid id,case when value ?| array['period','previous'] then
        jsonb_strip_nulls(jsonb_build_object('period',value->'period','every',value->'every',
          'previous',value->'previous','target',value->'target','days',value->'days')) end as schedule
      from jsonb_array_elements(p_record->'habits')
    )
    update olivepace.habits h set schedule=i.schedule,revision=version,updated_at=now()
      from incoming i where h.user_id=actor and h.id=i.id and h.schedule is distinct from i.schedule;
    delete from olivepace.habit_categories where user_id=actor;
    insert into olivepace.habit_categories(user_id,habit_id,category_id,position)
      select actor,(h.value->>'id')::uuid,c.value::uuid,c.ordinality
        from jsonb_array_elements(p_record->'habits') h
        cross join lateral jsonb_array_elements_text(h.value->'categoryIds') with ordinality c;
  end if;
  if doc ? 'goals' then
    delete from olivepace.goal_categories where user_id=actor;
    insert into olivepace.goal_categories(user_id,goal_id,category_id,position)
      select actor,(g.value->>'id')::uuid,c.value::uuid,c.ordinality
        from jsonb_array_elements(p_record->'goals') g
        cross join lateral jsonb_array_elements_text(g.value->'categoryIds') with ordinality c;
  end if;
  return receipt;
end;
$$;

create function public.olive_read_v4(
  p_since bigint default null,p_owner uuid default null,p_device uuid default null,p_alerts boolean default null
) returns jsonb language sql security invoker set search_path=''
return olivepace.read_planning(p_since,p_owner,p_device,p_alerts);

create function public.olive_commit_v4(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null
) returns jsonb language sql security invoker set search_path=''
return olivepace.commit_planning(p_owner,p_revision,p_operation,p_record,p_fields);

revoke all on function olivepace.day_slots(jsonb,integer,integer),olivepace.check_schedule(jsonb),
  olivepace.habit_period(jsonb,date,boolean),olivepace.read_planning(bigint,uuid,uuid,boolean),
  olivepace.commit_planning(uuid,bigint,uuid,jsonb,text[]),public.olive_read_v4(bigint,uuid,uuid,boolean),
  public.olive_commit_v4(uuid,bigint,uuid,jsonb,text[]) from public,anon,authenticated;
grant execute on function olivepace.read_planning(bigint,uuid,uuid,boolean),
  olivepace.commit_planning(uuid,bigint,uuid,jsonb,text[]),public.olive_read_v4(bigint,uuid,uuid,boolean),
  public.olive_commit_v4(uuid,bigint,uuid,jsonb,text[]) to authenticated;

commit;
