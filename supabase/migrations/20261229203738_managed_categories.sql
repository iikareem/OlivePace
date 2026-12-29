begin;

-- Keep the v1/v2 task and interval documents readable by installed clients.
-- Stable IDs are stored next to the legacy labels, in the same transaction.
-- Match the app's whitespace rules even under a database locale that treats
-- non-breaking spaces (for example Arabic or pasted labels) as non-whitespace.
create function olivepace.category_label(label text) returns text
language sql immutable strict set search_path='' as $$
  select btrim(regexp_replace(label,
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+',' ','g'));
$$;

create function olivepace.category_key(label text) returns text
language sql immutable strict set search_path='' as $$
  select lower(normalize(olivepace.category_label(label), NFC));
$$;

create table olivepace.task_categories (
  user_id uuid references public.profiles on delete cascade,
  id uuid not null,
  position integer not null,
  payload jsonb not null,
  revision bigint not null,
  updated_at timestamptz not null default now(),
  name_key text generated always as (
    case when payload->>'status'<>'removed' then olivepace.category_key(payload->>'name') end
  ) stored,
  primary key(user_id,id),
  unique(user_id,name_key) deferrable initially deferred,
  check (id=(payload->>'id')::uuid and payload ?& array['id','name','color','icon','status','createdAt','updatedAt']),
  check (jsonb_typeof(payload->'name')='string' and length(payload->>'name') between 1 and 60
    and olivepace.category_key(payload->>'name') not in ('','uncategorized','من غير تصنيف')),
  check (payload->>'status' in ('active','archived','removed')
    and payload->>'color' ~ '^#[0-9a-fA-F]{6}$' and length(coalesce(payload->>'description',''))<=400
    and payload->>'icon' in ('folder','book','briefcase','code','heart','leaf','home','star','palette','coffee')),
  check ((payload->>'createdAt')::bigint>=0 and (payload->>'updatedAt')::bigint>=(payload->>'createdAt')::bigint)
);

alter table olivepace.preferences
  add column plan_view text check (plan_view in ('list','categories')),
  add column insight_group text check (insight_group in ('tasks','categories','activities')),
  add column insight_chart text check (insight_chart in ('bars','donut','table'));

alter table olivepace.tasks
  add column category_id uuid,
  add column completed_category_id uuid,
  add column category_completion_day text,
  add column archived_by uuid,
  add column removed boolean,
  add foreign key(user_id,category_id) references olivepace.task_categories deferrable initially deferred,
  add foreign key(user_id,completed_category_id) references olivepace.task_categories deferrable initially deferred,
  add foreign key(user_id,archived_by) references olivepace.task_categories deferrable initially deferred;

-- A live allocation uses -1. Closed allocations use the UTC start, so a
-- legacy note edit or a reordered session cannot shift attribution by index.
create table olivepace.focus_categories (
  user_id uuid, session_id uuid, started_ms bigint check (started_ms>=-1),
  category_id uuid not null, label text, task_id uuid,
  primary key(user_id,session_id,started_ms),
  foreign key(user_id,session_id) references olivepace.sessions on delete cascade,
  foreign key(user_id,category_id) references olivepace.task_categories deferrable initially deferred
);
create index focus_categories_owner_id on olivepace.focus_categories(user_id,category_id);

alter table olivepace.task_categories enable row level security;
alter table olivepace.focus_categories enable row level security;
create policy owner_only on olivepace.task_categories for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy owner_only on olivepace.focus_categories for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
revoke all on olivepace.task_categories,olivepace.focus_categories from public,anon,authenticated;

-- Backfill only new columns and tables. Keep original payloads, intervals,
-- ownership, revision numbers, queued operation IDs and earned credits intact.
with labels as (
  select user_id,payload->>'category' as label from olivepace.tasks
  union all select user_id,category from olivepace.session_intervals
  union all select user_id,payload->>'category' from olivepace.sessions where live
), names as (
  select user_id,olivepace.category_key(label) as key,min(olivepace.category_label(label)) as name
  from labels where olivepace.category_key(label) not in ('','uncategorized','من غير تصنيف')
  group by user_id,olivepace.category_key(label)
), catalog as (
  select n.*,p.revision,gen_random_uuid() as id,row_number() over(partition by n.user_id order by key) as pos,
    floor(extract(epoch from now())*1000) as ms
  from names n join public.profiles p using(user_id)
)
insert into olivepace.task_categories(user_id,id,position,payload,revision)
select user_id,id,pos,jsonb_build_object('id',id,'name',name,'icon','folder','status','active',
  'color',(array['#38866f','#5476c4','#b77b33','#9468bf','#bd587d','#288c9e','#bd6143','#798541'])[(pos-1)%8+1],
  'createdAt',ms,'updatedAt',ms),revision
from catalog;

update olivepace.tasks t set category_id=c.id,
  completed_category_id=case when t.payload->>'done'='true' then c.id end,
  category_completion_day=case when t.payload->>'done'='true' then t.payload->>'completed' end
from olivepace.task_categories c
where c.user_id=t.user_id and c.name_key=olivepace.category_key(t.payload->>'category');

insert into olivepace.focus_categories
select i.user_id,i.session_id,i.started_ms,c.id,i.category,i.task_id
from olivepace.session_intervals i join olivepace.task_categories c on
  c.user_id=i.user_id and c.name_key=olivepace.category_key(i.category)
union all
select s.user_id,s.id,-1,c.id,s.payload->>'category',s.task_id
from olivepace.sessions s join olivepace.task_categories c on
  c.user_id=s.user_id and c.name_key=olivepace.category_key(s.payload->>'category') where s.live;

create function olivepace.focus_with_categories(actor uuid,doc jsonb) returns jsonb
language sql stable set search_path='' as $$
  select (doc || coalesce((
    select jsonb_build_object('categoryId',x.category_id) from olivepace.focus_categories x
    where x.user_id=actor and x.session_id=(doc->>'id')::uuid and x.started_ms=-1
      and x.task_id is not distinct from (doc->>'taskId')::uuid and x.label is not distinct from doc->>'category'
  ),'{}'::jsonb)) || jsonb_build_object('intervals',coalesce((
    select jsonb_agg(case when x.category_id is null then i.value
      else i.value || jsonb_build_object('categoryId',x.category_id) end order by i.ordinality)
    from jsonb_array_elements(doc->'intervals') with ordinality i
    left join olivepace.focus_categories x on x.user_id=actor and x.session_id=(doc->>'id')::uuid
      and x.started_ms=(i.value->>'from')::bigint and x.task_id is not distinct from (i.value->>'taskId')::uuid
      and x.label is not distinct from i.value->>'category'
  ),'[]'::jsonb));
$$;

create function olivepace.read_categories(p_since bigint,p_owner uuid,p_device uuid,p_alerts boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); snapshot jsonb; doc jsonb; prefs jsonb;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  snapshot:=public.olive_read_v2(p_since,actor,p_device,p_alerts);
  doc:=snapshot->'record';
  if jsonb_typeof(doc) is distinct from 'object' then return snapshot; end if;
  select jsonb_strip_nulls(jsonb_build_object('planView',plan_view,'insightGroup',insight_group,'insightChart',insight_chart))
    into prefs from olivepace.preferences where user_id=actor;
  doc:=doc || prefs || jsonb_build_object(
    'categories',olivepace.records(actor,'olivepace.task_categories'),
    'tasks',(select coalesce(jsonb_agg(t.payload ||
      case when c.id is null then '{}'::jsonb else jsonb_build_object('categoryId',c.id,'category',c.payload->>'name') end ||
      case when t.payload->>'done'='true' and t.category_completion_day=t.payload->>'completed'
        then jsonb_build_object('completedCategoryId',t.completed_category_id) else '{}'::jsonb end ||
      case when t.payload->>'archived'='true' then jsonb_strip_nulls(jsonb_build_object(
        'archivedBy',case when c.id=t.archived_by then c.id end,'removed',t.removed)) else '{}'::jsonb end
      order by t.position),'[]'::jsonb)
      from olivepace.tasks t left join olivepace.task_categories c on c.user_id=t.user_id and c.id=t.category_id
        and c.name_key=olivepace.category_key(t.payload->>'category') where t.user_id=actor),
    'history',(select coalesce(jsonb_agg(olivepace.focus_with_categories(actor,s.payload) order by s.position),'[]'::jsonb)
      from olivepace.sessions s where s.user_id=actor and not s.live),
    'clock',(select olivepace.focus_with_categories(actor,s.payload) from olivepace.sessions s where s.user_id=actor and s.live)
  );
  return jsonb_set(snapshot,'{record}',doc);
end;
$$;

create function olivepace.legacy_focus(doc jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select (doc - 'categoryId') || jsonb_build_object('intervals',coalesce((
    select jsonb_agg(value - 'categoryId' order by ordinality)
    from jsonb_array_elements(doc->'intervals') with ordinality
  ),'[]'::jsonb));
$$;

create function olivepace.commit_categories(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  extra text[]:=array['categories','planView','insightGroup','insightChart'];
  doc jsonb:=p_record-extra;
  fields text[];
  receipt jsonb;
  sessions jsonb:='[]'::jsonb;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  if p_fields is not null then
    if not (p_fields @> array(select jsonb_object_keys(p_record))) then raise exception 'Invalid patch'; end if;
    fields:=array(select unnest(p_fields) except select unnest(extra));
  end if;
  if doc ? 'tasks' then
    doc:=jsonb_set(doc,'{tasks}',coalesce((
      select jsonb_agg(value-array['categoryId','completedCategoryId','archivedBy','removed'] order by ordinality)
      from jsonb_array_elements(doc->'tasks') with ordinality
    ),'[]'::jsonb));
  end if;
  if doc ? 'history' then
    sessions:=doc->'history';
    doc:=jsonb_set(doc,'{history}',coalesce((
      select jsonb_agg(olivepace.legacy_focus(value) order by ordinality)
      from jsonb_array_elements(sessions) with ordinality
    ),'[]'::jsonb));
  end if;
  if jsonb_typeof(doc->'clock')='object' then
    sessions:=sessions || jsonb_build_array(doc->'clock');
    doc:=jsonb_set(doc,'{clock}',olivepace.legacy_focus(doc->'clock'));
  end if;

  -- The existing RPC owns the row lock, revision, idempotency, allocations,
  -- habit sources and rewards. Any failure below rolls the whole commit back.
  receipt:=public.olive_commit_v2(actor,p_revision,p_operation,doc,fields);
  if receipt->>'status'<>'ok' then return receipt; end if;
  if p_fields is null or 'categories'=any(p_fields) then
    perform olivepace.apply_records(actor,'olivepace.task_categories',
      coalesce(p_record->'categories','[]'::jsonb),(receipt->>'revision')::bigint);
  end if;
  if p_fields is null or p_fields && extra then
    update olivepace.preferences set
      plan_view=case when p_fields is null or 'planView'=any(p_fields) then p_record->>'planView' else plan_view end,
      insight_group=case when p_fields is null or 'insightGroup'=any(p_fields) then p_record->>'insightGroup' else insight_group end,
      insight_chart=case when p_fields is null or 'insightChart'=any(p_fields) then p_record->>'insightChart' else insight_chart end
    where user_id=actor;
  end if;
  if doc ? 'tasks' then
    update olivepace.tasks t set
      category_id=(i.value->>'categoryId')::uuid,
      completed_category_id=(i.value->>'completedCategoryId')::uuid,
      category_completion_day=case when i.value ? 'completedCategoryId' then i.value->>'completed' end,
      archived_by=(i.value->>'archivedBy')::uuid,
      removed=(i.value->>'removed')::boolean
    from jsonb_array_elements(p_record->'tasks') i
    where t.user_id=actor and t.id=(i.value->>'id')::uuid and
      (t.category_id, t.completed_category_id, t.category_completion_day, t.archived_by, t.removed) is distinct from
      ((i.value->>'categoryId')::uuid, (i.value->>'completedCategoryId')::uuid,
       case when i.value ? 'completedCategoryId' then i.value->>'completed' end,
       (i.value->>'archivedBy')::uuid, (i.value->>'removed')::boolean);
  end if;
  if doc ? 'tasks' or p_record ? 'categories' then
    if exists(
      select 1 from olivepace.tasks t left join olivepace.task_categories c
      on c.user_id=t.user_id and c.id=t.category_id
      where t.user_id=actor and (
        (t.category_id is not null and (c.name_key is null or c.name_key is distinct from olivepace.category_key(t.payload->>'category')
          or (c.payload->>'status'='archived' and t.payload->>'archived' is distinct from 'true'))) or
        (t.archived_by is not null and (t.archived_by is distinct from t.category_id or c.payload->>'status'<>'archived')) or
        (t.removed and t.payload->>'archived' is distinct from 'true')
      )
    ) then raise exception 'Invalid category assignment'; end if;
  end if;

  if sessions<>'[]'::jsonb then
    -- A finish submits the history collection. Keep unchanged allocations in
    -- place, including rows for renamed or retired categories.
    with incoming(user_id,session_id,started_ms,category_id,label,task_id) as (
      select actor,(s.value->>'id')::uuid,(i.value->>'from')::bigint,
        (i.value->>'categoryId')::uuid,i.value->>'category',(i.value->>'taskId')::uuid
      from jsonb_array_elements(sessions) s cross join lateral jsonb_array_elements(s.value->'intervals') i
      where i.value ? 'categoryId'
      union all
      select actor,(value->>'id')::uuid,-1,(value->>'categoryId')::uuid,value->>'category',(value->>'taskId')::uuid
      from jsonb_array_elements(sessions) where value ? 'phase' and value ? 'categoryId'
    ), obsolete as (
      delete from olivepace.focus_categories old where old.user_id=actor and
        old.session_id in (select (value->>'id')::uuid from jsonb_array_elements(sessions)) and
        not exists(select 1 from incoming i where i.session_id=old.session_id and i.started_ms=old.started_ms)
    )
    insert into olivepace.focus_categories as saved select * from incoming
    on conflict(user_id,session_id,started_ms) do update set
      category_id=excluded.category_id,label=excluded.label,task_id=excluded.task_id
    where (saved.category_id,saved.label,saved.task_id)
      is distinct from (excluded.category_id,excluded.label,excluded.task_id);
  end if;
  return receipt;
end;
$$;

-- Parse the invoker entry points at creation. No schema usage, table access
-- or unchecked helper is granted to API clients.
create function public.olive_read_v3(
  p_since bigint default null,p_owner uuid default null,p_device uuid default null,p_alerts boolean default null
) returns jsonb language sql security invoker set search_path=''
return olivepace.read_categories(p_since,p_owner,p_device,p_alerts);

create function public.olive_commit_v3(
  p_owner uuid,p_revision bigint,p_operation uuid,p_record jsonb,p_fields text[] default null
) returns jsonb language sql security invoker set search_path=''
return olivepace.commit_categories(p_owner,p_revision,p_operation,p_record,p_fields);

revoke all on function olivepace.category_label(text),olivepace.category_key(text),olivepace.focus_with_categories(uuid,jsonb),
  olivepace.legacy_focus(jsonb),olivepace.read_categories(bigint,uuid,uuid,boolean),
  olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[]),public.olive_read_v3(bigint,uuid,uuid,boolean),
  public.olive_commit_v3(uuid,bigint,uuid,jsonb,text[]) from public,anon,authenticated;
grant execute on function olivepace.read_categories(bigint,uuid,uuid,boolean),
  olivepace.commit_categories(uuid,bigint,uuid,jsonb,text[]),public.olive_read_v3(bigint,uuid,uuid,boolean),
  public.olive_commit_v3(uuid,bigint,uuid,jsonb,text[]) to authenticated;

commit;
