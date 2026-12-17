
create table private.suijin_push_dev_config_v1 (singleton boolean primary key default true check(singleton), public_key text not null, secret_id uuid not null);
create table private.suijin_push_dev_sub_v1 (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique, p256dh text not null, auth_key text not null, enabled boolean not null default true,
 updated_at timestamptz not null default now(), last_test_at timestamptz
);
create table private.suijin_push_dev_log_v1 (
 id uuid primary key default gen_random_uuid(), sub_id uuid not null references private.suijin_push_dev_sub_v1(id) on delete cascade,
 race_key text not null, title text not null, body text not null, expires_at timestamptz not null,
 status text not null default 'queued' check(status in ('queued','claimed','accepted','failed','expired')),
 created_at timestamptz not null default now(), finished_at timestamptz, http_status int,
 unique(sub_id,race_key)
);
alter table private.suijin_push_dev_config_v1 enable row level security;
alter table private.suijin_push_dev_sub_v1 enable row level security;
alter table private.suijin_push_dev_log_v1 enable row level security;
revoke all on private.suijin_push_dev_config_v1,private.suijin_push_dev_sub_v1,private.suijin_push_dev_log_v1 from public,anon,authenticated,service_role;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'suijin_push_dev_cron_v1','Dedicated development push dispatcher token');
create function private.suijin_push_dev_admin_v1(p_action text,p_endpoint text default null,p_p256dh text default null,p_auth text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s private.suijin_push_dev_sub_v1%rowtype; k text; 
begin
 if u is null or not exists(select 1 from public.suijin_admins where user_id=u) then raise exception 'admin access required' using errcode='42501'; end if;
 select public_key into k from private.suijin_push_dev_config_v1 where singleton;
 if p_action='key' then return jsonb_build_object('public_key',k); end if;
 if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://([a-zA-Z0-9-]+[.])*push[.]apple[.]com/[^[:space:]#]+$' then raise exception 'unsupported push endpoint'; end if;
 if p_action='enable' then
  if k is null or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'invalid subscription'; end if;
  insert into private.suijin_push_dev_sub_v1(user_id,endpoint,p256dh,auth_key) values(u,p_endpoint,p_p256dh,p_auth)
  on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,enabled=true,updated_at=now() where suijin_push_dev_sub_v1.user_id=u;
  if not found then raise exception 'subscription owner mismatch'; end if;
 elsif p_action='disable' then
  update private.suijin_push_dev_sub_v1 set enabled=false,updated_at=now() where endpoint=p_endpoint and user_id=u;
 elsif p_action='test' then
  update private.suijin_push_dev_sub_v1 set last_test_at=now() where endpoint=p_endpoint and user_id=u and enabled and (last_test_at is null or last_test_at<now()-interval '1 minute') returning * into s;
  if not found then raise exception 'enable first or wait one minute'; end if;
  insert into private.suijin_push_dev_log_v1(sub_id,race_key,title,body,expires_at) values(s.id,'test:'||gen_random_uuid(),'SUIJIN WORKS｜開発版','通知テスト成功。200倍以上の条件通知を受け取れます。',now()+interval '2 minutes');
 elsif p_action<>'status' then raise exception 'invalid action'; end if;
 select * into s from private.suijin_push_dev_sub_v1 where endpoint=p_endpoint and user_id=u;
 return jsonb_build_object('enabled',coalesce(s.enabled,false),'public_key',k);
end $$;
create function public.suijin_push_dev_admin_v1(p_action text,p_endpoint text default null,p_p256dh text default null,p_auth text default null) returns jsonb
language sql set search_path='' as $$select private.suijin_push_dev_admin_v1(p_action,p_endpoint,p_p256dh,p_auth)$$;
create function private.suijin_push_dev_worker_v1(p_token text,p_public text,p_private text,p_id uuid,p_status int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare token text; k private.suijin_push_dev_config_v1%rowtype; jobs jsonb;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='suijin_push_dev_cron_v1';
 if token is null or p_token is distinct from token then raise exception 'denied' using errcode='42501'; end if;
 if p_id is not null then
  update private.suijin_push_dev_log_v1 set status=case when p_status between 200 and 299 then 'accepted' else 'failed' end,http_status=p_status,finished_at=now() where id=p_id and status='claimed';
  if p_status in (404,410) then update private.suijin_push_dev_sub_v1 s set enabled=false where s.id=(select sub_id from private.suijin_push_dev_log_v1 where id=p_id); end if;
  return '{}'::jsonb;
 end if;
 perform pg_advisory_xact_lock(624870021);
 select * into k from private.suijin_push_dev_config_v1 where singleton;
 if not found then
  if p_public is null or p_private is null then raise exception 'missing VAPID'; end if;
  insert into private.suijin_push_dev_config_v1(public_key,secret_id) values(p_public,vault.create_secret(p_private,'suijin_push_dev_vapid_v1','Development push signing key')) returning * into k;
 end if;
 update private.suijin_push_dev_log_v1 set status='expired',finished_at=now() where status in ('queued','claimed') and expires_at<=now();
 with taken as (
  select l.id from private.suijin_push_dev_log_v1 l join private.suijin_push_dev_sub_v1 s on s.id=l.sub_id join public.suijin_admins a on a.user_id=s.user_id
  where l.status='queued' and s.enabled and l.expires_at>now() order by l.created_at limit 25 for update of l skip locked
 ), changed as (
  update private.suijin_push_dev_log_v1 l set status='claimed' from taken where l.id=taken.id returning l.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key,'title',l.title,'body',l.body,'expires_at',l.expires_at,'tag',l.race_key)),'[]'::jsonb) into jobs
 from changed l join private.suijin_push_dev_sub_v1 s on s.id=l.sub_id;
 return jsonb_build_object('public_key',k.public_key,'private_key',(select decrypted_secret from vault.decrypted_secrets where id=k.secret_id),'jobs',jobs);
