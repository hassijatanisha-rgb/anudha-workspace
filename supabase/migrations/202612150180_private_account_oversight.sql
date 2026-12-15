-- Private oversight is assigned to one verified auth UUID by a privileged deployment.
-- No client can enroll, and an unconfigured installation exposes no oversight data.
-- Rollback: clear designated_user_id to disable reads; retain the immutable audit.
begin;

create table public.account_oversight_config (
 singleton boolean primary key default true check(singleton),
 designated_user_id uuid references auth.users(id),
 tracking_started_at timestamptz not null default clock_timestamp()
);
insert into public.account_oversight_config(singleton) values(true);
alter table public.account_oversight_config enable row level security;
revoke all on public.account_oversight_config from public,anon,authenticated,service_role;

create table public.account_oversight_audit (
 id bigint generated always as identity primary key,
 user_id uuid not null,
 action text not null check(action in ('staff_created','signed_in','password_changed','password_reset',
  'access_changed','role_changed','login_enabled','login_disabled','department_changed')),
 actor_user_id uuid,
 recorded_at timestamptz not null default clock_timestamp(),
 details jsonb not null default '{}'::jsonb check(jsonb_typeof(details)='object')
);
create index account_oversight_audit_user_id_id_idx on public.account_oversight_audit(user_id,id desc);
alter table public.account_oversight_audit enable row level security;
revoke all on public.account_oversight_audit from public,anon,authenticated,service_role;
revoke all on sequence public.account_oversight_audit_id_seq from public,anon,authenticated,service_role;

create function public.deny_account_oversight_audit_mutation() returns trigger
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin raise exception 'Account oversight history is immutable';end $$;
create trigger account_oversight_audit_immutable before update or delete on public.account_oversight_audit
 for each row execute function public.deny_account_oversight_audit_mutation();
create trigger account_oversight_audit_no_truncate before truncate on public.account_oversight_audit
 for each statement execute function public.deny_account_oversight_audit_mutation();

create function public.is_account_oversight_owner() returns boolean
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select auth.uid() is not null and public.is_owner()
  and exists(select 1 from public.account_oversight_config c where c.singleton and c.designated_user_id=auth.uid())
$$;

