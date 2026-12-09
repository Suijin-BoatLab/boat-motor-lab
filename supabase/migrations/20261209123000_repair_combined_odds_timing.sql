-- Keep exact timing and official closure distinct; use existing archived observations.
create or replace view public.prediction_odds_timing_representatives with (security_invoker=true) as  SELECT DISTINCT ON (prediction_id, stage) prediction_id,
    race_date,
    venue_code,
    race_no,
    engine_version,
    stage,
    captured_at,
    combined_odds,
    individual_odds,
    bet_combinations
   FROM ( SELECT p.prediction_id,
            p.race_date,
            p.venue_code,
            p.race_no,
            p.engine_version,
            p.captured_at,
            p.combined_odds,
            p.individual_odds,
            p.bet_combinations,
            'generation_near'::text AS stage,
            EXTRACT(epoch FROM p.captured_at - p.prediction_created_at) AS distance
           FROM shared_prediction_combined_odds p
          WHERE p.captured_at >= p.prediction_created_at AND p.captured_at <= (p.prediction_created_at + '00:02:00'::interval)
        UNION ALL
         SELECT p.prediction_id,
            p.race_date,
            p.venue_code,
            p.race_no,
            p.engine_version,
            p.captured_at,
            p.combined_odds,
            p.individual_odds,
            p.bet_combinations,
            'ten_minutes_before'::text,
            EXTRACT(epoch FROM p.deadline_at - '00:10:00'::interval - p.captured_at) AS "extract"
           FROM shared_odds_timed_predictions p
          WHERE p.captured_at >= (p.deadline_at - '00:12:00'::interval) AND p.captured_at <= (p.deadline_at - '00:10:00'::interval) AND p.captured_at >= p.prediction_created_at
        UNION ALL
         SELECT h.prediction_id,
            h.race_date,
            h.venue_code,
            h.race_no,
            h.engine_version,
            h.captured_at,
            h.combined_odds,
            h.individual_odds,
            h.bet_combinations,
            'closing_marked'::text,
            0
           FROM prediction_combined_odds_history h
             JOIN race_prediction_trials p ON p.id = h.prediction_id
          WHERE h.is_closing_snapshot AND h.captured_at >= p.created_at AND h.bet_combinations = p.bet_combinations UNION ALL SELECT p.prediction_id,p.race_date,p.venue_code,p.race_no,p.engine_version,p.captured_at,p.combined_odds,p.individual_odds,p.bet_combinations,'first_available'::text,extract(epoch from p.captured_at-p.prediction_created_at) FROM public.shared_odds_timed_predictions p WHERE p.captured_at>=p.prediction_created_at AND p.captured_at<p.deadline_at UNION ALL SELECT p.prediction_id,p.race_date,p.venue_code,p.race_no,p.engine_version,p.captured_at,p.combined_odds,p.individual_odds,p.bet_combinations,'closing_near'::text,extract(epoch from p.deadline_at-p.captured_at) FROM public.shared_odds_timed_predictions p WHERE p.deadline_at<=now() AND p.captured_at>=p.deadline_at-interval '2 minutes' AND p.captured_at<p.deadline_at AND p.captured_at>=p.prediction_created_at) q
  ORDER BY prediction_id, stage, distance, captured_at DESC;
CREATE OR REPLACE FUNCTION suijin_odds_review_private.summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 from trials t cross join (values ('generation_near'),('first_available'),('ten_minutes_before'),('closing_near'),('closing_marked')) st(stage)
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
$function$
;

-- Reconcile genuine snapshot rows missed by the original trigger, without inventing a closing flag.
create or replace function suijin_odds_review_private.reconcile_snapshots()
returns void language sql security invoker set search_path='' as $$
insert into public.prediction_combined_odds_history
(prediction_id,snapshot_id,race_date,venue_code,race_no,engine_version,captured_at,is_closing_snapshot,bet_combinations,individual_odds,combined_odds)
select p.id,s.id,p.race_date,p.venue_code,p.race_no,p.engine_version,s.captured_at,
coalesce(s.is_closing_snapshot,false),p.bet_combinations,x.odds,1/x.inv
from public.race_odds_snapshots s
join public.race_prediction_trials p on p.race_date=s.race_date and p.venue_code=s.venue_code and p.race_no=s.race_no
cross join lateral (
 select count(o) n,jsonb_object_agg(b,o) odds,sum(1/o) inv
 from (select b,case when raw ~ '^[0-9]+([.][0-9]+)?$' then nullif(raw::numeric,0) end o
 from (select b,s.payload #>> (array['odds','trifecta']||string_to_array(b,'-')) raw from unnest(p.bet_combinations) b) q) z
) x
where s.race_date >= greatest(date '2026-12-09',(now() at time zone 'Asia/Tokyo')::date-1)
and s.odds_type='3t' and s.captured_at>=p.created_at
and p.engine_version in ('standard_v1','standard_post_exhibition_v1')
and cardinality(p.bet_combinations)>0 and x.n=cardinality(p.bet_combinations) and x.inv>0
on conflict (prediction_id,snapshot_id,bet_combinations) do update
set is_closing_snapshot=true
where excluded.is_closing_snapshot and not prediction_combined_odds_history.is_closing_snapshot;
$$;
revoke all on function suijin_odds_review_private.reconcile_snapshots() from public,anon,authenticated;
select suijin_odds_review_private.reconcile_snapshots();
select cron.schedule('suijin-odds-snapshot-reconcile-dev','*/5 * * * *','select suijin_odds_review_private.reconcile_snapshots()');
