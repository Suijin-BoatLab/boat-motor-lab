
create table private.suijin_rsearch_rules_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null,name text not null,boat int not null check(boat between 1 and 6),logic text not null check(logic in ('and','or')),conditions jsonb not null,enabled boolean not null default true,notify boolean not null default false,version int not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index on private.suijin_rsearch_rules_v1(user_id);
create table private.suijin_rsearch_course_v1(day date not null,registration text not null,course int not null,metrics jsonb not null,primary key(day,registration,course));
create table private.suijin_rsearch_course_days_v1(day date primary key,created_at timestamptz not null default now());
create table private.suijin_rsearch_facts_v1(day date not null,venue int not null,race int not null,venue_name text,deadline timestamptz not null,observed_at timestamptz not null,boats jsonb not null,primary key(day,venue,race));
create table private.suijin_rsearch_matches_v1(rule_id uuid not null references private.suijin_rsearch_rules_v1(id) on delete cascade,version int not null,day date not null,venue int not null,race int not null,venue_name text,deadline timestamptz not null,matched_at timestamptz not null default now(),evidence jsonb not null,primary key(rule_id,version,day,venue,race));
create table private.suijin_rsearch_subs_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null,endpoint text unique not null,p256dh text not null,auth_key text not null,enabled boolean not null default true,updated_at timestamptz not null default now());
create table private.suijin_rsearch_delivery_v1(id uuid primary key default gen_random_uuid(),sub_id uuid not null references private.suijin_rsearch_subs_v1(id) on delete cascade,rule_id uuid not null,version int not null,day date not null,venue int not null,race int not null,title text not null,body text not null,deadline timestamptz not null,status text not null default 'queued',created_at timestamptz default now(),finished_at timestamptz,http_status int,unique(sub_id,rule_id,day,venue,race));
do $$declare t text;begin foreach t in array array['rules','course','course_days','facts','matches','subs','delivery'] loop execute format('alter table private.suijin_rsearch_%s_v1 enable row level security',t);execute format('revoke all on private.suijin_rsearch_%s_v1 from public,anon,authenticated,service_role',t);end loop;end$$;
create function private.suijin_rsearch_allowed_v1(u uuid) returns boolean language sql stable set search_path='' as $$select u is not null and (exists(select 1 from public.suijin_admins where user_id=u) or exists(select 1 from public.suijin_members where user_id=u and status='active'))$$;
create function private.suijin_rsearch_num_v1(v text) returns numeric language sql immutable set search_path='' as $$select case when v~'^-?[0-9]+([.][0-9]+)?$' and length(v)<16 then v::numeric end$$;
create function private.suijin_rsearch_refresh_course_v1(d date) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from private.suijin_rsearch_course_days_v1 where day=d) then return;end if;
 insert into private.suijin_rsearch_course_v1
 with trusted as (select h.race_date,h.venue_code,h.race_no,h.lane,h.racer_registration_no,h.actual_course,h.finish_rank,case when h.finish_rank=1 then h.decision_method end method from public.historical_racer_entries h join public.suijin_admins a using(user_id) where h.source_name in ('boatraceopenapi-v1-history','boatraceopenapi-v1-auto','boatraceopenapi-v1-backfill','stored-race-result-backfill','boatracecsv-public','boatrace-db.jp-api') and h.race_date>=(d-interval '6 months')::date and h.race_date<d),
 dedup as (select max(racer_registration_no) reg,max(actual_course) course,max(finish_rank) rank,max(method) method from trusted group by race_date,venue_code,race_no,lane having count(distinct row(racer_registration_no,actual_course,finish_rank,method))=1)
 select d,reg,course,jsonb_build_object('course_starts',count(*),'course_win',round(100.0*count(*) filter(where rank=1)/count(*),1),'nige_rate',round(100.0*count(*) filter(where rank=1 and method='逃げ')/count(*),1),'sashi_rate',round(100.0*count(*) filter(where rank=1 and method='差し')/count(*),1),'makuri_rate',round(100.0*count(*) filter(where rank=1 and method='まくり')/count(*),1),'makuri_sashi_rate',round(100.0*count(*) filter(where rank=1 and method='まくり差し')/count(*),1),'nuki_rate',round(100.0*count(*) filter(where rank=1 and method='抜き')/count(*),1))
 from dedup where reg is not null and course between 1 and 6 and rank is not null group by reg,course on conflict do nothing;
 insert into private.suijin_rsearch_course_days_v1(day) values(d) on conflict do nothing;
