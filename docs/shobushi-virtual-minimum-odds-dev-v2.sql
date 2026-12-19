-- Development only. Production provider, ledger, scheduler and notification untouched.
create table private.suijin_shobushi_virtual_dev_settings_v2 (
 singleton boolean primary key default true check(singleton),
 minimum_odds numeric not null default 80 check (minimum_odds between 1 and 99999.9 and minimum_odds=round(minimum_odds,1)),
 updated_at timestamptz not null default now(), updated_by uuid
);
alter table private.suijin_shobushi_virtual_dev_settings_v2 enable row level security;
insert into private.suijin_shobushi_virtual_dev_settings_v2(singleton) values(true);
create table private.suijin_shobushi_virtual_dev_bets_v2 (like private.suijin_shobushi_virtual_bets_v1 including all);
alter table private.suijin_shobushi_virtual_dev_bets_v2 add column minimum_odds numeric not null default 80 check(minimum_odds between 1 and 99999.9 and minimum_odds=round(minimum_odds,1));
alter table private.suijin_shobushi_virtual_dev_bets_v2 enable row level security;
revoke all on private.suijin_shobushi_virtual_dev_settings_v2,private.suijin_shobushi_virtual_dev_bets_v2 from public,anon,authenticated,service_role;
insert into private.suijin_shobushi_virtual_dev_bets_v2(race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets)
 select race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets from private.suijin_shobushi_virtual_bets_v1;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_dev_rollup_v2(p_asof timestamp with time zone, p_min_odds numeric)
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
bets as (select venue_code,max(venue_name) venue_name,race_no,deadline_at,captured_at,combo,max(odds) odds,array_agg(distinct stage order by stage) stages from expanded where odds>=p_min_odds group by venue_code,race_no,deadline_at,captured_at,combo),
races as (select venue_code,max(venue_name) venue_name,race_no,deadline_at,captured_at,jsonb_agg(jsonb_build_object('combo',combo,'odds',odds,'stages',stages) order by odds desc,combo) bets from bets group by venue_code,race_no,deadline_at,captured_at)
select jsonb_build_object('server_at',p_asof,'races',coalesce(jsonb_agg(to_jsonb(races) order by deadline_at,venue_code,race_no),'[]'::jsonb)) from races
$function$
;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_dev_capture_v2()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz; n integer; threshold numeric;
begin
 select minimum_odds into strict threshold from private.suijin_shobushi_virtual_dev_settings_v2 where singleton for share;
 t:=clock_timestamp();
 if (t at time zone 'Asia/Tokyo')::time not between time '07:00' and time '22:00' then return 0; end if;
 insert into private.suijin_shobushi_virtual_dev_bets_v2(race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets,minimum_odds)
 select (t at time zone 'Asia/Tokyo')::date,(r->>'venue_code')::int,(r->>'race_no')::int,r->>'venue_name',t,(r->>'deadline_at')::timestamptz,(r->>'captured_at')::timestamptz,r->'bets',threshold
 from jsonb_array_elements(private.suijin_shobushi_virtual_dev_rollup_v2(t,threshold)->'races') r
 where (r->>'deadline_at')::timestamptz>clock_timestamp()
 on conflict (race_date,venue_code,race_no) do nothing;
 get diagnostics n=row_count;return n;
