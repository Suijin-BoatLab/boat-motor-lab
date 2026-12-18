create table private.suijin_push_dev_preferences_v1 (
 user_id uuid primary key references auth.users(id) on delete cascade,
 min_odds integer not null default 200 check(min_odds between 1 and 99999),
 updated_at timestamptz not null default now()
);
alter table private.suijin_push_dev_preferences_v1 enable row level security;
revoke all on private.suijin_push_dev_preferences_v1 from public,anon,authenticated;
alter table private.suijin_push_dev_log_v1 add column max_odds numeric;
create function private.suijin_push_dev_threshold_v1(p_min_odds integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); threshold integer;
begin
 if u is null or not exists(select 1 from public.suijin_admins where user_id=u) then raise exception 'admin access required' using errcode='42501'; end if;
 if p_min_odds is not null then
  if p_min_odds not between 1 and 99999 then raise exception 'invalid threshold' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(624870021);
  insert into private.suijin_push_dev_preferences_v1(user_id,min_odds) values(u,p_min_odds)
  on conflict(user_id) do update set min_odds=excluded.min_odds,updated_at=now();
  update private.suijin_push_dev_log_v1 l set status='expired',finished_at=now()
  from private.suijin_push_dev_sub_v1 s where s.id=l.sub_id and s.user_id=u and l.status='queued'
  and l.race_key not like 'test:%' and (l.max_odds is null or l.max_odds<p_min_odds);
  update private.suijin_push_dev_log_v1 l set title='勝負師の部屋｜'||p_min_odds::text||'倍以上' from private.suijin_push_dev_sub_v1 s where s.id=l.sub_id and s.user_id=u and l.status='queued' and l.race_key not like 'test:%' and l.max_odds>=p_min_odds;
 end if;
 select min_odds into threshold from private.suijin_push_dev_preferences_v1 where user_id=u;
 return jsonb_build_object('min_odds',coalesce(threshold,200));