end $$;
create function public.suijin_push_dev_worker_v1(p_token text,p_public text default null,p_private text default null,p_id uuid default null,p_status int default null) returns jsonb
language sql set search_path='' as $$select private.suijin_push_dev_worker_v1(p_token,p_public,p_private,p_id,p_status)$$;
create function private.suijin_push_dev_tick_v1() returns void language plpgsql set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 if exists(select 1 from private.suijin_push_dev_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id where s.enabled) then
  insert into private.suijin_push_dev_log_v1(sub_id,race_key,title,body,expires_at)
  select s.id,concat((t at time zone 'Asia/Tokyo')::date,':',r->>'venue_code',':',r->>'race_no'),
   '勝負師の部屋｜200倍以上',r->>'venue_name'||' '|| (r->>'race_no')||'R ／ 締切 '||to_char((r->>'deadline_at')::timestamptz at time zone 'Asia/Tokyo','HH24:MI')||' ／ 最大 '||maxodds::text||'倍',
   (r->>'deadline_at')::timestamptz
  from jsonb_array_elements(private.suijin_shobushi_room_rollup_v1(t)->'races') r
  cross join lateral(select max((b->>'odds')::numeric) maxodds from jsonb_array_elements(r->'bets') b) b
  cross join private.suijin_push_dev_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id
  where s.enabled and maxodds>=200 and (r->>'deadline_at')::timestamptz>clock_timestamp()
  on conflict(sub_id,race_key) do nothing;
 end if;
 if not exists(select 1 from private.suijin_push_dev_config_v1)
 or exists(select 1 from private.suijin_push_dev_log_v1 l join private.suijin_push_dev_sub_v1 s on s.id=l.sub_id join public.suijin_admins a on a.user_id=s.user_id where l.status='queued' and l.expires_at>now() and s.enabled)
 then perform net.http_post(url:='https://czvszhezzeksfftlorbz.supabase.co/functions/v1/suijin-shobushi-push-dev-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_dev_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000); end if;
end $$;
revoke all on function private.suijin_push_dev_admin_v1(text,text,text,text),public.suijin_push_dev_admin_v1(text,text,text,text),private.suijin_push_dev_worker_v1(text,text,text,uuid,int),public.suijin_push_dev_worker_v1(text,text,text,uuid,int),private.suijin_push_dev_tick_v1() from public,anon,authenticated,service_role;
grant execute on function private.suijin_push_dev_admin_v1(text,text,text,text),public.suijin_push_dev_admin_v1(text,text,text,text) to authenticated;
grant execute on function private.suijin_push_dev_worker_v1(text,text,text,uuid,int),public.suijin_push_dev_worker_v1(text,text,text,uuid,int) to service_role;

select cron.schedule('suijin-shobushi-push-dev-v1','20 seconds','select private.suijin_push_dev_tick_v1()');
