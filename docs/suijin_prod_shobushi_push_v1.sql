create table private.suijin_push_prod_config_v1(singleton boolean primary key default true check(singleton),public_key text not null,secret_id uuid not null);
create table private.suijin_push_prod_sub_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,endpoint text unique not null,p256dh text not null,auth_key text not null,enabled boolean not null default true,updated_at timestamptz not null default now(),last_test_at timestamptz);
create table private.suijin_push_prod_log_v1(id uuid primary key default gen_random_uuid(),sub_id uuid not null references private.suijin_push_prod_sub_v1(id) on delete cascade,race_key text not null,title text not null,body text not null,expires_at timestamptz not null,status text not null default 'queued' check(status in ('queued','claimed','accepted','failed','expired')),created_at timestamptz not null default now(),finished_at timestamptz,http_status integer,max_odds numeric,unique(sub_id,race_key));
create table private.suijin_push_prod_preferences_v1(user_id uuid primary key references auth.users(id) on delete cascade,min_odds integer not null default 200 check(min_odds between 1 and 99999),updated_at timestamptz not null default now());
alter table private.suijin_push_prod_config_v1 enable row level security; revoke all on private.suijin_push_prod_config_v1 from public,anon,authenticated;
alter table private.suijin_push_prod_sub_v1 enable row level security; revoke all on private.suijin_push_prod_sub_v1 from public,anon,authenticated;
alter table private.suijin_push_prod_log_v1 enable row level security; revoke all on private.suijin_push_prod_log_v1 from public,anon,authenticated;
alter table private.suijin_push_prod_preferences_v1 enable row level security; revoke all on private.suijin_push_prod_preferences_v1 from public,anon,authenticated;
create index suijin_push_prod_log_queue_idx on private.suijin_push_prod_log_v1(created_at) where status='queued';
create index suijin_push_prod_sub_user_idx on private.suijin_push_prod_sub_v1(user_id);

