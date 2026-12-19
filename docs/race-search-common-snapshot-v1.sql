create function private.suijin_rsearch_snapshot_v1(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or length(p_token)<>64 or not exists(select 1 from vault.decrypted_secrets s where s.name='suijin_common_results_read_token' and extensions.digest(s.decrypted_secret,'sha256')=extensions.digest(p_token,'sha256')) then raise exception 'unauthorized' using errcode='42501';end if;
 return jsonb_build_object('server_at',now(),'rows',coalesce((select jsonb_agg(to_jsonb(f) order by f.deadline) from private.suijin_rsearch_facts_v1 f where f.day=(now() at time zone 'Asia/Tokyo')::date and f.deadline>now() and f.observed_at>=now()-interval '2 minutes' and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(f.day,f.venue,f.race))),'[]'::jsonb));
end$$;
create function public.suijin_rsearch_snapshot_v1(p_token text) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_snapshot_v1(p_token)$$;
revoke all on function private.suijin_rsearch_snapshot_v1(text),public.suijin_rsearch_snapshot_v1(text) from public,anon,authenticated,service_role;
grant execute on function private.suijin_rsearch_snapshot_v1(text),public.suijin_rsearch_snapshot_v1(text) to service_role;