end$$;
create function private.suijin_rsearch_refresh_facts_v1(t timestamptz) returns integer language plpgsql set search_path='' as $$
declare d date:=(t at time zone 'Asia/Tokyo')::date;n int;
begin
 perform private.suijin_rsearch_refresh_course_v1(d);
 with schedules as materialized (select * from public.shared_odds_race_schedule s where s.race_date=d and s.deadline_at>t and s.deadline_at<=t+interval '45 minutes' and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(s.race_date,s.venue_code,s.race_no))),
 latest as (select distinct on (h.venue_code,h.race_no,h.lane) h.*,s.deadline_at from schedules s join public.historical_motor_entries h on (h.race_date,h.venue_code,h.race_no)=(s.race_date,s.venue_code,s.race_no) join public.suijin_admins a on a.user_id=h.user_id where h.imported_at<=t and h.imported_at<s.deadline_at and h.exhibition_time>0 and h.lane between 1 and 6 and h.source_name like 'boatraceopenapi-v1%' order by h.venue_code,h.race_no,h.lane,h.imported_at desc,h.id desc),
 expanded as (select l.*,private.suijin_rsearch_num_v1(source_data#>>'{preview,course_number}') course from latest l),
 valueset as (select e.*,jsonb_strip_nulls(jsonb_build_object('avg_st',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,average_start_timing}'),'exhibition_st',case when exhibition_st_is_f is false and exhibition_st>=0 then exhibition_st end,'exhibition_f',case when exhibition_st_is_f then 1 when exhibition_st is not null then 0 end,'tilt',private.suijin_rsearch_num_v1(coalesce(e.source_data#>>'{preview,tilt_adjustment}',e.source_data->>'tilt_adjustment')),'exhibition_time',exhibition_time,'straight_time',nullif(straight_time,0),'lap_time',nullif(lap_time,0),'half_lap_time',nullif(half_lap_time,0),'turn_time',nullif(turn_time,0),'course',case when e.course between 1 and 6 then e.course end,'national_win',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,national_win_rate}'),'local_win',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,local_win_rate}'),'motor_top2',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,motor_top_2_percent}'),'f_count',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,flying_count}'),'parts_changed',case when jsonb_typeof(e.source_data#>'{preview,parts}')='array' then case when jsonb_array_length(e.source_data#>'{preview,parts}')>0 then 1 else 0 end end,'wind',w.wind_speed,'wave',w.wave_height))||coalesce(c.metrics,'{}'::jsonb) metrics from expanded e left join private.suijin_rsearch_course_v1 c on c.day=d and c.registration=e.racer_registration_no and c.course=e.course left join public.historical_weather_entries w on (w.race_date,w.venue_code,w.race_no)=(e.race_date,e.venue_code,e.race_no) and w.fetched_at<=t and w.fetched_at<e.deadline_at)
 insert into private.suijin_rsearch_facts_v1(day,venue,race,venue_name,deadline,observed_at,boats)
 select d,venue_code,race_no,max(venue_name),max(deadline_at),t,jsonb_object_agg(lane::text,metrics) from valueset group by venue_code,race_no having count(*)=6
 on conflict(day,venue,race) do update set venue_name=excluded.venue_name,deadline=excluded.deadline,observed_at=excluded.observed_at,boats=excluded.boats;
 get diagnostics n=row_count;return n;
end$$;
create function private.suijin_rsearch_evaluate_v1(boats jsonb,conds jsonb,logic text) returns jsonb language plpgsql immutable set search_path='' as $$
declare c jsonb; a numeric;b numeric;x numeric; ok boolean; hits int:=0;outv jsonb:='[]'::jsonb; metric text;op text;begin
 for c in select value from jsonb_array_elements(conds) loop
 metric:=c->>'metric';op:=c->>'op';a:=private.suijin_rsearch_num_v1(boats->(c->>'lane')->>metric);b:=private.suijin_rsearch_num_v1(boats->(c->>'other')->>metric);x:=(c->>'value')::numeric;
 ok:=coalesce(case op when 'gte' then a>=x when 'lte' then a<=x when 'eq' then a=x when 'faster' then b-a>=x when 'greater' then a-b>=x when 'slower' then a-b>=x end,false);
 if ok then hits:=hits+1;end if;
 outv:=outv||jsonb_build_array(c||jsonb_build_object('actual',a,'other_actual',b,'matched',ok));
 end loop;
 return jsonb_build_object('matched',case when logic='and' then hits=jsonb_array_length(conds) and hits>0 else hits>0 end,'evidence',outv);
