-- Production notification preferences only. Existing rows default to both.
alter table private.suijin_push_prod_preferences_v1
 add column individual_scope text not null default 'both' check(individual_scope in ('pre','post','both')),
 add column combined_scope text not null default 'both' check(combined_scope in ('pre','post','both'));
alter table private.suijin_push_prod_log_v1
 add column individual_scope text not null default 'both' check(individual_scope in ('pre','post','both'));
create function private.suijin_push_prod_stage_v3(p_scope text,p_stage text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_stage in ('事前','展示後') and (p_scope='both' or (p_scope='pre' and p_stage='事前') or (p_scope='post' and p_stage='展示後')),false)
$$;
create function private.suijin_push_prod_max_v3(p_bets jsonb,p_scope text)
returns numeric language sql immutable set search_path='' as $$
 select max((b->>'odds')::numeric)
 from jsonb_array_elements(p_bets) b
 where exists(select 1 from jsonb_array_elements_text(b->'stages') s(stage) where private.suijin_push_prod_stage_v3(p_scope,s.stage))
$$;
revoke all on function private.suijin_push_prod_stage_v3(text,text),private.suijin_push_prod_max_v3(jsonb,text) from public,anon,authenticated,service_role;
create function private.suijin_push_prod_preferences_v3(p_settings jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); pref private.suijin_push_prod_preferences_v1%rowtype; i int; c int; ie boolean; ce boolean; ist text; cst text;
begin
 if u is null or not private.suijin_shobushi_access_v1(u) then raise exception 'eligible special member or admin required' using errcode='42501'; end if;
 if p_settings is not null then
  if jsonb_typeof(p_settings) is distinct from 'object'
   or jsonb_typeof(p_settings->'individual_enabled') is distinct from 'boolean'
   or jsonb_typeof(p_settings->'combined_enabled') is distinct from 'boolean'
   or jsonb_typeof(p_settings->'min_odds') is distinct from 'number'
   or jsonb_typeof(p_settings->'combined_min_odds') is distinct from 'number'
   or coalesce(p_settings->>'min_odds','') !~ '^[0-9]{1,5}$'
   or coalesce(p_settings->>'combined_min_odds','') !~ '^[0-9]{1,5}$'
   or coalesce(p_settings->>'individual_scope','') not in ('pre','post','both')
   or coalesce(p_settings->>'combined_scope','') not in ('pre','post','both')
  then raise exception 'invalid preference' using errcode='22023'; end if;
  i:=(p_settings->>'min_odds')::int; c:=(p_settings->>'combined_min_odds')::int;
  ie:=(p_settings->>'individual_enabled')::boolean; ce:=(p_settings->>'combined_enabled')::boolean;
  ist:=p_settings->>'individual_scope'; cst:=p_settings->>'combined_scope';
  if i<1 or c<1 then raise exception 'invalid threshold' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(624870021);
  insert into private.suijin_push_prod_preferences_v1(user_id,min_odds,individual_enabled,combined_min_odds,combined_enabled,individual_scope,combined_scope)
  values(u,i,ie,c,ce,ist,cst) on conflict(user_id) do update set min_odds=excluded.min_odds,individual_enabled=excluded.individual_enabled,combined_min_odds=excluded.combined_min_odds,combined_enabled=excluded.combined_enabled,individual_scope=excluded.individual_scope,combined_scope=excluded.combined_scope,updated_at=now();
  update private.suijin_push_prod_log_v1 l set status='expired',finished_at=now() from private.suijin_push_prod_sub_v1 s
   where s.id=l.sub_id and s.user_id=u and l.status='queued' and l.race_key not like 'test:%' and
    case when l.race_key like 'combined:%' then not ce or coalesce(l.max_odds,0)<c or not private.suijin_push_prod_stage_v3(cst,split_part(l.race_key,':',5))
    else not ie or coalesce(l.max_odds,0)<i or l.individual_scope<>ist end;
  update private.suijin_push_prod_log_v1 l set title='勝負師の部屋｜'||i::text||'倍以上'
  from private.suijin_push_prod_sub_v1 s where s.id=l.sub_id and s.user_id=u and l.status='queued' and l.race_key not like 'test:%' and l.race_key not like 'combined:%';
 end if;
 select * into pref from private.suijin_push_prod_preferences_v1 where user_id=u;
 return jsonb_build_object('min_odds',coalesce(pref.min_odds,200),'individual_enabled',coalesce(pref.individual_enabled,true),'combined_min_odds',coalesce(pref.combined_min_odds,30),'combined_enabled',coalesce(pref.combined_enabled,false),'individual_scope',coalesce(pref.individual_scope,'both'),'combined_scope',coalesce(pref.combined_scope,'both'));
