-- Development historical review. No changes to existing grants, predictions or records.
create schema if not exists suijin_odds_review_private;
revoke all on schema suijin_odds_review_private from public;
grant usage on schema suijin_odds_review_private to authenticated;

create or replace function suijin_odds_review_private.summary()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
with trials as (
 select distinct on (p.race_date,p.venue_code,p.race_no,p.engine_version)
 p.id,p.race_date,p.engine_version,cardinality(p.bet_combinations) as points,
 p.result_status,p.investment_yen,p.returned_yen
 from public.race_prediction_trials p
 where p.user_id=auth.uid() and auth.uid() is not null
 and p.race_date between date '2026-12-04' and date '2026-12-11'
 and p.engine_version in ('standard_v1','standard_post_exhibition_v1')
 and cardinality(p.bet_combinations) in (6,10)
 order by p.race_date,p.venue_code,p.race_no,p.engine_version,p.created_at desc,p.id
), samples as (
 select t.*, 'historical'::text as stage, o.combined_odds
 from trials t
 left join lateral (
 select s.combined_odds from public.shared_prediction_combined_odds s
 where s.prediction_id=t.id and (s.captured_at at time zone 'Asia/Tokyo')::date > t.race_date
 order by s.captured_at desc,s.snapshot_id desc limit 1
 ) o on true where t.race_date <= date '2026-12-08'
 union all
 select t.*, st.stage,o.combined_odds
 from trials t cross join (values ('generation_near'),('ten_minutes_before'),('closing_marked')) st(stage)
 left join public.prediction_odds_timing_representatives o on o.prediction_id=t.id and o.stage=st.stage
 where t.race_date >= date '2026-12-09'
), eligible as (
 select *, floor(combined_odds*2)/2 as bucket,
 (result_status='checked' and investment_yen>0 and returned_yen>=0) as settled
 from samples
), coverage as (
 select race_date,engine_version,points,stage,count(*) as total,
 count(*) filter(where combined_odds>0) as captured,
 count(*) filter(where settled and combined_odds>0) as settled
 from eligible group by 1,2,3,4
), stats as (
 select race_date,engine_version,points,stage,bucket,count(*) as races,
 count(*) filter(where returned_yen>0) as hits,
 sum(investment_yen) as investment,sum(returned_yen) as returned
 from eligible where settled and combined_odds>0 group by 1,2,3,4,5
)
select jsonb_build_object('coverage',coalesce((select jsonb_agg(to_jsonb(c)) from coverage c),'[]'::jsonb),
 'stats',coalesce((select jsonb_agg(to_jsonb(s)) from stats s),'[]'::jsonb));
$$;
revoke all on function suijin_odds_review_private.summary() from public, anon;
grant execute on function suijin_odds_review_private.summary() to authenticated;
create or replace function public.suijin_combined_odds_review()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select suijin_odds_review_private.summary(); $$;
revoke all on function public.suijin_combined_odds_review() from public, anon;
grant execute on function public.suijin_combined_odds_review() to authenticated;
