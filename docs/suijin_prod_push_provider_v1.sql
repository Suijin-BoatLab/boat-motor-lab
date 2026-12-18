CREATE OR REPLACE FUNCTION private.suijin_shobushi_push_provider_v1(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_token is null or length(p_token)<>64 or not exists(select 1 from vault.decrypted_secrets s where s.name='suijin_common_results_read_token' and extensions.digest(s.decrypted_secret,'sha256')=extensions.digest(p_token,'sha256')) then raise exception 'unauthorized' using errcode='42501'; end if;
 return private.suijin_push_dev_rollup_v2(now());
end
$function$
;
CREATE OR REPLACE FUNCTION public.suijin_shobushi_push_provider_v1(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$select private.suijin_shobushi_push_provider_v1(p_token)$function$
;
revoke all on function private.suijin_shobushi_push_provider_v1(text), public.suijin_shobushi_push_provider_v1(text) from public,anon,authenticated; grant execute on function private.suijin_shobushi_push_provider_v1(text),public.suijin_shobushi_push_provider_v1(text) to service_role;