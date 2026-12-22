-- Owner provisioning and business-scoped staff invitations.
begin;
create table if not exists public.business_invitations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 email text not null, role text not null check(role in ('manager','staff')),
 invite_token text not null unique,
 status text not null default 'pending' check(status in ('pending','accepted','revoked','expired')),
 invited_by uuid not null references auth.users(id), accepted_by uuid references auth.users(id),
 expires_at timestamptz not null default now()+interval '7 days',
 created_at timestamptz not null default now(), accepted_at timestamptz
);
create index if not exists business_invitations_business_idx on public.business_invitations(business_id,created_at desc);
alter table public.business_invitations enable row level security;
drop policy if exists invitations_manager_read on public.business_invitations;
create policy invitations_manager_read on public.business_invitations for select to authenticated using(private.is_business_manager(business_id));

create or replace function public.create_business_invitation(p_business_id uuid,p_email text,p_role text default 'staff')
returns text language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare v_token text;
begin
 if auth.uid() is null or not private.is_business_manager(p_business_id) then raise exception 'Business owner or manager permission required'; end if;
 if p_role not in ('manager','staff') then raise exception 'Invitation role must be manager or staff'; end if;
 if p_email is null or length(btrim(p_email))<5 or btrim(p_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
 v_token:=gen_random_uuid()::text||'-'||gen_random_uuid()::text;
 insert into public.business_invitations(business_id,email,role,invite_token,invited_by) values(p_business_id,lower(btrim(p_email)),p_role,v_token,auth.uid());
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,metadata) values(p_business_id,auth.uid(),'staff.invited','business_membership',jsonb_build_object('email',lower(btrim(p_email)),'role',p_role));
 return v_token;
end; $$;
revoke all on function public.create_business_invitation(uuid,text,text) from public,anon;
grant execute on function public.create_business_invitation(uuid,text,text) to authenticated;

create or replace function public.accept_business_invitation(p_token text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare v_invite public.business_invitations%rowtype; v_email text;
begin
 if auth.uid() is null then raise exception 'Sign in before accepting an invitation'; end if;
 v_email:=lower(coalesce(auth.jwt()->>'email',''));
 select * into v_invite from public.business_invitations where invite_token=p_token and status='pending' and expires_at>now() for update;
 if not found then raise exception 'Invitation is invalid, expired, or already used'; end if;
 if v_email='' or v_email<>lower(v_invite.email) then raise exception 'Sign in with the email address that received this invitation'; end if;
 insert into public.business_memberships(business_id,user_id,role,status) values(v_invite.business_id,auth.uid(),v_invite.role,'active')
 on conflict(business_id,user_id) do update set role=excluded.role,status='active';
 perform set_config('app.business_switch','true',true);
 update public.profiles set business_id=v_invite.business_id,status=case when status is null or status='pending' then 'active' else status end,
 role=case when role is null or role='pending' then case when v_invite.role='manager' then 'manager' else 'waiter' end else role end where id=auth.uid();
 update public.business_invitations set status='accepted',accepted_by=auth.uid(),accepted_at=now() where id=v_invite.id;
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id) values(v_invite.business_id,auth.uid(),'staff.invitation.accepted','business_membership',v_invite.id::text);
 return v_invite.business_id;
end; $$;
revoke all on function public.accept_business_invitation(text) from public,anon;
grant execute on function public.accept_business_invitation(text) to authenticated;

create or replace function public.create_business_for_current_user(p_name text,p_slug text,p_contact_email text default null,p_contact_phone text default null,p_billing_interval text default 'monthly')
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_user_id uuid:=auth.uid(); v_business_id uuid; v_name text:=btrim(p_name); v_slug text:=lower(btrim(p_slug));
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if v_name is null or length(v_name) not between 2 and 100 then raise exception 'Business name must be between 2 and 100 characters'; end if;
 if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug)>48 then raise exception 'Choose a URL slug using lowercase letters, numbers and hyphens'; end if;
 if p_billing_interval not in ('monthly','yearly') then raise exception 'Billing interval must be monthly or yearly'; end if;
 insert into public.businesses(name,slug,contact_email,contact_phone,status,subscription_plan,billing_interval,subscription_status,subscription_started_at,trial_ends_at)
 values(v_name,v_slug,nullif(btrim(p_contact_email),''),nullif(btrim(p_contact_phone),''),'active','starter',p_billing_interval,'trial',now(),now()+interval '14 days') returning id into v_business_id;
 insert into public.business_memberships(business_id,user_id,role,status) values(v_business_id,v_user_id,'owner','active');
 insert into public.business_subscriptions(business_id,plan,billing_interval,status,amount_minor,currency,current_period_start,current_period_end) values(v_business_id,'starter',p_billing_interval,'trial',0,'RWF',now(),now()+interval '14 days');
 perform set_config('app.business_switch','true',true);
 update public.profiles set business_id=v_business_id,role=case when role is null or role='pending' then 'admin' else role end,status='active' where id=v_user_id;
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,metadata) values(v_business_id,v_user_id,'business.created','business',jsonb_build_object('slug',v_slug,'billing_interval',p_billing_interval));
 return v_business_id;
end; $$;
revoke all on function public.create_business_for_current_user(text,text,text,text,text) from public,anon;
grant execute on function public.create_business_for_current_user(text,text,text,text,text) to authenticated;
commit;
