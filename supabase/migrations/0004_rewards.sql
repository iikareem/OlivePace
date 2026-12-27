begin;

-- All awards are derived from owner-scoped records in the same transaction.
-- The ledger records the difference after an edit. A retry produces no new credit.
create table olivepace.reward_events (
  user_id uuid references public.profiles on delete cascade,
  rule_key text, source_key text, revision bigint,
  xp_delta bigint not null default 0,
  coin_delta bigint not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id,rule_key,source_key,revision),
  check (xp_delta<>0 or coin_delta<>0)
);
create table olivepace.inventory (
  user_id uuid references public.profiles on delete cascade,
  cosmetic text, cost integer not null check(cost>0),
  primary key (user_id,cosmetic)
);
create table olivepace.garden_state (
  user_id uuid primary key references public.profiles on delete cascade,
  companion text not null, visibility text not null check (visibility in ('off','minimal','full')),
  pot text, revision bigint not null,
  foreign key(user_id,pot) references olivepace.inventory deferrable initially deferred
);

create function olivepace.credits(actor uuid,settings jsonb)
returns table(rule_key text,source_key text,xp bigint)
language sql stable set search_path='' as $$
  with focus as (
    select s.id, min(i.started_ms) as started, sum(i.ended_ms-i.started_ms)::bigint as duration
    from olivepace.sessions s join olivepace.session_intervals i on s.user_id=i.user_id and s.id=i.session_id
    where s.user_id=actor and not s.live and i.kind='focus' group by s.id
  ), timed as (
    select *,sum(duration) over(order by started,id)::bigint as elapsed from focus
  ), weekly as (
    select habit_id,local_date-((extract(dow from local_date)::integer+
      case when settings->>'weekLocale'='ar-EG' then 1 else 0 end)%7) as first_day
    from olivepace.habit_checkins where user_id=actor
  ), linked_tasks as (
    select l.goal_id,bool_and((t.payload->>'done')::boolean) complete
    from olivepace.task_goals l join olivepace.tasks t on l.user_id=t.user_id and l.task_id=t.id
    where l.user_id=actor and (not coalesce((t.payload->>'archived')::boolean,false) or (t.payload->>'done')::boolean)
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
    from weekly w join olivepace.habits h on h.user_id=actor and h.id=w.habit_id
    group by w.habit_id,w.first_day,h.payload having count(*) >= (h.payload->>'target')::integer
  union all select 'milestone',id::text,50 from olivepace.milestones where user_id=actor and (payload->>'done')::boolean
  union all select 'goal',g.id::text,100 from olivepace.goals g
    left join stages s on s.goal_id=g.id left join linked_tasks t on t.goal_id=g.id
    where g.user_id=actor and coalesce(s.complete,t.complete,(g.payload->>'done')::boolean)
  union all select 'review',r.key,20 from jsonb_each_text(settings->'reviews') r
    where r.key ~ '^week-[0-9]{4}-[0-9]{2}-[0-9]{2}$' and btrim(r.value)<>'';
$$;

create function olivepace.reconcile_rewards() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid:=new.user_id; settings jsonb; earned bigint; prev bigint; item text; price integer;
begin
  select p.settings into strict settings from olivepace.preferences p where p.user_id=actor;
  with target as (select * from olivepace.credits(actor,settings)),
  prior as (
    select rule_key,source_key,sum(xp_delta) xp from olivepace.reward_events
    where user_id=actor and xp_delta<>0 group by rule_key,source_key
  )
  insert into olivepace.reward_events(user_id,rule_key,source_key,revision,xp_delta)
    select actor,rule_key,source_key,new.revision,coalesce(t.xp,0)-coalesce(p.xp,0)
    from target t full join prior p using(rule_key,source_key)
    where coalesce(t.xp,0)<>coalesce(p.xp,0);

  select (coalesce(sum(xp_delta),0)::bigint/500)*10,
    coalesce(sum(coin_delta) filter(where rule_key='level'),0)
    into earned,prev from olivepace.reward_events where user_id=actor;
  if earned<>prev then
    insert into olivepace.reward_events(user_id,rule_key,source_key,revision,coin_delta)
    values(actor,'level','total',new.revision,earned-prev);
  end if;

  -- Replacing a workspace reconciles its inventory too. Correcting a session never
  -- removes an owned item. Future purchases wait for a sufficient balance.
  with removed as (
    delete from olivepace.inventory where user_id=actor and not ((settings->'inventory') ? cosmetic)
    returning cosmetic,cost
  )
  insert into olivepace.reward_events(user_id,rule_key,source_key,revision,coin_delta)
    select actor,'cosmetic',cosmetic,new.revision,cost from removed;
  for item in select jsonb_array_elements_text(settings->'inventory') loop
    if exists(select 1 from olivepace.inventory where user_id=actor and cosmetic=item) then continue; end if;
    price:=case item when 'clay' then 10 when 'ocean' then 20 when 'gold' then 30 end;
    if price is null or price > earned-(select coalesce(sum(cost),0) from olivepace.inventory where user_id=actor)
      then raise exception 'Insufficient coins'; end if;
    insert into olivepace.inventory values(actor,item,price);
    insert into olivepace.reward_events(user_id,rule_key,source_key,revision,coin_delta)
      values(actor,'cosmetic',item,new.revision,-price);
  end loop;
  insert into olivepace.garden_state(user_id,companion,visibility,pot,revision)
    values(actor,settings->>'companion',settings->>'rewards',settings->>'pot',new.revision)
    on conflict(user_id) do update set companion=excluded.companion,visibility=excluded.visibility,
      pot=excluded.pot,revision=excluded.revision;
  return new;
end;
$$;

create trigger reconcile_rewards after update of revision on public.profiles
  for each row execute function olivepace.reconcile_rewards();
alter table olivepace.reward_events enable row level security;
alter table olivepace.inventory enable row level security;
alter table olivepace.garden_state enable row level security;
revoke all on olivepace.reward_events,olivepace.inventory,olivepace.garden_state from public,anon,authenticated;
revoke all on function olivepace.credits(uuid,jsonb),olivepace.reconcile_rewards() from public,anon,authenticated;
commit;