end $$;
create function public.suijin_push_prod_preferences_v3(p_settings jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$select private.suijin_push_prod_preferences_v3(p_settings)$$;
revoke all on function private.suijin_push_prod_preferences_v3(jsonb),public.suijin_push_prod_preferences_v3(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.suijin_push_prod_preferences_v3(jsonb),public.suijin_push_prod_preferences_v3(jsonb) to authenticated;
CREATE OR REPLACE FUNCTION private.suijin_push_prod_tick_v1()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t timestamptz:=clock_timestamp(); payload jsonb;
begin
 perform pg_advisory_xact_lock(624870021);
 update private.suijin_push_prod_log_v1 l set status='expired',finished_at=now() from private.suijin_push_prod_sub_v1 s where s.id=l.sub_id and l.status='queued' and (not s.enabled or not private.suijin_shobushi_access_v1(s.user_id));
 if exists(select 1 from private.suijin_push_prod_sub_v1 s where s.enabled and private.suijin_shobushi_access_v1(s.user_id)) then
  payload:=private.suijin_push_prod_read_v1();
  insert into private.suijin_push_prod_log_v1(sub_id,race_key,title,body,expires_at,max_odds,individual_scope)
  select s.id,concat((t at time zone 'Asia/Tokyo')::date,':',r->>'venue_code',':',r->>'race_no'),
   '勝負師の部屋｜'||coalesce(pref.min_odds,200)::text||'倍以上',r->>'venue_name'||' '|| (r->>'race_no')||'R ／ 締切 '||to_char((r->>'deadline_at')::timestamptz at time zone 'Asia/Tokyo','HH24:MI')||' ／ 最大 '||maxodds::text||'倍',
   (r->>'deadline_at')::timestamptz,maxodds,coalesce(pref.individual_scope,'both')
  from jsonb_array_elements(payload->'races') r
  cross join private.suijin_push_prod_sub_v1 s
  left join private.suijin_push_prod_preferences_v1 pref on pref.user_id=s.user_id
  cross join lateral(select private.suijin_push_prod_max_v3(r->'bets',coalesce(pref.individual_scope,'both')) maxodds) b
  where s.enabled and private.suijin_shobushi_access_v1(s.user_id) and coalesce(pref.individual_enabled,true) and maxodds>=coalesce(pref.min_odds,200) and (r->>'deadline_at')::timestamptz>clock_timestamp() and (r->>'deadline_at')::timestamptz<=clock_timestamp()+interval '5 minutes' and (r->>'captured_at')::timestamptz>=clock_timestamp()-interval '3 minutes'
  on conflict(sub_id,race_key) do update set title=excluded.title,body=excluded.body,expires_at=excluded.expires_at,max_odds=excluded.max_odds,individual_scope=excluded.individual_scope,status='queued',finished_at=null
  where suijin_push_prod_log_v1.status='expired' and suijin_push_prod_log_v1.expires_at>now();
 end if;
 if jsonb_typeof(payload->'combined')='array' and exists(select 1 from private.suijin_push_prod_sub_v1 s join private.suijin_push_prod_preferences_v1 pref on pref.user_id=s.user_id where s.enabled and pref.combined_enabled and private.suijin_shobushi_access_v1(s.user_id)) then
  begin
   insert into private.suijin_push_prod_log_v1(sub_id,race_key,title,body,expires_at,max_odds)
   select s.id,concat('combined:',(r.deadline_at at time zone 'Asia/Tokyo')::date,':',r.venue_code,':',r.race_no,':',r.stage),
    '勝負師の部屋｜合成オッズ '||r.stage,r.venue_name||' '||r.race_no||'R ／ 締切 '||to_char(r.deadline_at at time zone 'Asia/Tokyo','HH24:MI')||' ／ 合成 '||round(r.combined_odds,2)::text||'倍',r.deadline_at,r.combined_odds
   from jsonb_to_recordset(payload->'combined') as r(venue_code integer,venue_name text,race_no integer,deadline_at timestamptz,stage text,combined_odds numeric)
   cross join private.suijin_push_prod_sub_v1 s join private.suijin_push_prod_preferences_v1 pref on pref.user_id=s.user_id
   where s.enabled and pref.combined_enabled and private.suijin_shobushi_access_v1(s.user_id) and private.suijin_push_prod_stage_v3(pref.combined_scope,r.stage) and r.combined_odds>=pref.combined_min_odds and r.deadline_at>clock_timestamp() and r.deadline_at<=clock_timestamp()+interval '5 minutes' and r.stage in ('事前','展示後') and r.venue_code between 1 and 24 and r.race_no between 1 and 12
     and (payload->>'server_at')::timestamptz between clock_timestamp()-interval '30 seconds' and clock_timestamp()+interval '5 seconds'
   on conflict(sub_id,race_key) do update set title=excluded.title,body=excluded.body,expires_at=excluded.expires_at,max_odds=excluded.max_odds,status='queued',finished_at=null
   where suijin_push_prod_log_v1.status='expired' and suijin_push_prod_log_v1.expires_at>now();
  exception when others then
   raise warning 'combined push queue unavailable';
  end;
 end if;
 if not exists(select 1 from private.suijin_push_prod_config_v1)
 or exists(select 1 from private.suijin_push_prod_log_v1 l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id where l.status='queued' and l.expires_at>now() and s.enabled and private.suijin_shobushi_access_v1(s.user_id))
 then perform net.http_post(url:='https://lampwxgrkrxjszmeodls.supabase.co/functions/v1/suijin-shobushi-push-prod-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_prod_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000); end if;
end $function$
;
CREATE OR REPLACE FUNCTION private.suijin_push_prod_worker_v1(p_token text, p_public text, p_private text, p_id uuid, p_status integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare token text; k private.suijin_push_prod_config_v1%rowtype; jobs jsonb; allowed_until timestamptz;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='suijin_push_prod_cron_v1';
 if token is null or p_token is distinct from token then raise exception 'denied' using errcode='42501'; end if;
 if p_id is not null and p_status is null then
  perform pg_advisory_xact_lock(624870021);
  select least(l.expires_at,private.suijin_shobushi_access_until_v1(s.user_id)) into allowed_until from private.suijin_push_prod_log_v1 l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id left join private.suijin_push_prod_preferences_v1 pref on pref.user_id=s.user_id where l.id=p_id and l.status='claimed' and s.enabled and l.expires_at>now() and private.suijin_shobushi_access_v1(s.user_id) and (l.race_key like 'test:%' or case when l.race_key like 'combined:%' then coalesce(pref.combined_enabled,false) and private.suijin_push_prod_stage_v3(coalesce(pref.combined_scope,'both'),split_part(l.race_key,':',5)) and coalesce(l.max_odds,0)>=coalesce(pref.combined_min_odds,30) else coalesce(pref.individual_enabled,true) and l.individual_scope=coalesce(pref.individual_scope,'both') and coalesce(l.max_odds,0)>=coalesce(pref.min_odds,200) end);
  if allowed_until is null or allowed_until<=now() then update private.suijin_push_prod_log_v1 set status='expired',finished_at=now() where id=p_id and status='claimed'; return jsonb_build_object('allowed',false); end if;
  return jsonb_build_object('allowed',true,'expires_at',allowed_until);
 end if;
 if p_id is not null then
  update private.suijin_push_prod_log_v1 set status=case when p_status between 200 and 299 then 'accepted' else 'failed' end,http_status=p_status,finished_at=now() where id=p_id and status='claimed';
  if p_status in (404,410) then update private.suijin_push_prod_sub_v1 s set enabled=false where s.id=(select sub_id from private.suijin_push_prod_log_v1 where id=p_id); end if;
  return '{}'::jsonb;
 end if;
 perform pg_advisory_xact_lock(624870021);
 select * into k from private.suijin_push_prod_config_v1 where singleton;
 if not found then
  if p_public is null or p_private is null then raise exception 'missing VAPID'; end if;
  insert into private.suijin_push_prod_config_v1(public_key,secret_id) values(p_public,vault.create_secret(p_private,'suijin_push_prod_vapid_v1','Production push signing key')) returning * into k;
 end if;
 update private.suijin_push_prod_log_v1 set status='expired',finished_at=now() where status in ('queued','claimed') and expires_at<=now();
 with taken as (
  select l.id from private.suijin_push_prod_log_v1 l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id
  where l.status='queued' and s.enabled and private.suijin_shobushi_access_v1(s.user_id) and l.expires_at>now() order by l.created_at limit 25 for update of l skip locked
 ), changed as (
  update private.suijin_push_prod_log_v1 l set status='claimed' from taken where l.id=taken.id returning l.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key,'title',l.title,'body',l.body,'expires_at',least(l.expires_at,private.suijin_shobushi_access_until_v1(s.user_id)),'tag',l.race_key)),'[]'::jsonb) into jobs
 from changed l join private.suijin_push_prod_sub_v1 s on s.id=l.sub_id;
 return jsonb_build_object('public_key',k.public_key,'private_key',(select decrypted_secret from vault.decrypted_secrets where id=k.secret_id),'jobs',jobs);
end $function$
;
do $test$
declare bets jsonb:='[{"odds":350,"stages":["事前"]},{"odds":200,"stages":["展示後"]},{"odds":250,"stages":["事前","展示後"]}]';
begin
 if private.suijin_push_prod_max_v3(bets,'pre') is distinct from 350::numeric
 or private.suijin_push_prod_max_v3(bets,'post') is distinct from 250::numeric
 or private.suijin_push_prod_max_v3(bets,'both') is distinct from 350::numeric
 or private.suijin_push_prod_max_v3('[{"odds":999,"stages":["事前"]}]','post') is not null
 or not private.suijin_push_prod_stage_v3('pre','事前')
 or private.suijin_push_prod_stage_v3('pre','展示後')
 or private.suijin_push_prod_stage_v3('post','事前')
 or not private.suijin_push_prod_stage_v3('post','展示後')
 or not private.suijin_push_prod_stage_v3('both','事前')
 or not private.suijin_push_prod_stage_v3('both','展示後')
 then raise exception 'notification stage check failed'; end if;
end $test$;
notify pgrst,'reload schema';
