
create table private.suijin_rsearch_rules_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null,name text not null,boat int not null check(boat between 1 and 6),logic text not null check(logic in ('and','or')),conditions jsonb not null,enabled boolean not null default true,notify boolean not null default false,version int not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index on private.suijin_rsearch_rules_v1(user_id);
create index on private.suijin_rsearch_rules_v1(enabled) where enabled;
create table private.suijin_rsearch_facts_v1(day date not null,venue int not null,race int not null,venue_name text,deadline timestamptz not null,observed_at timestamptz not null,boats jsonb not null,primary key(day,venue,race));
create table private.suijin_rsearch_matches_v1(rule_id uuid not null references private.suijin_rsearch_rules_v1(id) on delete cascade,version int not null,day date not null,venue int not null,race int not null,venue_name text,deadline timestamptz not null,matched_at timestamptz not null default now(),evidence jsonb not null,primary key(rule_id,version,day,venue,race));
create table private.suijin_rsearch_subs_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null,endpoint text unique not null,p256dh text not null,auth_key text not null,enabled boolean not null default true,updated_at timestamptz not null default now());
create table private.suijin_rsearch_delivery_v1(id uuid primary key default gen_random_uuid(),sub_id uuid not null references private.suijin_rsearch_subs_v1(id) on delete cascade,rule_id uuid not null,version int not null,day date not null,venue int not null,race int not null,title text not null,body text not null,deadline timestamptz not null,status text not null default 'queued',created_at timestamptz default now(),finished_at timestamptz,http_status int,unique(sub_id,rule_id,day,venue,race));
do $$declare t text;begin foreach t in array array['rules','facts','matches','subs','delivery'] loop execute format('alter table private.suijin_rsearch_%s_v1 enable row level security',t);execute format('revoke all on private.suijin_rsearch_%s_v1 from public,anon,authenticated,service_role',t);end loop;end$$;
create function private.suijin_rsearch_allowed_v1(u uuid) returns boolean language sql stable set search_path='' as $$select u is not null and exists(select 1 from auth.users where id=u) and not exists(select 1 from public.suijin_members where user_id=u and status<>'active') and (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active'))$$;
create function private.suijin_rsearch_num_v1(v text) returns numeric language sql immutable set search_path='' as $$select case when v~'^-?[0-9]+([.][0-9]+)?$' and length(v)<16 then v::numeric end$$;

create function private.suijin_rsearch_refresh_facts_v1(t timestamptz) returns integer language plpgsql set search_path='' as $$
declare token text; response extensions.http_response; parsed jsonb;n int;begin
 select decrypted_secret into strict token from vault.decrypted_secrets where name='suijin_common_results_read_token';
 if token is null or length(token)<>64 then raise exception 'common provider configuration unavailable';end if;
 response:=extensions.http(('POST','https://czvszhezzeksfftlorbz.supabase.co/functions/v1/suijin-race-search-common-server',array[extensions.http_header('x-common-read-token',token)],'application/json','{}')::extensions.http_request);
 if response.status<>200 then raise exception 'race search provider unavailable' using errcode='08006';end if;
 parsed:=response.content::jsonb;
 if jsonb_typeof(parsed->'rows') is distinct from 'array' or jsonb_array_length(parsed->'rows')>288 or (parsed->>'server_at')::timestamptz is null or abs(extract(epoch from (clock_timestamp()-(parsed->>'server_at')::timestamptz)))>60 then raise exception 'invalid common snapshot';end if;
 delete from private.suijin_rsearch_facts_v1;
 insert into private.suijin_rsearch_facts_v1(day,venue,race,venue_name,deadline,observed_at,boats)
 select day,venue,race,venue_name,deadline,observed_at,boats from jsonb_to_recordset(parsed->'rows') as r(day date,venue int,race int,venue_name text,deadline timestamptz,observed_at timestamptz,boats jsonb) where day=(t at time zone 'Asia/Tokyo')::date and venue between 1 and 24 and race between 1 and 12 and deadline>clock_timestamp() and observed_at>=clock_timestamp()-interval '2 minutes' and observed_at<=clock_timestamp()+interval '5 seconds' and jsonb_typeof(boats)='object' and boats ?& array['1','2','3','4','5','6'];
 get diagnostics n=row_count;return n;end$$;
create function private.suijin_rsearch_evaluate_v1(boats jsonb,conds jsonb,logic text) returns jsonb language plpgsql immutable set search_path='' as $$
declare c jsonb; a numeric;b numeric;x numeric; ok boolean; hits int:=0;outv jsonb:='[]'::jsonb; metric text;op text;dir numeric;wanted text;begin
 for c in select value from jsonb_array_elements(conds) loop
 metric:=c->>'metric';op:=c->>'op';a:=private.suijin_rsearch_num_v1(boats->(c->>'lane')->>metric);b:=private.suijin_rsearch_num_v1(boats->(c->>'other')->>metric);x:=private.suijin_rsearch_num_v1(c->>'value');dir:=null;wanted:=coalesce(c->>'direction','any'); if metric in ('wind','wave') and op in ('gte','lte','eq','any') then a:=private.suijin_rsearch_num_v1(boats->'1'->>metric);b:=null;end if;
 ok:=coalesce(case op when 'any' then true when 'gte' then a>=x when 'lte' then a<=x when 'eq' then a=x when 'faster' then b-a>=x when 'greater' then a-b>=x when 'slower' then a-b>=x end,false);
 if metric='wind' then dir:=private.suijin_rsearch_num_v1(boats->'1'->>'wind_dir'); if wanted<>'any' then ok:=ok and coalesce(case wanted when 'tail' then dir=1 when 'head' then dir=2 when 'right' then dir=3 when 'left' then dir=4 when 'calm' then dir=5 when 'cross' then dir in (3,4,6) end,false); end if; end if;
 if ok then hits:=hits+1;end if;
 outv:=outv||jsonb_build_array(c||jsonb_build_object('actual',a,'other_actual',b,'matched',ok,'actual_direction',dir));
 end loop;
 return jsonb_build_object('matched',case when logic='and' then hits=jsonb_array_length(conds) and hits>0 else hits>0 end,'evidence',outv);
end$$;
create function private.suijin_rsearch_validate_v1(conds jsonb) returns void language plpgsql immutable set search_path='' as $$
declare c jsonb;v numeric;begin
 if jsonb_typeof(conds) is distinct from 'array' or jsonb_array_length(conds) not between 1 and 12 then raise exception '1 to 12 conditions required' using errcode='22023';end if;
 for c in select value from jsonb_array_elements(conds) loop
 if jsonb_typeof(c) is distinct from 'object' or coalesce(c->>'lane','')!~'^[1-6]$' or coalesce(c->>'metric','') not in ('avg_st','exhibition_st','exhibition_f','tilt','exhibition_time','straight_time','lap_time','half_lap_time','turn_time','course','course_starts','course_win','nige_rate','sashi_rate','makuri_rate','makuri_sashi_rate','nuki_rate','national_win','local_win','motor_top2','f_count','parts_changed','wind','wave') or coalesce(c->>'op','') not in ('gte','lte','eq','faster','slower','greater','any') then raise exception 'invalid condition' using errcode='22023';end if;
 if c->>'metric'='wind' then
  if coalesce(c->>'direction','any') not in ('any','tail','head','right','left','calm','cross') or (c->>'op'='any' and coalesce(c->>'direction','any')='any') or (c ? 'direction' and c->>'op' not in ('gte','lte','eq','any')) then raise exception 'invalid wind direction' using errcode='22023';end if;
 elsif c->>'op'='any' or c ? 'direction' then raise exception 'invalid direction condition' using errcode='22023';end if;
 v:=private.suijin_rsearch_num_v1(c->>'value');if v is null or abs(v)>10000 or (c->>'metric' in ('wind','wave') and v<0) then raise exception 'invalid value' using errcode='22023';end if;
 if c->>'op' in ('faster','slower','greater') and (coalesce(c->>'other','')!~'^[1-6]$' or c->>'other'=c->>'lane' or v<0) then raise exception 'invalid comparison' using errcode='22023';end if;
 end loop;
end$$;
create function private.suijin_rsearch_api_v1(action text,p_id uuid,p_rule jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();r private.suijin_rsearch_rules_v1%rowtype;begin
 if not private.suijin_rsearch_allowed_v1(u) then raise exception 'active member required' using errcode='42501';end if;
 if action='save' then
 perform private.suijin_rsearch_validate_v1(p_rule->'conditions');
 if char_length(trim(coalesce(p_rule->>'name',''))) not between 1 and 60 or coalesce(p_rule->>'boat','')!~'^[1-6]$' or coalesce(p_rule->>'logic','') not in ('and','or') then raise exception 'invalid rule' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,9237));
 if p_id is null then
 if (select count(*) from private.suijin_rsearch_rules_v1 where user_id=u)>=10 then raise exception 'maximum 10 rules' using errcode='22023';end if;
 insert into private.suijin_rsearch_rules_v1(user_id,name,boat,logic,conditions,enabled,notify) values(u,trim(p_rule->>'name'),(p_rule->>'boat')::int,p_rule->>'logic',p_rule->'conditions',coalesce((p_rule->>'enabled')::boolean,true),coalesce((p_rule->>'notify')::boolean,false)) returning * into r;
 else update private.suijin_rsearch_rules_v1 set name=trim(p_rule->>'name'),boat=(p_rule->>'boat')::int,logic=p_rule->>'logic',conditions=p_rule->'conditions',enabled=coalesce((p_rule->>'enabled')::boolean,true),notify=coalesce((p_rule->>'notify')::boolean,false),version=version+1,updated_at=now() where id=p_id and user_id=u returning * into r;if not found then raise exception 'rule not found' using errcode='42501';end if;end if;
 return to_jsonb(r)-'user_id';
 elsif action='delete' then delete from private.suijin_rsearch_rules_v1 where id=p_id and user_id=u;return jsonb_build_object('ok',found);
 elsif action='list' then
 return jsonb_build_object('rules',coalesce((select jsonb_agg(to_jsonb(r2)-'user_id' order by r2.created_at) from private.suijin_rsearch_rules_v1 r2 where user_id=u),'[]'::jsonb),'matches',coalesce((select jsonb_agg(jsonb_build_object('rule_id',r2.id,'name',r2.name,'boat',r2.boat,'venue',f.venue,'venue_name',f.venue_name,'race',f.race,'deadline',f.deadline,'evidence',m->'evidence') order by f.deadline) from private.suijin_rsearch_rules_v1 r2 cross join private.suijin_rsearch_facts_v1 f cross join lateral private.suijin_rsearch_evaluate_v1(f.boats,r2.conditions,r2.logic) m where r2.user_id=u and r2.enabled and f.deadline>now() and f.observed_at>now()-interval '2 minutes' and (m->>'matched')::boolean),'[]'::jsonb),'last_scan',(select max(observed_at) from private.suijin_rsearch_facts_v1));
 else raise exception 'unknown action' using errcode='22023';end if;
