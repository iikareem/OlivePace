begin;

-- Private relations. Only the revision of the public profile is published.
create table olivepace.preferences (
  user_id uuid primary key references public.profiles on delete cascade,
  settings jsonb not null check(jsonb_typeof(settings)='object')
);
create table olivepace.devices (
  user_id uuid references public.profiles on delete cascade,
  id uuid, alerts boolean not null, last_seen timestamptz not null default now(),
  primary key(user_id,id)
);

create table olivepace.sync_operations (
  user_id uuid references public.profiles on delete cascade,
  operation_id uuid not null,
  revision bigint not null,
  created_at timestamptz not null default now(),
  primary key(user_id,operation_id)
);

-- Common record envelope. The row ID is always paired with the verified actor.
do $$
declare rel text;
begin
  foreach rel in array array['tasks','goals','habits','focus_profiles','inbox_items','time_blocks','sessions'] loop
    execute format('create table olivepace.%I (
      user_id uuid references public.profiles on delete cascade,
      id uuid not null, position integer not null, payload jsonb not null,
      revision bigint not null, updated_at timestamptz not null default now(),
      primary key(user_id,id), check(id=(payload->>''id'')::uuid)
    )',rel);
  end loop;
end;
$$;

alter table olivepace.tasks
  add parent_id uuid generated always as ((payload->>'parent')::uuid) stored,
  add template_id uuid generated always as ((payload->>'template')::uuid) stored,
  add occurrence text generated always as (payload->>'occurrence') stored,
  add foreign key(user_id,parent_id) references olivepace.tasks deferrable initially deferred,
  add foreign key(user_id,template_id) references olivepace.tasks deferrable initially deferred,
  add unique(user_id,template_id,occurrence),
  add check (parent_id is distinct from id and template_id is distinct from id),
  add check ((payload->>'minutes')::integer>=0);
alter table olivepace.time_blocks
  add task_id uuid generated always as ((payload->>'taskId')::uuid) stored,
  add foreign key(user_id,task_id) references olivepace.tasks deferrable initially deferred,
  add check ((payload->>'to')::bigint>(payload->>'from')::bigint);

create table olivepace.milestones (
  user_id uuid, id uuid not null, goal_id uuid not null, position integer not null, payload jsonb not null,
  primary key(user_id,id),
  foreign key(user_id,goal_id) references olivepace.goals on delete cascade
);
create table olivepace.task_goals (
  user_id uuid,task_id uuid,goal_id uuid,primary key(user_id,task_id,goal_id),
  foreign key(user_id,task_id) references olivepace.tasks on delete cascade,
  foreign key(user_id,goal_id) references olivepace.goals on delete cascade
);
create table olivepace.task_habits (
  user_id uuid,task_id uuid,habit_id uuid,primary key(user_id,task_id,habit_id),
  foreign key(user_id,task_id) references olivepace.tasks on delete cascade,
  foreign key(user_id,habit_id) references olivepace.habits on delete cascade
);

alter table olivepace.sessions
  add live boolean generated always as (payload ? 'phase') stored,
  add running_since_ms bigint generated always as ((payload->>'since')::bigint) stored,
  add task_id uuid generated always as ((payload->>'taskId')::uuid) stored,
  add foreign key(user_id,task_id) references olivepace.tasks deferrable initially deferred,
  add check ((payload->>'mode') in ('pomodoro','flowtime','stopwatch','manual')),
  add check (not live or (payload->>'phase') in ('focus','break'));
create unique index one_live_session on olivepace.sessions(user_id) where live;

create table olivepace.session_intervals (
  user_id uuid, session_id uuid, sequence integer,
  started_ms bigint not null, ended_ms bigint not null, kind text not null,
  task_id uuid, category text, primary key(user_id,session_id,sequence),
  foreign key(user_id,session_id) references olivepace.sessions on delete cascade,
  foreign key(user_id,task_id) references olivepace.tasks deferrable initially deferred,
  check(started_ms>=0 and ended_ms>started_ms and kind in ('focus','break'))
);
create index interval_range on olivepace.session_intervals(user_id,started_ms,ended_ms);
create table olivepace.habit_checkins (
  user_id uuid, habit_id uuid, local_date date, manual boolean not null,
  primary key(user_id,habit_id,local_date),
  foreign key(user_id,habit_id) references olivepace.habits on delete cascade
);
create table olivepace.habit_sources (
  user_id uuid, habit_id uuid, local_date date, session_id uuid,
  primary key(user_id,habit_id,local_date,session_id),
  foreign key(user_id,habit_id,local_date) references olivepace.habit_checkins on delete cascade,
  foreign key(user_id,session_id) references olivepace.sessions on delete cascade
);

