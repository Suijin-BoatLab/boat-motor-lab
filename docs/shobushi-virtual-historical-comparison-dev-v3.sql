-- Development-only independent comparison, actual ledger is never rewritten.
create table private.suijin_shobushi_virtual_dev_reference_v3 (like private.suijin_shobushi_virtual_bets_v1 including all);
alter table private.suijin_shobushi_virtual_dev_reference_v3 add column coverage_min numeric not null check(coverage_min>=1);
alter table private.suijin_shobushi_virtual_dev_reference_v3 enable row level security;
revoke all on private.suijin_shobushi_virtual_dev_reference_v3 from public,anon,authenticated,service_role;
with admin as (select user_id a from public.suijin_admins order by created_at,user_id limit 1), baseline as materialized (
 select race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets,80::numeric minimum_odds from private.suijin_shobushi_virtual_bets_v1
 union all select d.race_date,d.venue_code,d.race_no,d.venue_name,d.fixed_at,d.deadline_at,d.captured_at,d.bets,d.minimum_odds from private.suijin_shobushi_virtual_dev_bets_v2 d where not exists(select 1 from private.suijin_shobushi_virtual_bets_v1 o where (o.race_date,o.venue_code,o.race_no)=(d.race_date,d.venue_code,d.race_no))
), expanded as (
 select b.race_date,b.venue_code,b.race_no,p.stage,x.combo,case when v.raw ~ '^[0-9]+([.][0-9]+)?$' then v.raw::numeric end odds
 from baseline b cross join admin
 cross join lateral (select h.payload from public.shared_odds_history h where (h.race_date,h.venue_code,h.race_no,h.captured_at)=(b.race_date,b.venue_code,b.race_no,b.captured_at) order by h.id desc limit 1) h
 cross join lateral (select distinct on (stage) case when p.engine_version='standard_post_exhibition_v1' then '展示後' else '事前' end stage,p.bet_combinations from public.race_prediction_trials p where p.user_id=admin.a and (p.race_date,p.venue_code,p.race_no)=(b.race_date,b.venue_code,b.race_no) and p.engine_version in ('standard_v1','standard_pre_exhibition_v1','standard_post_exhibition_v1') and p.created_at<=b.captured_at and p.created_at<b.deadline_at and p.result_status is distinct from 'cancelled' order by stage,p.created_at desc) p
 cross join lateral (select regexp_replace(v,'[^1-6]','','g') combo from unnest(p.bet_combinations) v) x
 cross join lateral (select h.payload #>> array['odds','trifecta',substr(x.combo,1,1),substr(x.combo,2,1),substr(x.combo,3,1)] raw) v
 where x.combo ~ '^[1-6]{3}$' and substr(x.combo,1,1)<>substr(x.combo,2,1) and substr(x.combo,1,1)<>substr(x.combo,3,1) and substr(x.combo,2,1)<>substr(x.combo,3,1)
), grouped as (select race_date,venue_code,race_no,combo,max(odds) odds,array_agg(distinct stage order by stage) stages from expanded where odds>=1 group by 1,2,3,4), reconstructed as (select race_date,venue_code,race_no,jsonb_agg(jsonb_build_object('combo',combo,'odds',odds,'stages',stages) order by odds desc,combo) all_bets from grouped group by 1,2,3), audited as (
 select b.*,r.all_bets, coalesce((select jsonb_agg(x order by (x->>'odds')::numeric desc,x->>'combo') from jsonb_array_elements(r.all_bets) x where (x->>'odds')::numeric>=b.minimum_odds)=b.bets,false) exact_match from baseline b left join reconstructed r using(race_date,venue_code,race_no)
)
insert into private.suijin_shobushi_virtual_dev_reference_v3(race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets,coverage_min)
select race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,case when exact_match then all_bets else bets end,case when exact_match then 1 else minimum_odds end from audited;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_dev_comparison_v3(p_min_odds numeric)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with admin as (select user_id a from public.suijin_admins order by created_at,user_id limit 1),
filtered as materialized (
 select b.race_date,b.venue_code,b.race_no,b.fixed_at,b.deadline_at,k.bets,jsonb_array_length(k.bets) points
 from private.suijin_shobushi_virtual_dev_reference_v3 b
 cross join lateral (select jsonb_agg(v order by (v->>'odds')::numeric desc,v->>'combo') bets from jsonb_array_elements(b.bets) v where (v->>'odds')::numeric>=p_min_odds) k
 where b.coverage_min<=p_min_odds and k.bets is not null
),
matched as materialized (
 select b.*,z.combo,z.payout_yen,
 case when z.combo is null then 'pending' when exists(select 1 from jsonb_array_elements(b.bets) v where v->>'combo'=z.combo) then 'hit' else 'miss' end outcome
 from filtered b cross join admin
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
select jsonb_build_object('comparison_summary',(select jsonb_object_agg(scope,data) from metrics),'comparison_threshold',p_min_odds,'comparison_coverage',(select jsonb_build_object('total',count(*),'incomplete',count(*) filter(where coverage_min>p_min_odds),'today_incomplete',count(*) filter(where coverage_min>p_min_odds and race_date=(now() at time zone 'Asia/Tokyo')::date),'first_date',min(race_date)) from private.suijin_shobushi_virtual_dev_reference_v3))
$function$;
revoke all on function private.suijin_shobushi_virtual_dev_comparison_v3(numeric) from public,anon,authenticated,service_role;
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
 get diagnostics n=row_count;
 -- Comparison uses the first eligible snapshot irrespective of configured odds.
 begin
 insert into private.suijin_shobushi_virtual_dev_reference_v3(race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets,coverage_min)
 select (t at time zone 'Asia/Tokyo')::date,(r->>'venue_code')::int,(r->>'race_no')::int,r->>'venue_name',t,(r->>'deadline_at')::timestamptz,(r->>'captured_at')::timestamptz,r->'bets',1
 from jsonb_array_elements(private.suijin_shobushi_virtual_dev_rollup_v2(t,1)->'races') r
 where (r->>'deadline_at')::timestamptz>clock_timestamp()
 on conflict (race_date,venue_code,race_no) do nothing;
 exception when others then raise warning 'virtual comparison capture failed: %', SQLSTATE;
 end;
 return n;
end
$function$;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_room_dev_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); result jsonb; threshold numeric;
begin
 if not private.suijin_shobushi_access_v1(u) then raise exception 'eligible special member or admin required' using errcode='42501'; end if;
 result:=private.suijin_shobushi_room_rollup_v1(now());
 if exists(select 1 from public.suijin_admins where user_id=u) then
  select minimum_odds into strict threshold from private.suijin_shobushi_virtual_dev_settings_v2 where singleton;
  return result||private.suijin_shobushi_virtual_dev_stats_v2()||jsonb_build_object('virtual_minimum_odds',threshold)||private.suijin_shobushi_virtual_dev_comparison_v3(threshold);
 end if;
 return result;
end
$function$;
create or replace function private.suijin_shobushi_virtual_dev_set_v2(p_min_odds numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_suijin_admin() then raise exception 'admin required' using errcode='42501'; end if;
 if p_min_odds is null or not (p_min_odds between 1 and 99999.9) or p_min_odds<>round(p_min_odds,1) then raise exception 'invalid minimum odds' using errcode='22023'; end if;
 update private.suijin_shobushi_virtual_dev_settings_v2 set minimum_odds=p_min_odds,updated_at=clock_timestamp(),updated_by=auth.uid() where singleton;
 return jsonb_build_object('minimum_odds',p_min_odds)||private.suijin_shobushi_virtual_dev_comparison_v3(p_min_odds);
end $$;

