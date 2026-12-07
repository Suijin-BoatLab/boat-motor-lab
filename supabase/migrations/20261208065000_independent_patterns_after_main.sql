create or replace function private.suijin_extract_independent_patterns(p_date date) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; ranking jsonb; top_lanes int[]; scores numeric[]; rating numeric[]; preferred int; other int; outside int[]; hybrid text[]; fixed45 text[]; extra text[]; bets text[]; snap jsonb; n int:=0; inserted int; completed int; total int; scanned int:=0;
begin
select count(*),count(*) filter(where status='completed') into total,completed from public.auto_prediction_jobs j join public.suijin_admins a using(user_id) where j.race_date=p_date;
if total=0 or completed<>total then return jsonb_build_object('status','waiting','total',total,'completed',completed); end if;
for r in select distinct on(t.user_id,t.venue_code,t.race_no) t.* from public.race_prediction_trials t join public.suijin_admins a using(user_id) where t.race_date=p_date and t.engine_version in ('standard_v1','standard_pre_exhibition_v1','hybrid_trial_v0.3') and t.result_status is distinct from 'cancelled' and exists(select 1 from public.auto_prediction_jobs j where j.user_id=t.user_id and j.race_date=t.race_date and j.venue_code=t.venue_code and j.race_no=t.race_no and j.status='completed') order by t.user_id,t.venue_code,t.race_no,t.created_at asc loop
select jsonb_agg(b order by (b->>'score')::numeric desc,(b->>'lane')::int),array_agg((b->>'lane')::int order by (b->>'score')::numeric desc,(b->>'lane')::int),array_agg((b->>'score')::numeric order by (b->>'score')::numeric desc,(b->>'lane')::int) into ranking,top_lanes,scores from jsonb_array_elements(r.boat_rankings) b where b->>'score' ~ '^-?[0-9]+(\.[0-9]+)?$' and b->>'lane' ~ '^[1-6]$';
if cardinality(top_lanes) is distinct from 6 then continue; end if;
scanned:=scanned+1;
select array_agg(a::text||b::text||c::text order by a,b,c) into fixed45 from unnest(array[4,5]) a cross join unnest(array[4,5]) b cross join generate_series(1,6) c where a<>b and c<>a and c<>b;
if top_lanes[1:3]=array[4,5,3] then
bets:=fixed45||array['345','354'];
insert into public.race_pattern_trials(user_id,race_date,venue_code,venue_name,race_no,pattern_type,pattern_snapshot,test_bets,unit_stake_yen,investment_yen) values(r.user_id,p_date,r.venue_code,r.venue_name,r.race_no,'45_attack',jsonb_build_object('boat_rankings',ranking,'score_gap',scores[1]-scores[2],'rule','総合評価1位=4号艇、2位=5号艇、3位=3号艇。'),bets,100,cardinality(bets)*100) on conflict(user_id,race_date,venue_code,race_no,pattern_type) do nothing;
get diagnostics inserted=row_count;n:=n+inserted;
end if;
if top_lanes[1:2] in (array[1,4],array[4,1]) and abs(scores[1]-scores[2])<=5 then
select array_agg(coalesce((b->>'score')::numeric,0)*.55+coalesce((b->>'motor_score')::numeric,0)*.40+case b->>'motor_trend' when '上向き' then 5 when '下向き' then -5 else 0 end order by (b->>'lane')::int) into rating from jsonb_array_elements(ranking) b;
preferred:=case when rating[2]>=rating[3] then 2 else 3 end;other:=5-preferred;
select array_agg(i order by rating[i] desc,i) into outside from unnest(array[1,4,5,6]) i;
hybrid:=array[preferred::text||other||outside[1],preferred::text||other||outside[2],preferred::text||outside[1]||other,preferred::text||outside[2]||other,other::text||preferred||outside[1],other::text||preferred||outside[2]];
select array_agg(a::text||'1'||c::text order by a,c) into extra from unnest(array[4,5]) a cross join generate_series(1,6) c where c<>a and c<>1;
snap:=jsonb_build_object('boat_rankings',ranking,'score_gap',abs(scores[1]-scores[2]),'rule','総合評価上位2艇が1号艇・4号艇で評価差5点以内。','inside_evaluation',jsonb_build_object('bets',hybrid,'preferred',preferred,'other',other,'score2',round(rating[2],2),'score3',round(rating[3],2),'outside_order',outside));
select array_agg(distinct x order by x) into bets from unnest(fixed45||hybrid||extra) x;
insert into public.race_pattern_trials(user_id,race_date,venue_code,venue_name,race_no,pattern_type,pattern_snapshot,test_bets,unit_stake_yen,investment_yen) values
(r.user_id,p_date,r.venue_code,r.venue_name,r.race_no,'1_4_close',snap||jsonb_build_object('hybrid_strategy','45-45-全8点＋2/3号艇のレース別評価6点＋4-1-全／5-1-全8点','added_bets',extra),bets,100,cardinality(bets)*100),
(r.user_id,p_date,r.venue_code,r.venue_name,r.race_no,'1_4_close_selective',snap||jsonb_build_object('hybrid_strategy','追加5点：4-1-25／5-1-234'),array['412','415','512','513','514'],100,500)
on conflict(user_id,race_date,venue_code,race_no,pattern_type) do nothing;
get diagnostics inserted=row_count;n:=n+inserted;
end if;
end loop;
return jsonb_build_object('status','completed','total',total,'completed',completed,'scanned',scanned,'inserted',n);
end $$;
revoke all on function private.suijin_extract_independent_patterns(date) from public,anon,authenticated;
select cron.schedule('suijin-independent-pattern-after-main-dev','*/2 19-23,0-14 * * *',$cron$select private.suijin_extract_independent_patterns((now() at time zone 'Asia/Tokyo')::date);$cron$);