create function olivepace.records(actor uuid,rel regclass) returns jsonb
language plpgsql stable set search_path='' as $$
declare result jsonb;
begin
  execute format('select coalesce(jsonb_agg(payload order by position),''[]''::jsonb)
    from %s where user_id=$1',rel) into result using actor;
  return result;
end;
$$;

-- Upsert only changed records. Missing rows are removed atomically with their links.
create function olivepace.apply_records(actor uuid,rel regclass,items jsonb,version bigint)
returns void language plpgsql set search_path='' as $$
begin
  if jsonb_typeof(items) is distinct from 'array' then raise exception 'Invalid record list'; end if;
  execute format('delete from %s where user_id=$1 and id not in
    (select (value->>''id'')::uuid from jsonb_array_elements($2))',rel) using actor,items;
  execute format('insert into %s as dest(user_id,id,position,payload,revision)
    select $1,(value->>''id'')::uuid,ordinality,value,$3
    from jsonb_array_elements($2) with ordinality
    on conflict(user_id,id) do update set payload=excluded.payload,position=excluded.position,
    revision=$3,updated_at=now() where (dest.payload,dest.position) is distinct from
    (excluded.payload,excluded.position)',rel) using actor,items,version;
end;
$$;

create function public.olive_read(
  p_since bigint default null,p_owner uuid default null,p_device uuid default null,p_alerts boolean default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); version bigint; doc jsonb;
begin
  if actor is null or (p_owner is not null and p_owner<>actor) then raise exception 'Account mismatch'; end if;
  select revision into strict version from public.profiles where user_id=actor for share;
  if p_device is not null and p_alerts is not null then
    insert into olivepace.devices as device(user_id,id,alerts) values(actor,p_device,p_alerts)
    on conflict(user_id,id) do update set alerts=excluded.alerts,last_seen=now()
      where device.alerts<>excluded.alerts or device.last_seen<now()-interval '1 day';
  end if;
  if p_since is distinct from version then
    select settings into doc from olivepace.preferences where user_id=actor;
  end if;
  if doc is not null then
    doc:=doc || jsonb_build_object(
      'tasks',olivepace.records(actor,'olivepace.tasks'),
      'habits',olivepace.records(actor,'olivepace.habits'),
      'goals',olivepace.records(actor,'olivepace.goals'),
      'profiles',olivepace.records(actor,'olivepace.focus_profiles'),
      'inbox',olivepace.records(actor,'olivepace.inbox_items'),
      'blocks',olivepace.records(actor,'olivepace.time_blocks'),
      'clock',(select payload from olivepace.sessions where user_id=actor and live),
      'history',(select coalesce(jsonb_agg(payload order by position),'[]'::jsonb)
        from olivepace.sessions where user_id=actor and not live));
  end if;
  return jsonb_build_object('owner',actor,'revision',version,'record',doc,
    'serverMs',floor(extract(epoch from clock_timestamp())*1000));
end;
$$;

create function olivepace.refresh_allocations(actor uuid,version bigint) returns void
language plpgsql set search_path='' as $$
begin
  delete from olivepace.session_intervals i using olivepace.sessions s
    where i.user_id=actor and s.user_id=actor and i.session_id=s.id and s.revision=version;
  insert into olivepace.session_intervals
    select actor,s.id,i.ordinality,(i.value->>'from')::bigint,(i.value->>'to')::bigint,
      coalesce(s.payload->>'phase','focus'),(i.value->>'taskId')::uuid,i.value->>'category'
    from olivepace.sessions s cross join lateral jsonb_array_elements(s.payload->'intervals') with ordinality i
    where s.user_id=actor and s.revision=version;
  if exists(select 1 from (
    select started_ms,lag(ended_ms) over(order by started_ms) prev
    from olivepace.session_intervals where user_id=actor and kind='focus'
  ) ordered where started_ms<prev) then raise exception 'Overlapping focus intervals'; end if;
  if exists(select 1 from olivepace.sessions where user_id=actor and not live
    and (payload->'intervals' is null or jsonb_array_length(payload->'intervals')=0))
    then raise exception 'Empty session'; end if;

  delete from olivepace.habit_checkins where user_id=actor;
  insert into olivepace.habit_checkins
    select actor,h.id,d.value::date,true from olivepace.habits h
    cross join lateral jsonb_array_elements_text(h.payload->'checks') d where h.user_id=actor;
  insert into olivepace.habit_checkins
    select distinct actor,link.value::uuid,(s.payload->>'day')::date,false
    from olivepace.sessions s cross join lateral jsonb_array_elements_text(s.payload->'habitIds') link
    where s.user_id=actor and not live on conflict do nothing;
  insert into olivepace.habit_sources
    select actor,link.value::uuid,(s.payload->>'day')::date,s.id from olivepace.sessions s
    cross join lateral jsonb_array_elements_text(s.payload->'habitIds') link where s.user_id=actor and not live;
end;
$$;

create function public.olive_commit(p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); version bigint; prior bigint; settings jsonb; sessions jsonb;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  select revision into strict version from public.profiles where user_id=actor for update;
  select revision into prior from olivepace.sync_operations where user_id=actor and operation_id=p_operation;
  if prior is not null then return jsonb_build_object('status','replay','revision',prior); end if;
  if p_revision is distinct from version then return jsonb_build_object('status','conflict','revision',version); end if;
  -- Unset optional properties are named in p_fields but absent from the JSON patch.
  if p_fields is not null then
    if version=0 or not (p_fields @> array(select jsonb_object_keys(p_record)))
      then raise exception 'Invalid patch'; end if;
    p_record:=((public.olive_read()->'record')-p_fields) || p_record;
  end if;
  version:=version+1;
  if jsonb_typeof(p_record) is distinct from 'object' or not (p_record ?& array['clock','history','profile','home','daily']) or
    jsonb_typeof(p_record->'clock') not in ('null','object') or jsonb_typeof(p_record->'history')<>'array' or
    exists(select 1 from jsonb_array_elements(p_record->'history') where value ? 'phase') then
    raise exception 'Invalid workspace';
  end if;

  perform olivepace.apply_records(actor,'olivepace.tasks',p_record->'tasks',version);
  perform olivepace.apply_records(actor,'olivepace.habits',p_record->'habits',version);
  perform olivepace.apply_records(actor,'olivepace.goals',p_record->'goals',version);
  perform olivepace.apply_records(actor,'olivepace.focus_profiles',p_record->'profiles',version);
  perform olivepace.apply_records(actor,'olivepace.inbox_items',p_record->'inbox',version);
  perform olivepace.apply_records(actor,'olivepace.time_blocks',p_record->'blocks',version);
  sessions:=p_record->'history';
  if p_record->'clock'<>'null'::jsonb then
    if not (p_record->'clock' ? 'phase') then raise exception 'Missing phase'; end if;
    sessions:=sessions || jsonb_build_array(p_record->'clock');
  end if;
  perform olivepace.apply_records(actor,'olivepace.sessions',sessions,version);

  delete from olivepace.milestones where user_id=actor;
  insert into olivepace.milestones select actor,(m.value->>'id')::uuid,g.id,m.ordinality,m.value
    from olivepace.goals g cross join lateral jsonb_array_elements(g.payload->'milestones') with ordinality m
    where g.user_id=actor;
  delete from olivepace.task_goals where user_id=actor;
  delete from olivepace.task_habits where user_id=actor;
  insert into olivepace.task_goals select actor,t.id,link.value::uuid from olivepace.tasks t
    cross join lateral jsonb_array_elements_text(t.payload->'goals') link where t.user_id=actor;
  insert into olivepace.task_habits select actor,t.id,link.value::uuid from olivepace.tasks t
    cross join lateral jsonb_array_elements_text(t.payload->'habits') link where t.user_id=actor;
  perform olivepace.refresh_allocations(actor,version);

  settings:=p_record - array['tasks','habits','goals','profiles','inbox','blocks','clock','history'];
  insert into olivepace.preferences(user_id,settings) values(actor,settings)
    on conflict(user_id) do update set settings=excluded.settings;
  insert into olivepace.sync_operations(user_id,operation_id,revision) values(actor,p_operation,version);
  update public.profiles set revision=version,updated_at=now(),preferred_home=settings->>'home',
    daily_focus_seconds=nullif((settings->>'daily')::integer,0)*60,
    locale=coalesce(settings->>'language',locale),theme=coalesce(settings->>'theme',theme),
    time_zone=coalesce(settings->>'zone',time_zone) where user_id=actor;
  return jsonb_build_object('status','ok','revision',version);
end;
$$;

-- Read-only projections retain snapshot names and avoid a second source of truth.
create view olivepace.categories with (security_invoker=true) as
  select distinct user_id,kind,name from (
    select user_id,'task' kind,payload->>'category' as name from olivepace.tasks
    union all select user_id,'task',category from olivepace.session_intervals
    union all select user_id,'activity',payload->>'activity' from olivepace.focus_profiles
    union all select user_id,'activity',payload->>'activity' from olivepace.sessions
    union all select user_id,'activity',settings->'profile'->>'activity' from olivepace.preferences
  ) labels where nullif(btrim(name),'') is not null;
create view olivepace.dashboard_layouts with (security_invoker=true) as
  select user_id,layout.key as viewport,layout.value as widgets
    from olivepace.preferences cross join lateral jsonb_each(settings->'layouts') layout;
create view olivepace.reviews with (security_invoker=true) as
  select user_id,split_part(r.key,'-',1) as period,
    substring(r.key from '[0-9]{4}-[0-9]{2}-[0-9]{2}')::date as period_start,
    r.value as reflection,settings->'reviews'->>(r.key||'-next') as next_step
    from olivepace.preferences cross join lateral jsonb_each_text(settings->'reviews') r
    where r.key not like '%-next';

-- No direct client grants to private relations, including after a future schema exposure.
do $$
declare relation regclass;
begin
  for relation in select oid::regclass from pg_class where relnamespace='olivepace'::regnamespace and relkind='r' loop
    execute format('alter table %s enable row level security',relation);
    execute format('create policy owner_only on %s for all to authenticated
      using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()))',relation);
  end loop;
end;
$$;
revoke all on all tables in schema olivepace from public,anon,authenticated;
revoke all on all functions in schema olivepace from public,anon,authenticated;
revoke all on function public.olive_read(bigint,uuid,uuid,boolean), public.olive_commit(uuid,bigint,uuid,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.olive_read(bigint,uuid,uuid,boolean), public.olive_commit(uuid,bigint,uuid,jsonb,text[]) to authenticated;
commit;