end$$;
create function private.suijin_rsearch_validate_v1(conds jsonb) returns void language plpgsql immutable set search_path='' as $$
declare c jsonb;v numeric;begin
 if jsonb_typeof(conds) is distinct from 'array' or jsonb_array_length(conds) not between 1 and 12 then raise exception '1 to 12 conditions required' using errcode='22023';end if;
 for c in select value from jsonb_array_elements(conds) loop
 if jsonb_typeof(c) is distinct from 'object' or coalesce(c->>'lane','')!~'^[1-6]$' or coalesce(c->>'metric','') not in ('avg_st','exhibition_st','exhibition_f','tilt','exhibition_time','straight_time','lap_time','half_lap_time','turn_time','course','course_starts','course_win','nige_rate','sashi_rate','makuri_rate','makuri_sashi_rate','nuki_rate','national_win','local_win','motor_top2','f_count','parts_changed','wind','wave') or coalesce(c->>'op','') not in ('gte','lte','eq','faster','slower','greater') then raise exception 'invalid condition' using errcode='22023';end if;
 v:=private.suijin_rsearch_num_v1(c->>'value');if v is null or abs(v)>10000 then raise exception 'invalid value' using errcode='22023';end if;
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
 return jsonb_build_object('rules',coalesce((select jsonb_agg(to_jsonb(r2)-'user_id' order by r2.created_at) from private.suijin_rsearch_rules_v1 r2 where user_id=u),'[]'::jsonb),'matches',coalesce((select jsonb_agg(jsonb_build_object('rule_id',r2.id,'name',r2.name,'boat',r2.boat,'venue',f.venue,'venue_name',f.venue_name,'race',f.race,'deadline',f.deadline,'evidence',m->'evidence') order by f.deadline) from private.suijin_rsearch_rules_v1 r2 cross join private.suijin_rsearch_facts_v1 f cross join lateral private.suijin_rsearch_evaluate_v1(f.boats,r2.conditions,r2.logic) m where r2.user_id=u and r2.enabled and f.deadline>now() and f.observed_at>now()-interval '3 minutes' and (m->>'matched')::boolean and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(f.day,f.venue,f.race))),'[]'::jsonb),'last_scan',(select max(observed_at) from private.suijin_rsearch_facts_v1));
 else raise exception 'unknown action' using errcode='22023';end if;
end$$;
create function public.suijin_rsearch_api_v1(action text,p_id uuid default null,p_rule jsonb default null) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_api_v1(action,p_id,p_rule)$$;
create function private.suijin_rsearch_sub_v1(action text,p_endpoint text,p_p256dh text,p_auth text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();k text;begin
 if not private.suijin_rsearch_allowed_v1(u) then raise exception 'active member required' using errcode='42501';end if;
 select public_key into k from private.suijin_push_dev_config_v1 where singleton;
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
 select r.id,r.version,f.day,f.venue,f.race,f.venue_name,f.deadline,m->'evidence' from private.suijin_rsearch_rules_v1 r cross join private.suijin_rsearch_facts_v1 f cross join lateral private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic) m where r.enabled and private.suijin_rsearch_allowed_v1(r.user_id) and f.deadline>t and f.observed_at>=t-interval '2 minutes' and (m->>'matched')::boolean and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(f.day,f.venue,f.race)) on conflict do nothing;
 insert into private.suijin_rsearch_delivery_v1(sub_id,rule_id,version,day,venue,race,title,body,deadline)
 select s.id,r.id,r.version,m.day,m.venue,m.race,'レース検索｜'||r.name,m.venue_name||' '||m.race||'R ／ 注目 '||r.boat||'号艇 ／ 締切 '||to_char(f.deadline at time zone 'Asia/Tokyo','HH24:MI'),f.deadline
 from private.suijin_rsearch_matches_v1 m join private.suijin_rsearch_rules_v1 r on r.id=m.rule_id and r.version=m.version join private.suijin_rsearch_subs_v1 s on s.user_id=r.user_id join private.suijin_rsearch_facts_v1 f on (f.day,f.venue,f.race)=(m.day,m.venue,m.race) where r.enabled and r.notify and s.enabled and f.deadline>clock_timestamp() and f.observed_at>=t-interval '2 minutes' and private.suijin_rsearch_allowed_v1(r.user_id) and (private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic)->>'matched')::boolean and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(f.day,f.venue,f.race)) on conflict do nothing;
 update private.suijin_rsearch_delivery_v1 set status='expired',finished_at=now() where status in ('queued','claimed') and deadline<=now();
 if exists(select 1 from private.suijin_rsearch_delivery_v1 where status='queued' and deadline>now()) then perform net.http_post(url:='https://czvszhezzeksfftlorbz.supabase.co/functions/v1/suijin-race-search-push-dev-v1',headers:=jsonb_build_object('Content-Type','application/json','x-push-token',(select decrypted_secret from vault.decrypted_secrets where name='suijin_push_dev_cron_v1')),body:='{}'::jsonb,timeout_milliseconds:=15000);end if;
 return n;end$$;