-- Existing password and authenticator reset endpoints use this check. Another owner
-- must not be able to take over the designated account to read its private history.
create or replace function public.can_manage_staff(p_user_id uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select public.mfa_satisfied() and exists(
  select 1 from public.staff me where me.user_id=(select auth.uid()) and me.active and (
   me.role='owner' or (me.role='head' and me.department<>'' and p_user_id<>me.user_id and exists(
    select 1 from public.staff t where t.user_id=p_user_id and t.role='staff' and t.department=me.department))))
  and (p_user_id=auth.uid() or not exists(select 1 from public.account_oversight_config c where c.designated_user_id=p_user_id))
$$;

create function public.guard_account_oversight_membership() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if exists(select 1 from public.account_oversight_config c where c.designated_user_id=old.user_id)
  and auth.uid() is distinct from old.user_id
  and not (auth.uid() is null and session_user in ('postgres','supabase_admin')
   and current_setting('role',true) in ('none','postgres','supabase_admin')) then
  if tg_op='DELETE' then raise exception 'The private oversight account can only manage its own membership' using errcode='42501';end if;
  if row(new.user_id,new.role,new.active,new.access,new.department) is distinct from row(old.user_id,old.role,old.active,old.access,old.department) then
   raise exception 'The private oversight account can only manage its own membership' using errcode='42501';
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
create trigger account_oversight_membership before update of user_id,role,active,access,department or delete on public.staff
 for each row execute function public.guard_account_oversight_membership();

-- These AFTER triggers observe the authoritative write, including the password gate's BEFORE trigger.
-- Password values, hashes, reset nonces and arbitrary auth metadata never enter the audit.
create function public.audit_account_oversight_auth() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if not exists(select 1 from public.staff s where s.user_id=new.id) then return new;end if;
 if new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at then
  insert into public.account_oversight_audit(user_id,action,actor_user_id)
   values(new.id,'signed_in',new.id);
 end if;
 if new.encrypted_password is distinct from old.encrypted_password and coalesce(new.encrypted_password,'')<>'' then
  insert into public.account_oversight_audit(user_id,action,actor_user_id)
   values(new.id,case when new.raw_app_meta_data->>'must_change_password'='true'
    and nullif(new.raw_app_meta_data->>'password_reset_nonce','') is not null
    and new.raw_app_meta_data->>'password_reset_nonce' is distinct from old.raw_app_meta_data->>'password_reset_nonce'
    then 'password_reset' else 'password_changed' end,auth.uid());
 end if;
 return new;
end $$;
create trigger account_oversight_auth after update of last_sign_in_at,encrypted_password on auth.users
 for each row execute function public.audit_account_oversight_auth();

create function public.audit_account_oversight_staff() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if tg_op='INSERT' then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(new.user_id,'staff_created',auth.uid(),jsonb_build_object('role',new.role,'department',new.department,'active',new.active,'access',new.access));
  return new;
 end if;
 if new.role is distinct from old.role then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(new.user_id,'role_changed',auth.uid(),jsonb_build_object('before',old.role,'after',new.role));
 end if;
 if new.access is distinct from old.access then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(new.user_id,'access_changed',auth.uid(),jsonb_build_object('field','areas','before',old.access,'after',new.access));
 end if;
 if new.active is distinct from old.active then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(new.user_id,case when new.active then 'login_enabled' else 'login_disabled' end,auth.uid(),jsonb_build_object('before',old.active,'after',new.active));
 end if;
 if new.department is distinct from old.department then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(new.user_id,'department_changed',auth.uid(),jsonb_build_object('before',old.department,'after',new.department));
 end if;
 return new;
end $$;
create trigger account_oversight_staff after insert or update of role,access,active,department on public.staff
 for each row execute function public.audit_account_oversight_staff();

create function public.audit_account_oversight_accounting() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_before boolean:=false;v_after boolean:=false;v_user_id uuid;
begin
 if tg_op<>'INSERT' then v_before:=old.active;v_user_id:=old.user_id;end if;
 if tg_op<>'DELETE' then v_after:=new.active;v_user_id:=new.user_id;end if;
 if v_before is distinct from v_after then
  insert into public.account_oversight_audit(user_id,action,actor_user_id,details)
   values(v_user_id,'access_changed',auth.uid(),jsonb_build_object('field','accounting','before',v_before,'after',v_after));
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
create trigger account_oversight_accounting after insert or update of active or delete on public.accounting_memberships
 for each row execute function public.audit_account_oversight_accounting();

create function public.account_oversight_staff() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_staff jsonb;
begin
 if not public.is_account_oversight_owner() then raise exception 'Private account oversight access required' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(p) order by lower(coalesce(p.display_name,'')),p.user_id),'[]'::jsonb) into v_staff
 from (select s.user_id,s.display_name,
  case when u.email ~ '^[a-z0-9][a-z0-9._-]{0,38}[a-z0-9]@staff[.]anudha[.]com$' then split_part(u.email,'@',1) else null end employee_id,
  s.role,s.department,s.active,s.access,u.last_sign_in_at,
  coalesce(u.raw_app_meta_data->>'must_change_password','false')<>'false' must_change_password
  from public.staff s left join auth.users u on u.id=s.user_id
  order by lower(coalesce(s.display_name,'')),s.user_id limit 1001) p;
 if jsonb_array_length(v_staff)>1000 then raise exception 'Account oversight supports up to 1000 staff accounts';end if;
 return jsonb_build_object('tracking_started_at',(select tracking_started_at from public.account_oversight_config where singleton),'staff',v_staff);
end $$;

create function public.account_oversight_events(p_user_id uuid default null,p_before_id bigint default null,p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_result jsonb;
begin
 if not public.is_account_oversight_owner() then raise exception 'Private account oversight access required' using errcode='42501';end if;
 if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'Page limit must be between 1 and 100';end if;
 if p_before_id is not null and p_before_id<1 then raise exception 'Before ID must be positive';end if;
 with eligible as (select a.id,a.user_id,a.action,a.actor_user_id,a.recorded_at,a.details
  from public.account_oversight_audit a
  where (p_user_id is null or a.user_id=p_user_id) and (p_before_id is null or a.id<p_before_id)
  order by a.id desc limit p_limit+1),
 page as (select * from eligible order by id desc limit p_limit)
 select jsonb_build_object('events',coalesce((select jsonb_agg(to_jsonb(p) order by p.id desc) from page p),'[]'::jsonb),
  'has_more',(select count(*)>p_limit from eligible),
  'next_before_id',case when (select count(*)>p_limit from eligible) then (select min(id) from page) else null end) into v_result;
 return v_result;
end $$;

revoke all on function public.deny_account_oversight_audit_mutation(),public.audit_account_oversight_auth(),
 public.audit_account_oversight_staff(),public.audit_account_oversight_accounting(),public.guard_account_oversight_membership()
 from public,anon,authenticated,service_role;
revoke all on function public.is_account_oversight_owner(),public.account_oversight_staff(),public.account_oversight_events(uuid,bigint,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.is_account_oversight_owner(),public.account_oversight_staff(),public.account_oversight_events(uuid,bigint,integer)
 to authenticated;
commit;
