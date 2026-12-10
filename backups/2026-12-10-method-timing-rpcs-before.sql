CREATE OR REPLACE FUNCTION private.suijin_common_method_metrics(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid; u uuid:=auth.uid(); r jsonb;
begin
if u is null or not (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active')) then raise exception 'access denied' using errcode='42501'; end if;
if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'invalid date range'; end if;
select user_id into a from public.suijin_admins order by created_at,user_id limit 1;
select coalesce(jsonb_agg(to_jsonb(t) order by race_date,method_key,id),'[]'::jsonb) into r from (select id,race_date,method_key,result_status,coalesce(cardinality(test_bets),0) bet_count,coalesce(cardinality(hit_combinations),0) hit_count,investment_yen,returned_yen,unit_stake_yen,case when result_status='checked' and method_key='pattern_4_start_5_follow' then actual_payout_combination end actual_payout_combination,case when result_status='checked' and method_key='pattern_4_start_5_follow' then actual_payout_yen end actual_payout_yen from public.prediction_method_trials where user_id=a and race_date between p_from and p_to and method_key not in ('logic_inner_123','pattern_3course_late_avg_fast_actual')) t;
return r;
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_common_method_stats(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid; u uuid:=auth.uid(); r jsonb;
begin
if u is null or not (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active')) then raise exception 'access denied' using errcode='42501'; end if;
if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'invalid date range'; end if;
select user_id into a from public.suijin_admins order by created_at,user_id limit 1;
select coalesce(jsonb_agg(to_jsonb(t) order by race_date,method_key),'[]'::jsonb) into r from (select race_date,method_category,method_key,count(*) as checked_count,count(*) filter(where cardinality(hit_combinations)>0) as hit_count,sum(cardinality(test_bets)) as bet_count,sum(investment_yen) as investment_yen,sum(returned_yen) as returned_yen from public.prediction_method_trials where user_id=a and race_date between p_from and p_to and result_status='checked' and method_key not in ('logic_inner_123','pattern_3course_late_avg_fast_actual') group by 1,2,3) t;
return r;
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_common_summary_rows(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid; u uuid:=auth.uid(); r jsonb;
begin
if u is null or not (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active')) then raise exception 'access denied' using errcode='42501'; end if;
if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'invalid date range'; end if;
select user_id into a from public.suijin_admins order by created_at,user_id limit 1;
with rows as (
select 'main' source,race_date,venue_code,race_no,engine_version, null::text method_key,result_status,cardinality(bet_combinations) bet_count,cardinality(hit_combinations) hit_count,investment_yen,returned_yen,unit_stake_yen,updated_at from public.race_prediction_trials where user_id=a and race_date between p_from and p_to and engine_version in ('standard_v1','standard_pre_exhibition_v1','standard_post_exhibition_v1')
union all select 'pattern',race_date,venue_code,race_no,null,pattern_type,result_status,cardinality(test_bets),cardinality(hit_combinations),investment_yen,returned_yen,unit_stake_yen,updated_at from public.race_pattern_trials where user_id=a and race_date between p_from and p_to and pattern_type='45_attack'
union all select 'method',race_date,venue_code,race_no,null,method_key,result_status,cardinality(test_bets),cardinality(hit_combinations),investment_yen,returned_yen,unit_stake_yen,updated_at from public.prediction_method_trials where user_id=a and race_date between p_from and p_to and method_key not in ('logic_inner_123','pattern_3course_late_avg_fast_actual'))
select coalesce(jsonb_agg(to_jsonb(rows)),'[]'::jsonb) into r from rows;
return r; end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_common_top_hits(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid; u uuid:=auth.uid(); r jsonb;
begin
if u is null or not (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active')) then raise exception 'access denied' using errcode='42501'; end if;
select user_id into a from public.suijin_admins order by created_at,user_id limit 1;
with hits as (
select venue_code,venue_name,race_no,regexp_replace(coalesce(actual_payout_combination,actual_order),'[^1-6]','','g') combo,coalesce(nullif(actual_payout_yen,0),returned_yen) amount,case when engine_version='standard_post_exhibition_v1' then '本線・展示後' else '本線・初回' end tag from public.race_prediction_trials t where user_id=a and race_date=p_date and result_status='checked' and engine_version in ('standard_v1','standard_pre_exhibition_v1','standard_post_exhibition_v1') and exists(select 1 from unnest(hit_combinations) h where regexp_replace(h,'[^1-6]','','g')=regexp_replace(coalesce(t.actual_payout_combination,t.actual_order),'[^1-6]','','g')) and exists(select 1 from unnest(bet_combinations) b where regexp_replace(b,'[^1-6]','','g')=regexp_replace(coalesce(t.actual_payout_combination,t.actual_order),'[^1-6]','','g'))
union all select venue_code,venue_name,race_no,regexp_replace(coalesce(actual_payout_combination,actual_order),'[^1-6]','','g'),coalesce(nullif(actual_payout_yen,0),returned_yen),'パターン' from public.race_pattern_trials t where user_id=a and race_date=p_date and result_status='checked' and pattern_type='45_attack' and exists(select 1 from unnest(hit_combinations) h where regexp_replace(h,'[^1-6]','','g')=regexp_replace(coalesce(t.actual_payout_combination,t.actual_order),'[^1-6]','','g'))
union all select venue_code,venue_name,race_no,regexp_replace(coalesce(actual_payout_combination,actual_order),'[^1-6]','','g'),coalesce(nullif(actual_payout_yen,0),returned_yen),case when method_category='pattern' then 'パターン' else 'ロジック' end from public.prediction_method_trials t where user_id=a and race_date=p_date and result_status='checked' and method_key not in ('logic_inner_123','pattern_3course_late_avg_fast_actual') and exists(select 1 from unnest(hit_combinations) h where regexp_replace(h,'[^1-6]','','g')=regexp_replace(coalesce(t.actual_payout_combination,t.actual_order),'[^1-6]','','g'))
), top as (select venue_code,max(venue_name) venue_name,race_no,combo,max(amount) amount,array_agg(distinct tag order by tag) tags from hits where length(combo)=3 and amount>0 group by venue_code,race_no,combo order by max(amount) desc,venue_code,race_no,combo limit 3)
select coalesce(jsonb_agg(to_jsonb(top) order by amount desc,venue_code,race_no,combo),'[]'::jsonb) into r from top;
return r; end $function$