end $$;
create function public.suijin_push_dev_threshold_v1(p_min_odds integer default null)
returns jsonb language sql set search_path='' as $$ select private.suijin_push_dev_threshold_v1(p_min_odds) $$;
revoke all on function private.suijin_push_dev_threshold_v1(integer),public.suijin_push_dev_threshold_v1(integer) from public,anon,authenticated;
grant execute on function private.suijin_push_dev_threshold_v1(integer),public.suijin_push_dev_threshold_v1(integer) to authenticated;
CREATE OR REPLACE FUNCTION private.suijin_push_dev_rollup_v2(p_asof timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with admin as (select user_id a from public.suijin_admins order by created_at,user_id limit 1),
window_races as materialized (
 select s.race_date,s.venue_code,s.race_no,s.deadline_at
 from public.shared_odds_race_schedule s
 where s.race_date=(p_asof at time zone 'Asia/Tokyo')::date and s.deadline_at>p_asof and s.deadline_at<=p_asof+interval '5 minutes'
),
snapshots as materialized (
 select w.*,o.captured_at,o.payload
 from window_races w
 cross join lateral (select h.captured_at,h.payload from public.shared_odds_history h
 where h.race_date=w.race_date and h.venue_code=w.venue_code and h.race_no=w.race_no
 and h.captured_at<=p_asof and h.captured_at>=p_asof-interval '3 minutes'
 and h.captured_at<w.deadline_at order by h.captured_at desc,h.id desc limit 1) o
),
predictions as (
 select s.*,p.venue_name,p.created_at,p.bet_combinations,
 case when p.engine_version='standard_post_exhibition_v1' then '展示後' else '事前' end stage
 from snapshots s cross join admin join public.race_prediction_trials p on p.user_id=admin.a and p.race_date=s.race_date and p.venue_code=s.venue_code and p.race_no=s.race_no
 where p.engine_version in ('standard_v1','standard_pre_exhibition_v1','standard_post_exhibition_v1') and p.created_at<=s.captured_at and p.created_at<s.deadline_at
 and p.result_status is distinct from 'cancelled'
 and not exists(select 1 from public.race_payout_results r where r.user_id=admin.a and r.race_date=s.race_date and r.venue_code=s.venue_code and r.race_no=s.race_no and r.result_status='fetched' and r.fetched_at<=p_asof)
),
latest_stage as (select distinct on (venue_code,race_no,stage) * from predictions order by venue_code,race_no,stage,created_at desc),
expanded as (
 select p.venue_code,p.venue_name,p.race_no,p.deadline_at,p.captured_at,p.stage,b.combo,
 case when o.raw ~ '^[0-9]+([.][0-9]+)?$' then o.raw::numeric end odds
 from latest_stage p
 cross join lateral (select regexp_replace(v,'[^1-6]','','g') combo from unnest(p.bet_combinations) v) b
 cross join lateral (select p.payload #>> array['odds','trifecta',substr(b.combo,1,1),substr(b.combo,2,1),substr(b.combo,3,1)] raw) o
 where b.combo ~ '^[1-6]{3}$' and substr(b.combo,1,1)<>substr(b.combo,2,1) and substr(b.combo,1,1)<>substr(b.combo,3,1) and substr(b.combo,2,1)<>substr(b.combo,3,1)
),
bets as (select venue_code,max(venue_name) venue_name,race_no,deadline_at,captured_at,combo,max(odds) odds,array_agg(distinct stage order by stage) stages from expanded where odds>=1 group by venue_code,race_no,deadline_at,captured_at,combo),
races as (select venue_code,max(venue_name) venue_name,race_no,deadline_at,captured_at,jsonb_agg(jsonb_build_object('combo',combo,'odds',odds,'stages',stages) order by odds desc,combo) bets from bets group by venue_code,race_no,deadline_at,captured_at)
select jsonb_build_object('server_at',p_asof,'races',coalesce(jsonb_agg(to_jsonb(races) order by deadline_at,venue_code,race_no),'[]'::jsonb)) from races
$function$
;
revoke all on function private.suijin_push_dev_rollup_v2(timestamptz) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.suijin_push_dev_tick_v1()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(624870021);
 if exists(select 1 from private.suijin_push_dev_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id where s.enabled) then
  insert into private.suijin_push_dev_log_v1(sub_id,race_key,title,body,expires_at,max_odds)
  select s.id,concat((t at time zone 'Asia/Tokyo')::date,':',r->>'venue_code',':',r->>'race_no'),
   '勝負師の部屋｜'||coalesce(pref.min_odds,200)::text||'倍以上',r->>'venue_name'||' '|| (r->>'race_no')||'R ／ 締切 '||to_char((r->>'deadline_at')::timestamptz at time zone 'Asia/Tokyo','HH24:MI')||' ／ 最大 '||maxodds::text||'倍',
   (r->>'deadline_at')::timestamptz,maxodds
  from jsonb_array_elements(private.suijin_push_dev_rollup_v2(t)->'races') r
  cross join lateral(select max((b->>'odds')::numeric) maxodds from jsonb_array_elements(r->'bets') b) b
  cross join private.suijin_push_dev_sub_v1 s join public.suijin_admins a on a.user_id=s.user_id
  left join private.suijin_push_dev_preferences_v1 pref on pref.user_id=s.user_id
  where s.enabled and maxodds>=coalesce(pref.min_odds,200) and (r->>'deadline_at')::timestamptz>clock_timestamp()
  on conflict(sub_id,race_key) do update set title=excluded.title,body=excluded.body,expires_at=excluded.expires_at,max_odds=excluded.max_odds,status='queued',finished_at=null
  where suijin_push_dev_log_v1.status='expired' and suijin_push_dev_log_v1.expires_at>now();
 end if;
 if not exists(select 1 from private.suijin_push_dev_config_v1)
 or exists(select 1 from private.suijin_push_dev_log_v1 l join private.suijin_push_dev_sub_v1 s on s.id=l.sub_id join public.suijin_admins a on a.user_id=s.user_id where l.status='queued' and l.expires_at>now() and s.enabled)
 then perform net.http_post(url:='https://czvszhezzeksfftlorbz.supabase.co/functions/v1/suijin-shobushi-push-dev-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_dev_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000); end if;
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_push_dev_admin_v1(p_action text, p_endpoint text DEFAULT NULL::text, p_p256dh text DEFAULT NULL::text, p_auth text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  insert into private.suijin_push_dev_log_v1(sub_id,race_key,title,body,expires_at) values(s.id,'test:'||gen_random_uuid(),'SUIJIN WORKS｜開発版','通知テスト成功。設定した基準オッズの条件通知を受け取れます。',now()+interval '2 minutes');
 elsif p_action<>'status' then raise exception 'invalid action'; end if;
 select * into s from private.suijin_push_dev_sub_v1 where endpoint=p_endpoint and user_id=u;
 return jsonb_build_object('enabled',coalesce(s.enabled,false),'public_key',k);
end $function$
;