create function private.suijin_rsearch_worker_v1(p_token text,p_id uuid,p_status int) returns jsonb language plpgsql security definer set search_path='' as $$
declare k private.suijin_push_dev_config_v1%rowtype; jobs jsonb; exp timestamptz;begin
 if p_token is null or p_token is distinct from (select decrypted_secret from vault.decrypted_secrets where name='suijin_push_dev_cron_v1') then raise exception 'denied' using errcode='42501';end if;
 if p_id is not null and p_status is null then
 select f.deadline into exp from private.suijin_rsearch_delivery_v1 j join private.suijin_rsearch_subs_v1 s on s.id=j.sub_id join private.suijin_rsearch_rules_v1 r on r.id=j.rule_id and r.version=j.version and r.user_id=s.user_id join private.suijin_rsearch_facts_v1 f on (f.day,f.venue,f.race)=(j.day,j.venue,j.race) where j.id=p_id and j.status='claimed' and j.deadline>now() and f.deadline>now() and f.observed_at>now()-interval '3 minutes' and s.enabled and r.enabled and r.notify and private.suijin_rsearch_allowed_v1(s.user_id) and (private.suijin_rsearch_evaluate_v1(f.boats,r.conditions,r.logic)->>'matched')::boolean and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(f.day,f.venue,f.race));
 if exp is null then update private.suijin_rsearch_delivery_v1 set status='expired',finished_at=now() where id=p_id and status='claimed';return jsonb_build_object('allowed',false);end if;return jsonb_build_object('allowed',true,'expires_at',exp);
 elsif p_id is not null then update private.suijin_rsearch_delivery_v1 set status=case when p_status between 200 and 299 then 'accepted' else 'failed' end,http_status=p_status,finished_at=now() where id=p_id and status='claimed';if p_status in (404,410) then update private.suijin_rsearch_subs_v1 set enabled=false where id=(select sub_id from private.suijin_rsearch_delivery_v1 where id=p_id);end if;return '{}'::jsonb;end if;
 select * into strict k from private.suijin_push_dev_config_v1 where singleton;
 with taken as (select id from private.suijin_rsearch_delivery_v1 where status='queued' and deadline>now() order by created_at limit 25 for update skip locked), changed as (update private.suijin_rsearch_delivery_v1 j set status='claimed' from taken where j.id=taken.id returning j.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key,'title',j.title,'body',j.body,'expires_at',j.deadline,'tag','rsearch:'||j.rule_id||':'||j.day||':'||j.venue||':'||j.race)),'[]'::jsonb) into jobs from changed j join private.suijin_rsearch_subs_v1 s on s.id=j.sub_id;
 return jsonb_build_object('public_key',k.public_key,'private_key',(select decrypted_secret from vault.decrypted_secrets where id=k.secret_id),'jobs',jobs);
end$$;
create function public.suijin_rsearch_worker_v1(p_token text,p_id uuid default null,p_status int default null) returns jsonb language sql set search_path='' as $$select private.suijin_rsearch_worker_v1(p_token,p_id,p_status)$$;
do $$declare f record;begin for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'suijin_rsearch_%_v1' and n.nspname in ('private','public') loop execute format('revoke all on function %I.%I(%s) from public,anon,authenticated,service_role',f.nspname,f.proname,f.args);end loop;end$$;
grant execute on function private.suijin_rsearch_api_v1(text,uuid,jsonb),public.suijin_rsearch_api_v1(text,uuid,jsonb),private.suijin_rsearch_sub_v1(text,text,text,text),public.suijin_rsearch_sub_v1(text,text,text,text) to authenticated;
grant execute on function private.suijin_rsearch_worker_v1(text,uuid,int),public.suijin_rsearch_worker_v1(text,uuid,int) to service_role;

select cron.schedule('suijin-race-search-dev-v1','* * * * *','select private.suijin_rsearch_tick_v1();');