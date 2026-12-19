-- Common DB: preserve production fixed history, share setting and comparison.
alter table private.suijin_shobushi_virtual_bets_v1 add column minimum_odds numeric not null default 80 check(minimum_odds between 1 and 99999.9 and minimum_odds=round(minimum_odds,1));
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_capture_v1()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz; n integer; threshold numeric;
begin
 select minimum_odds into strict threshold from private.suijin_shobushi_virtual_dev_settings_v2 where singleton for share;
 t:=clock_timestamp();
 if (t at time zone 'Asia/Tokyo')::time not between time '07:00' and time '22:00' then return 0; end if;
 insert into private.suijin_shobushi_virtual_bets_v1(race_date,venue_code,race_no,venue_name,fixed_at,deadline_at,captured_at,bets,minimum_odds)
 select (t at time zone 'Asia/Tokyo')::date,(r->>'venue_code')::int,(r->>'race_no')::int,r->>'venue_name',t,(r->>'deadline_at')::timestamptz,(r->>'captured_at')::timestamptz,r->'bets',threshold
 from jsonb_array_elements(private.suijin_shobushi_virtual_dev_rollup_v2(t,threshold)->'races') r
 where (r->>'deadline_at')::timestamptz>clock_timestamp()
 on conflict (race_date,venue_code,race_no) do nothing;
 get diagnostics n=row_count;return n;
end
$function$
;
CREATE OR REPLACE FUNCTION private.suijin_shobushi_virtual_stats_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with admin as (select user_id a from public.suijin_admins order by created_at,user_id limit 1),
matched as materialized (
 select b.*,z.combo,z.payout_yen,
 case when z.combo is null then 'pending' when exists(select 1 from jsonb_array_elements(b.bets) v where v->>'combo'=z.combo) then 'hit' else 'miss' end outcome
 from private.suijin_shobushi_virtual_bets_v1 b cross join admin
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
CREATE OR REPLACE FUNCTION private.suijin_shobushi_provider_v1(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare threshold numeric;
begin
 if p_token is null or length(p_token)<>64 or not exists(select 1 from vault.decrypted_secrets s where s.name='suijin_common_results_read_token' and extensions.digest(s.decrypted_secret,'sha256')=extensions.digest(p_token,'sha256')) then raise exception 'unauthorized' using errcode='42501'; end if;
 select minimum_odds into strict threshold from private.suijin_shobushi_virtual_dev_settings_v2 where singleton;
 return private.suijin_shobushi_room_rollup_v1(now())||private.suijin_shobushi_virtual_stats_v1()||jsonb_build_object('virtual_minimum_odds',threshold)||private.suijin_shobushi_virtual_dev_comparison_v3(threshold);
end
$function$
;
create function private.suijin_shobushi_virtual_prod_set_v1(p_min_odds numeric,p_admin uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_admin is null or p_min_odds is null or not (p_min_odds between 1 and 99999.9) or p_min_odds<>round(p_min_odds,1) then raise exception 'invalid input' using errcode='22023';end if;
 update private.suijin_shobushi_virtual_dev_settings_v2 set minimum_odds=p_min_odds,updated_at=clock_timestamp(),updated_by=p_admin where singleton;
 return jsonb_build_object('minimum_odds',p_min_odds)||private.suijin_shobushi_virtual_dev_comparison_v3(p_min_odds);
end $$;
create function public.suijin_shobushi_virtual_prod_set_v1(p_min_odds numeric,p_admin uuid) returns jsonb language sql security invoker set search_path='' as $$select private.suijin_shobushi_virtual_prod_set_v1(p_min_odds,p_admin)$$;
revoke all on function private.suijin_shobushi_virtual_prod_set_v1(numeric,uuid),public.suijin_shobushi_virtual_prod_set_v1(numeric,uuid) from public,anon,authenticated,service_role;
grant execute on function private.suijin_shobushi_virtual_prod_set_v1(numeric,uuid),public.suijin_shobushi_virtual_prod_set_v1(numeric,uuid) to service_role;