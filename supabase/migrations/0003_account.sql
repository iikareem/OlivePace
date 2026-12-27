begin;

-- Auth.uid is always the actor. A stale tab cannot delete a different account.
create function public.olive_delete_account(p_owner uuid,p_confirmation text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or actor is distinct from p_owner or p_confirmation is distinct from 'OlivePace'
    then raise exception 'Confirmation required'; end if;
  delete from auth.users where id=actor and email_confirmed_at is not null;
  return found;
end;
$$;

revoke all on function public.olive_delete_account(uuid,text) from public,anon,authenticated;
grant execute on function public.olive_delete_account(uuid,text) to authenticated;
commit;