CREATE OR REPLACE FUNCTION private.suijin_push_prod_admin_v1(p_action text, p_endpoint text DEFAULT NULL::text, p_p256dh text DEFAULT NULL::text, p_auth text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); s private.suijin_push_prod_sub_v1%rowtype; k text; 
begin
 if u is null or not exists(select 1 from public.suijin_admins where user_id=u) then raise exception 'admin access required' using errcode='42501'; end if;
 select public_key into k from private.suijin_push_prod_config_v1 where singleton;
 if p_action='key' then return jsonb_build_object('public_key',k); end if;
 if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://([a-zA-Z0-9-]+[.])*push[.]apple[.]com/[^[:space:]#]+$' then raise exception 'unsupported push endpoint'; end if;
 if p_action='enable' then
  if k is null or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'invalid subscription'; end if;
  insert into private.suijin_push_prod_sub_v1(user_id,endpoint,p256dh,auth_key) values(u,p_endpoint,p_p256dh,p_auth)
  on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,enabled=true,updated_at=now() where suijin_push_prod_sub_v1.user_id=u;
  if not found then raise exception 'subscription owner mismatch'; end if;
 elsif p_action='disable' then
  update private.suijin_push_prod_sub_v1 set enabled=false,updated_at=now() where endpoint=p_endpoint and user_id=u;
 elsif p_action='test' then
  update private.suijin_push_prod_sub_v1 set last_test_at=now() where endpoint=p_endpoint and user_id=u and enabled and (last_test_at is null or last_test_at<now()-interval '1 minute') returning * into s;
  if not found then raise exception 'enable first or wait one minute'; end if;
  insert into private.suijin_push_prod_log_v1(sub_id,race_key,title,body,expires_at) values(s.id,'test:'||gen_random_uuid(),'SUIJIN WORKS｜本番版','通知テスト成功。設定した基準オッズの条件通知を受け取れます。',now()+interval '2 minutes');
 elsif p_action<>'status' then raise exception 'invalid action'; end if;
 select * into s from private.suijin_push_prod_sub_v1 where endpoint=p_endpoint and user_id=u;
 return jsonb_build_object('enabled',coalesce(s.enabled,false),'public_key',k);
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_push_prod_threshold_v1(p_min_odds integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); threshold integer;
begin
 if u is null or not exists(select 1 from public.suijin_admins where user_id=u) then raise exception 'admin access required' using errcode='42501'; end if;
 if p_min_odds is not null then
  if p_min_odds not between 1 and 99999 then raise exception 'invalid threshold' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(624870021);
  insert into private.suijin_push_prod_preferences_v1(user_id,min_odds) values(u,p_min_odds)
  on conflict(user_id) do update set min_odds=excluded.min_odds,updated_at=now();
  update private.suijin_push_prod_log_v1 l set status='expired',finished_at=now()
  from private.suijin_push_prod_sub_v1 s where s.id=l.sub_id and s.user_id=u and l.status='queued'
  and l.race_key not like 'test:%' and (l.max_odds is null or l.max_odds<p_min_odds);
  update private.suijin_push_prod_log_v1 l set title='勝負師の部屋｜'||p_min_odds::text||'倍以上' from private.suijin_push_prod_sub_v1 s where s.id=l.sub_id and s.user_id=u and l.status='queued' and l.race_key not like 'test:%' and l.max_odds>=p_min_odds;
 end if;
 select min_odds into threshold from private.suijin_push_prod_preferences_v1 where user_id=u;
 return jsonb_build_object('min_odds',coalesce(threshold,200));
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_push_prod_worker_v1(p_token text, p_public text, p_private text, p_id uuid, p_status integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare token text; k private.suijin_push_prod_config_v1%rowtype; jobs jsonb;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='suijin_push_prod_cron_v1';
 if token is null or p_token is distinct from token then raise exception 'denied' using errcode='42501'; end if;
 if p_id is not null then
  update private.suijin_push_prod_log_v1 set status=case when p_status between 200 and 299 then 'accepted' else 'failed' end,http_status=p_status,finished_at=now() where id=p_id and status='claimed';
  if p_status in (404,410) then update private.suijin_push_prod_sub_v1 s set enabled=false where s.id=(select sub_id from private.suijin_push_prod_log_v1 where id=p_id); end if;
  return '{}'::jsonb;
 end if;
 perform pg_advisory_xact_lock(624870021);
 select * into k from private.suijin_push_prod_config_v1 where singleton;
 if not found then
  if p_public is null or p_private is null then raise exception 'missing VAPID'; end if;
  insert into private.suijin_push_prod_config_v1(public_key,secret_id) values(p_public,vault.create_secret(p_private,'suijin_push_prod_vapid_v1','Production push signing key')) returning * into k;
 end if;
 update private.suijin_push_prod_log_v1 set status='expired',finished_at=now() where status in ('queued','claimed') and expires_at<=now();
 with taken as (
  select l.id from private.suijin_push_prod_log_v1 l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id join public.suijin_admins a on a.user_id=s.user_id
  where l.status='queued' and s.enabled and l.expires_at>now() order by l.created_at limit 25 for update of l skip locked
 ), changed as (
  update private.suijin_push_prod_log_v1 l set status='claimed' from taken where l.id=taken.id returning l.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key,'title',l.title,'body',l.body,'expires_at',l.expires_at,'tag',l.race_key)),'[]'::jsonb) into jobs
 from changed l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id;
 return jsonb_build_object('public_key',k.public_key,'private_key',(select decrypted_secret from vault.decrypted_secrets where id=k.secret_id),'jobs',jobs);