end
$function$
;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_dev_stats_v2()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with admin as (select user_id a from public.suijin_admins order by created_at,user_id limit 1),
matched as materialized (
 select b.*,z.combo,z.payout_yen,
 case when z.combo is null then 'pending' when exists(select 1 from jsonb_array_elements(b.bets) v where v->>'combo'=z.combo) then 'hit' else 'miss' end outcome
 from private.suijin_shobushi_virtual_dev_bets_v2 b cross join admin
 left join lateral (
 select regexp_replace(p.result_combination,'[^1-6]','','g') combo,p.payout_yen
 from public.race_payout_results p where p.user_id=admin.a and p.race_date=b.race_date and p.venue_code=b.venue_code and p.race_no=b.race_no and p.result_status='fetched'
 and p.source_name in ('boatraceopenapi-v1-auto','boatraceopenapi-v1','boatrace-db.jp-backfill')
 and p.fetched_at>=b.fixed_at and p.payout_yen>0 and regexp_replace(p.result_combination,'[^1-6]','','g') ~ '^[1-6]{3}$'
 order by p.id desc limit 1
 ) z on true
),
scopes as (select 'today' scope union all select 'total'),
agg as (
 select s.scope,count(m.race_no) race_count,coalesce(sum(m.points),0) points,coalesce(sum(m.points)*100,0) investment,
 count(*) filter(where m.outcome='pending') pending_races,
 coalesce(sum(m.points) filter(where m.outcome='pending'),0) pending_points,
 count(*) filter(where m.outcome in ('hit','miss')) settled_races,
 coalesce(sum(m.points) filter(where m.outcome in ('hit','miss')),0)*100 settled_investment,
 count(*) filter(where m.outcome='hit') hits,
 coalesce(sum(m.payout_yen) filter(where m.outcome='hit'),0) returned
 from scopes s left join matched m on s.scope='total' or m.race_date=(now() at time zone 'Asia/Tokyo')::date group by s.scope
),
metrics as (
 select scope,to_jsonb(a)-'scope'||jsonb_build_object('roi',round(returned::numeric*100/nullif(settled_investment,0),1),'profit',returned-settled_investment) data from agg a
)
select jsonb_build_object('summary',(select jsonb_object_agg(scope,data) from metrics),'fixed_active',
 (select coalesce(jsonb_agg(jsonb_build_object('venue_name',venue_name,'venue_code',venue_code,'race_no',race_no,'fixed_at',fixed_at,'deadline_at',deadline_at,'captured_at',captured_at,'bets',bets,'points',points,'minimum_odds',minimum_odds) order by deadline_at,venue_code,race_no),'[]'::jsonb) from matched where deadline_at>now() and race_date=(now() at time zone 'Asia/Tokyo')::date),
 'first_fixed_at',(select min(fixed_at) from matched))
$function$
;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_room_dev_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); result jsonb;
begin
 if not private.suijin_shobushi_access_v1(u) then raise exception 'eligible special member or admin required' using errcode='42501'; end if;
 result:=private.suijin_shobushi_room_rollup_v1(now());
 if exists(select 1 from public.suijin_admins where user_id=u) then
  return result||private.suijin_shobushi_virtual_dev_stats_v2()||jsonb_build_object('virtual_minimum_odds',(select minimum_odds from private.suijin_shobushi_virtual_dev_settings_v2 where singleton));
 end if;
 return result;
end
$function$
;
create function private.suijin_shobushi_virtual_dev_set_v2(p_min_odds numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_suijin_admin() then raise exception 'admin required' using errcode='42501'; end if;
 if p_min_odds is null or not (p_min_odds between 1 and 99999.9) or p_min_odds<>round(p_min_odds,1) then raise exception 'invalid minimum odds' using errcode='22023'; end if;
 update private.suijin_shobushi_virtual_dev_settings_v2 set minimum_odds=p_min_odds,updated_at=clock_timestamp(),updated_by=auth.uid() where singleton;
 return jsonb_build_object('minimum_odds',p_min_odds);
end $$;
create function public.suijin_shobushi_virtual_dev_set_v2(p_min_odds numeric) returns jsonb language sql security invoker set search_path='' as $$select private.suijin_shobushi_virtual_dev_set_v2(p_min_odds)$$;
create function public.suijin_shobushi_room_dev_v2() returns jsonb language sql stable security invoker set search_path='' as $$select private.suijin_shobushi_room_dev_v2()$$;
revoke all on function private.suijin_shobushi_virtual_dev_rollup_v2(timestamptz,numeric),private.suijin_shobushi_virtual_dev_capture_v2(),private.suijin_shobushi_virtual_dev_stats_v2(),private.suijin_shobushi_room_dev_v2(),private.suijin_shobushi_virtual_dev_set_v2(numeric),public.suijin_shobushi_virtual_dev_set_v2(numeric),public.suijin_shobushi_room_dev_v2() from public,anon,authenticated,service_role;
grant execute on function private.suijin_shobushi_room_dev_v2(),private.suijin_shobushi_virtual_dev_set_v2(numeric),public.suijin_shobushi_virtual_dev_set_v2(numeric),public.suijin_shobushi_room_dev_v2() to authenticated;
select cron.schedule('suijin-shobushi-virtual-dev-odds-v2','20 seconds','select private.suijin_shobushi_virtual_dev_capture_v2();');
