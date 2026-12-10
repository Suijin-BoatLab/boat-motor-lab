create function private.suijin_common_summary_rows(p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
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
return r; end $$;
revoke all on function private.suijin_common_summary_rows(date,date) from public,anon,authenticated;
grant execute on function private.suijin_common_summary_rows(date,date) to authenticated;
create function public.suijin_common_summary_rows(p_from date,p_to date) returns jsonb language sql stable security invoker set search_path='' as $$ select private.suijin_common_summary_rows(p_from,p_to) $$;
revoke all on function public.suijin_common_summary_rows(date,date) from public,anon,authenticated;
grant execute on function public.suijin_common_summary_rows(date,date) to authenticated;