end $function$
;
CREATE OR REPLACE FUNCTION public.suijin_push_prod_admin_v1(p_action text, p_endpoint text DEFAULT NULL::text, p_p256dh text DEFAULT NULL::text, p_auth text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.suijin_push_prod_admin_v1(p_action,p_endpoint,p_p256dh,p_auth)$function$
;
CREATE OR REPLACE FUNCTION public.suijin_push_prod_threshold_v1(p_min_odds integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.suijin_push_prod_threshold_v1(p_min_odds) $function$
;
CREATE OR REPLACE FUNCTION public.suijin_push_prod_worker_v1(p_token text, p_public text DEFAULT NULL::text, p_private text DEFAULT NULL::text, p_id uuid DEFAULT NULL::uuid, p_status integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.suijin_push_prod_worker_v1(p_token,p_public,p_private,p_id,p_status)$function$
;
create function private.suijin_push_prod_read_v1() returns jsonb language plpgsql set search_path='' as $$
declare token text; response extensions.http_response; parsed jsonb;
begin
 select decrypted_secret into strict token from vault.decrypted_secrets where name='suijin_common_results_read_token';
 if token is null or length(token)<>64 then raise exception 'common provider configuration unavailable'; end if;
 response:=extensions.http(('POST','https://czvszhezzeksfftlorbz.supabase.co/functions/v1/suijin-shobushi-push-provider-v1',array[extensions.http_header('x-common-read-token',token)],'application/json',jsonb_build_object('category','shobushi_push')::text)::extensions.http_request);
 if response.status<>200 then raise exception 'common push provider unavailable' using errcode='08006'; end if;
 parsed:=response.content::jsonb->'rows';
 if jsonb_typeof(parsed) is distinct from 'object' or jsonb_typeof(parsed->'races') is distinct from 'array' or jsonb_typeof(parsed->'server_at') is distinct from 'string' then raise exception 'invalid provider response'; end if;
 return parsed;
end $$;
CREATE OR REPLACE FUNCTION private.suijin_push_prod_tick_v1()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(624870021);
 if exists(select 1 from private.suijin_push_prod_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id where s.enabled) then
  insert into private.suijin_push_prod_log_v1(sub_id,race_key,title,body,expires_at,max_odds)
  select s.id,concat((t at time zone 'Asia/Tokyo')::date,':',r->>'venue_code',':',r->>'race_no'),
   '勝負師の部屋｜'||coalesce(pref.min_odds,200)::text||'倍以上',r->>'venue_name'||' '|| (r->>'race_no')||'R ／ 締切 '||to_char((r->>'deadline_at')::timestamptz at time zone 'Asia/Tokyo','HH24:MI')||' ／ 最大 '||maxodds::text||'倍',
   (r->>'deadline_at')::timestamptz,maxodds
  from jsonb_array_elements(private.suijin_push_prod_read_v1()->'races') r
  cross join lateral(select max((b->>'odds')::numeric) maxodds from jsonb_array_elements(r->'bets') b) b
  cross join private.suijin_push_prod_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id
  left join private.suijin_push_prod_preferences_v1 pref on pref.user_id=s.user_id
  where s.enabled and maxodds>=coalesce(pref.min_odds,200) and (r->>'deadline_at')::timestamptz>clock_timestamp() and (r->>'deadline_at')::timestamptz<=clock_timestamp()+interval '5 minutes' and (r->>'captured_at')::timestamptz>=clock_timestamp()-interval '3 minutes'
  on conflict(sub_id,race_key) do update set title=excluded.title,body=excluded.body,expires_at=excluded.expires_at,max_odds=excluded.max_odds,status='queued',finished_at=null
  where suijin_push_prod_log_v1.status='expired' and suijin_push_prod_log_v1.expires_at>now();
 end if;
 if not exists(select 1 from private.suijin_push_prod_config_v1)
 or exists(select 1 from private.suijin_push_prod_log_v1 l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id join public.suijin_admins a on a.user_id=s.user_id where l.status='queued' and l.expires_at>now() and s.enabled)
 then perform net.http_post(url:='https://lampwxgrkrxjszmeodls.supabase.co/functions/v1/suijin-shobushi-push-prod-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_prod_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000); end if;
end $function$
;
revoke all on function private.suijin_push_prod_admin_v1(text,text,text,text),public.suijin_push_prod_admin_v1(text,text,text,text) from public,anon,authenticated,service_role; grant execute on function private.suijin_push_prod_admin_v1(text,text,text,text),public.suijin_push_prod_admin_v1(text,text,text,text) to authenticated;
revoke all on function private.suijin_push_prod_threshold_v1(integer),public.suijin_push_prod_threshold_v1(integer) from public,anon,authenticated,service_role; grant execute on function private.suijin_push_prod_threshold_v1(integer),public.suijin_push_prod_threshold_v1(integer) to authenticated;
revoke all on function private.suijin_push_prod_worker_v1(text,text,text,uuid,integer),public.suijin_push_prod_worker_v1(text,text,text,uuid,integer) from public,anon,authenticated,service_role; grant execute on function private.suijin_push_prod_worker_v1(text,text,text,uuid,integer),public.suijin_push_prod_worker_v1(text,text,text,uuid,integer) to service_role;
revoke all on function private.suijin_push_prod_tick_v1(),private.suijin_push_prod_read_v1() from public,anon,authenticated,service_role;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'suijin_push_prod_cron_v1','Production push worker authentication') is not null;

select cron.schedule('suijin-shobushi-push-prod-v1','20 seconds','select private.suijin_push_prod_tick_v1()');
