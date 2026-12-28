begin;

-- Installed clients strictly validate the original JSON record. Keep the new
-- preference outside it so an older client can still read and edit a workspace.
alter table olivepace.preferences
  add column floating_display text check (floating_display in ('minimal','compact','expanded'));

create function public.olive_read_v2(
  p_since bigint default null, p_owner uuid default null,
  p_device uuid default null, p_alerts boolean default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); snapshot jsonb; display_mode text;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  -- The existing read holds a shared lock on the profile revision.
  snapshot := public.olive_read(p_since,actor,p_device,p_alerts);
  if jsonb_typeof(snapshot->'record') = 'object' then
    select floating_display into display_mode from olivepace.preferences where user_id = actor;
    if display_mode is not null then
      snapshot := jsonb_set(snapshot,'{record,floatingDisplay}',to_jsonb(display_mode));
    end if;
  end if;
  return snapshot;
end;
$$;

create function public.olive_commit_v2(
  p_owner uuid, p_revision bigint, p_operation uuid, p_record jsonb, p_fields text[] default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); receipt jsonb;
begin
  if actor is null or p_owner is distinct from actor then raise exception 'Account mismatch'; end if;
  if p_fields is not null and p_record ? 'floatingDisplay'
      and not (p_fields @> array['floatingDisplay']) then raise exception 'Invalid patch'; end if;

  -- One revision, operation ID and transaction for the preference and timer.
  -- The original RPC checks ownership, conflicts, rewards and session history.
  receipt := public.olive_commit(actor,p_revision,p_operation,
    p_record - 'floatingDisplay',array_remove(p_fields,'floatingDisplay'));
  if receipt->>'status' = 'ok' and (p_fields is null or p_fields @> array['floatingDisplay']) then
    update olivepace.preferences set floating_display = p_record->>'floatingDisplay'
      where user_id = actor and floating_display is distinct from (p_record->>'floatingDisplay');
  end if;
  return receipt;
end;
$$;

revoke all on function public.olive_read_v2(bigint,uuid,uuid,boolean),
  public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.olive_read_v2(bigint,uuid,uuid,boolean),
  public.olive_commit_v2(uuid,bigint,uuid,jsonb,text[]) to authenticated;

commit;