end$$;
create function public.suijin_rsearch_api_v1(action text,p_id uuid default null,p_rule jsonb default null) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_api_v1(action,p_id,p_rule)$$;
create function private.suijin_rsearch_sub_v1(action text,p_endpoint text,p_p256dh text,p_auth text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();k text;begin
 if not private.suijin_rsearch_allowed_v1(u) then raise exception 'active member required' using errcode='42501';end if;
 select public_key into k from private.suijin_push_prod_config_v1 where singleton;
 if action='key' then return jsonb_build_object('public_key',k);end if;
 if p_endpoint is null or length(p_endpoint)>2048 or (p_endpoint!~'^https://([a-zA-Z0-9-]+[.])*push[.]apple[.]com/[^[:space:]#]+$' and p_endpoint!~'^https://fcm[.]googleapis[.]com/fcm/send/[A-Za-z0-9_:-]+$') then raise exception 'unsupported endpoint';end if;
 if action='enable' then
 if k is null or coalesce(p_p256dh,'')!~'^[A-Za-z0-9_-]{87}$' or coalesce(p_auth,'')!~'^[A-Za-z0-9_-]{22}$' then raise exception 'invalid subscription';end if;
 insert into private.suijin_rsearch_subs_v1(user_id,endpoint,p256dh,auth_key) values(u,p_endpoint,p_p256dh,p_auth) on conflict(endpoint) do update set enabled=true,p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now() where suijin_rsearch_subs_v1.user_id=u;
 if not found then raise exception 'subscription owner mismatch';end if;
 elsif action='disable' then update private.suijin_rsearch_subs_v1 set enabled=false,updated_at=now() where user_id=u and endpoint=p_endpoint;
 elsif action<>'status' then raise exception 'invalid action';end if;
 return jsonb_build_object('enabled',exists(select 1 from private.suijin_rsearch_subs_v1 where user_id=u and endpoint=p_endpoint and enabled),'public_key',k);
end$$;
create function public.suijin_rsearch_sub_v1(action text,p_endpoint text default null,p_p256dh text default null,p_auth text default null) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_sub_v1(action,p_endpoint,p_p256dh,p_auth)$$;
create function private.suijin_rsearch_tick_v1() returns int language plpgsql set search_path='' as $$
declare t timestamptz:=clock_timestamp();n int;begin
 if not pg_try_advisory_xact_lock(624870098) then return 0;end if;
 if (t at time zone 'Asia/Tokyo')::time not between time '07:00' and time '22:00' then return 0;end if;
 n:=private.suijin_rsearch_refresh_facts_v1(t);
 insert into private.suijin_rsearch_matches_v1(rule_id,version,day,venue,race,venue_name,deadline,evidence)
 select r.id,r.version,f.day,f.venue,f.race,f.venue_name,f.deadline,m->'evidence' from private.suijin_rsearch_rules_v1 r cross join private.suijin_rsearch_facts_v1 f cross join lateral private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic) m where r.enabled and private.suijin_rsearch_allowed_v1(r.user_id) and f.deadline>t and f.observed_at>=t-interval '2 minutes' and (m->>'matched')::boolean on conflict do nothing;
 insert into private.suijin_rsearch_delivery_v1(sub_id,rule_id,version,day,venue,race,title,body,deadline)
 select s.id,r.id,r.version,m.day,m.venue,m.race,'レース検索｜'||r.name,m.venue_name||' '||m.race||'R ／ 注目 '||r.boat||'号艇 ／ 締切 '||to_char(f.deadline at time zone 'Asia/Tokyo','HH24:MI'),f.deadline
 from private.suijin_rsearch_matches_v1 m join private.suijin_rsearch_rules_v1 r on r.id=m.rule_id and r.version=m.version join private.suijin_rsearch_subs_v1 s on s.user_id=r.user_id join private.suijin_rsearch_facts_v1 f on (f.day,f.venue,f.race)=(m.day,m.venue,m.race) where r.enabled and r.notify and s.enabled and f.deadline>clock_timestamp() and f.observed_at>=t-interval '2 minutes' and private.suijin_rsearch_allowed_v1(r.user_id) and (private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic)->>'matched')::boolean on conflict do nothing;
 update private.suijin_rsearch_delivery_v1 set status='expired',finished_at=now() where status in ('queued','claimed') and deadline<=now();
 if exists(select 1 from private.suijin_rsearch_delivery_v1 where status='queued' and deadline>now()) then perform net.http_post(url:='https://lampwxgrkrxjszmeodls.supabase.co/functions/v1/suijin-race-search-push-prod-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_prod_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000);end if;
 return n;end$$;
create function private.suijin_rsearch_worker_v1(p_token text,p_id uuid,p_status int) returns jsonb language plpgsql security definer set search_path='' as $$
declare k private.suijin_push_prod_config_v1%rowtype; jobs jsonb; exp timestamptz;begin
 if p_token is null or p_token is distinct from (select decrypted_secret from vault.decrypted_secrets where name='suijin_push_prod_cron_v1') then raise exception 'denied' using errcode='42501';end if;
 if p_id is not null and p_status is null then
 select f.deadline into exp from private.suijin_rsearch_delivery_v1 j join private.suijin_rsearch_subs_v1 s on s.id=j.sub_id join private.suijin_rsearch_rules_v1 r on r.id=j.rule_id and r.version=j.version and r.user_id=s.user_id join private.suijin_rsearch_facts_v1 f on (f.day,f.venue,f.race)=(j.day,j.venue,j.race) where j.id=p_id and j.status='claimed' and j.deadline>now() and f.deadline>now() and f.observed_at>now()-interval '3 minutes' and s.enabled and r.enabled and r.notify and private.suijin_rsearch_allowed_v1(s.user_id) and (private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic)->>'matched')::boolean;
 if exp is null then update private.suijin_rsearch_delivery_v1 set status='expired',finished_at=now() where id=p_id and status='claimed';return jsonb_build_object('allowed',false);end if;return jsonb_build_object('allowed',true,'expires_at',exp);
 elsif p_id is not null then update private.suijin_rsearch_delivery_v1 set status=case when p_status between 200 and 299 then 'accepted' else 'failed' end,http_status=p_status,finished_at=now() where id=p_id and status='claimed';if p_status in (404,410) then update private.suijin_rsearch_subs_v1 set enabled=false where id=(select sub_id from private.suijin_rsearch_delivery_v1 where id=p_id);end if;return '{}'::jsonb;end if;
 select * into strict k from private.suijin_push_prod_config_v1 where singleton;
 with taken as (select id from private.suijin_rsearch_delivery_v1 where status='queued' and deadline>now() order by created_at limit 25 for update skip locked), changed as (update private.suijin_rsearch_delivery_v1 j set status='claimed' from taken where j.id=taken.id returning j.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key,'title',j.title,'body',j.body,'expires_at',j.deadline,'tag','rsearch:'||j.rule_id||':'||j.day||':'||j.venue||':'||j.race)),'[]'::jsonb) into jobs from changed j join private.suijin_rsearch_subs_v1 s on s.id=j.sub_id;
 return jsonb_build_object('public_key',k.public_key,'private_key',(select decrypted_secret from vault.decrypted_secrets where id=k.secret_id),'jobs',jobs);
end$$;
create function public.suijin_rsearch_worker_v1(p_token text,p_id uuid default null,p_status int default null) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_worker_v1(p_token,p_id,p_status)$$;
do $$declare f record;begin for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'suijin_rsearch_%_v1' and n.nspname in ('private','public') loop execute format('revoke all on function %I.%I(%s) from public,anon,authenticated,service_role',f.nspname,f.proname,f.args);end loop;end$$;
grant execute on function private.suijin_rsearch_api_v1(text,uuid,jsonb),public.suijin_rsearch_api_v1(text,uuid,jsonb),private.suijin_rsearch_sub_v1(text,text,text,text),public.suijin_rsearch_sub_v1(text,text,text,text) to authenticated;
grant execute on function private.suijin_rsearch_worker_v1(text,uuid,int),public.suijin_rsearch_worker_v1(text,uuid,int) to service_role;


select cron.schedule('suijin-race-search-prod-v1','* * * * *','select private.suijin_rsearch_tick_v1();');
