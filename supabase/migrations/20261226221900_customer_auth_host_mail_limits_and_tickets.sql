begin;
create table if not exists public.customer_auth_mail_limits (
  scope text not null,
  window_start timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (scope, window_start)
);
alter table public.customer_auth_mail_limits enable row level security;
revoke all on public.customer_auth_mail_limits from public, anon, authenticated;
grant select, insert, update, delete on public.customer_auth_mail_limits to service_role;
create or replace function public.claim_customer_auth_mail_slot(p_email_key text,p_ip_key text)
returns boolean
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_hour timestamptz := date_trunc('hour', now());
  v_day timestamptz := date_trunc('day', now());
  v_email text;
  v_ip text;
  v_count integer;
begin
  if p_email_key is null or p_email_key !~ '^[a-f0-9]{64}$' or
     (p_ip_key is not null and p_ip_key !~ '^[a-f0-9]{64}$') then
    return false;
  end if;
  v_email := 'email:' || p_email_key;
  v_ip := case when p_ip_key is null then null else 'ip:' || p_ip_key end;
  -- Serialize the short quota claim, not the network/email send.
  perform pg_advisory_xact_lock(714025991);
  if coalesce((select attempts from public.customer_auth_mail_limits where scope=v_email and window_start=v_hour),0) >= 3
    or (v_ip is not null and coalesce((select attempts from public.customer_auth_mail_limits where scope=v_ip and window_start=v_hour),0) >= 12)
    or coalesce((select attempts from public.customer_auth_mail_limits where scope='global:hour' and window_start=v_hour),0) >= 30
    or coalesce((select attempts from public.customer_auth_mail_limits where scope='global:day' and window_start=v_day),0) >= 120 then
      return false;
  end if;
  insert into public.customer_auth_mail_limits as limits(scope,window_start,attempts)
  values (v_email,v_hour,1),('global:hour',v_hour,1),('global:day',v_day,1)
  on conflict (scope,window_start) do update set attempts = limits.attempts + 1;
  if v_ip is not null then
    insert into public.customer_auth_mail_limits as limits(scope,window_start,attempts) values(v_ip,v_hour,1)
    on conflict (scope,window_start) do update set attempts = limits.attempts + 1;
  end if;
  delete from public.customer_auth_mail_limits where window_start < now() - interval '48 hours';
  delete from public.customer_auth_mail_tickets where expires_at <= now();
  return true;
end;
$$;
revoke all on function public.claim_customer_auth_mail_slot(text,text) from public, anon, authenticated;
grant execute on function public.claim_customer_auth_mail_slot(text,text) to service_role;

create table if not exists public.customer_auth_mail_tickets (
  ticket_hash text primary key check(ticket_hash ~ '^[a-f0-9]{64}$'),
  payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);
alter table public.customer_auth_mail_tickets enable row level security;
revoke all on public.customer_auth_mail_tickets from public, anon, authenticated;
grant select, insert, delete on public.customer_auth_mail_tickets to service_role;
create or replace function public.claim_customer_auth_mail_ticket(p_ticket_hash text,p_payload_hash text)
returns boolean language plpgsql security invoker
set search_path=pg_catalog, public
as $$
declare n integer;
begin
  if p_ticket_hash is null or p_ticket_hash !~ '^[a-f0-9]{64}$' or
     p_payload_hash is null or p_payload_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from public.customer_auth_mail_tickets
  where ticket_hash=p_ticket_hash and payload_hash=p_payload_hash and expires_at>now();
  get diagnostics n=row_count;
  return n=1;
end;
$$;
revoke all on function public.claim_customer_auth_mail_ticket(text,text) from public, anon, authenticated;
grant execute on function public.claim_customer_auth_mail_ticket(text,text) to service_role;
commit;