create function private.suijin_common_method_stats(p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a uuid; u uuid:=auth.uid(); r jsonb;
begin
if u is null or not (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active')) then raise exception 'access denied' using errcode='42501'; end if;
if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'invalid date range'; end if;
select user_id into a from public.suijin_admins order by created_at,user_id limit 1;
select coalesce(jsonb_agg(to_jsonb(t) order by race_date,method_key),'[]'::jsonb) into r from (select race_date,method_category,method_key,count(*) as checked_count,count(*) filter(where cardinality(hit_combinations)>0) as hit_count,sum(cardinality(test_bets)) as bet_count,sum(investment_yen) as investment_yen,sum(returned_yen) as returned_yen from public.prediction_method_trials where user_id=a and race_date between p_from and p_to and result_status='checked' and method_key not in ('logic_inner_123','pattern_3course_late_avg_fast_actual') group by 1,2,3) t;
return r;
end $$;
revoke all on function private.suijin_common_method_stats(date,date) from public,anon,authenticated;
grant execute on function private.suijin_common_method_stats(date,date) to authenticated;
create function public.suijin_common_method_stats(p_from date,p_to date) returns jsonb language sql stable security invoker set search_path='' as $$ select private.suijin_common_method_stats(p_from,p_to) $$;
revoke all on function public.suijin_common_method_stats(date,date) from public,anon,authenticated;
grant execute on function public.suijin_common_method_stats(date,date) to authenticated;