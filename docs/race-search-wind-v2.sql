create or replace function private.suijin_rsearch_wind_dir_v1(n numeric,label text,speed numeric) returns integer language sql immutable set search_path='' as $$
select case when speed=0 or n=17 or label='無風' then 5 when n between 3 and 7 then 1 when n between 11 and 15 then 2 when n in (1,2,16) then 3 when n in (8,9,10) then 4 when label='追い風' then 1 when label in ('向かい風','向い風') then 2 when label='右横風' then 3 when label='左横風' then 4 when label='横風' then 6 end
$$;
revoke all on function private.suijin_rsearch_wind_dir_v1(numeric,text,numeric) from public,anon,authenticated,service_role;

create or replace function private.suijin_rsearch_refresh_facts_v1(t timestamptz) returns integer language plpgsql set search_path='' as $$
declare d date:=(t at time zone 'Asia/Tokyo')::date;n int;
begin
 perform private.suijin_rsearch_refresh_course_v1(d);
 with schedules as materialized (select * from public.shared_odds_race_schedule s where s.race_date=d and s.deadline_at>t and s.deadline_at<=t+interval '45 minutes' and not exists(select 1 from public.suijin_post_exhibition_withdrawals_v1 w where (w.race_date,w.venue_code,w.race_no)=(s.race_date,s.venue_code,s.race_no))),
 latest as (select distinct on (h.venue_code,h.race_no,h.lane) h.*,s.deadline_at from schedules s join public.historical_motor_entries h on (h.race_date,h.venue_code,h.race_no)=(s.race_date,s.venue_code,s.race_no) join public.suijin_admins a on a.user_id=h.user_id where h.imported_at<=t and h.imported_at<s.deadline_at and h.exhibition_time>0 and h.lane between 1 and 6 and h.source_name like 'boatraceopenapi-v1%' order by h.venue_code,h.race_no,h.lane,h.imported_at desc,h.id desc),
 expanded as (select l.*,private.suijin_rsearch_num_v1(source_data#>>'{preview,course_number}') course from latest l),
 valueset as (select e.*,jsonb_strip_nulls(jsonb_build_object('avg_st',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,average_start_timing}'),'exhibition_st',case when exhibition_st_is_f is false and exhibition_st>=0 then exhibition_st end,'exhibition_f',case when exhibition_st_is_f then 1 when exhibition_st is not null then 0 end,'tilt',private.suijin_rsearch_num_v1(coalesce(e.source_data#>>'{preview,tilt_adjustment}',e.source_data->>'tilt_adjustment')),'exhibition_time',exhibition_time,'straight_time',nullif(straight_time,0),'lap_time',nullif(lap_time,0),'half_lap_time',nullif(half_lap_time,0),'turn_time',nullif(turn_time,0),'course',case when e.course between 1 and 6 then e.course end,'national_win',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,national_win_rate}'),'local_win',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,local_win_rate}'),'motor_top2',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,motor_top_2_percent}'),'f_count',private.suijin_rsearch_num_v1(e.source_data#>>'{racer,flying_count}'),'parts_changed',case when jsonb_typeof(e.source_data#>'{preview,parts}')='array' then case when jsonb_array_length(e.source_data#>'{preview,parts}')>0 then 1 else 0 end end,'wind',w.wind_speed,'wind_dir',private.suijin_rsearch_wind_dir_v1(w.dir,w.label,w.wind_speed),'wave',w.wave_height))||coalesce(c.metrics,'{}'::jsonb) metrics from expanded e left join private.suijin_rsearch_course_v1 c on c.day=d and c.registration=e.racer_registration_no and c.course=e.course left join lateral (
 select z.wind_speed,z.wave_height,z.dir,z.label from (
  select h.wind_speed,h.wave_height,h.wind_direction_number::numeric dir,null::text label,h.fetched_at stamp,2 priority from public.historical_weather_entries h where (h.race_date,h.venue_code,h.race_no)=(e.race_date,e.venue_code,e.race_no) and h.fetched_at<=t and h.fetched_at<e.deadline_at and h.source_name like 'boatraceopenapi-v1%' and h.source_name not ilike '%result%'
  union all
  select coalesce(private.suijin_rsearch_num_v1(p.input_snapshot#>>'{race_search_weather,wind_speed}'),private.suijin_rsearch_num_v1(p.input_snapshot->>'wind_speed')),coalesce(private.suijin_rsearch_num_v1(p.input_snapshot#>>'{race_search_weather,wave_height}'),private.suijin_rsearch_num_v1(p.input_snapshot->>'wave_height')),private.suijin_rsearch_num_v1(p.input_snapshot#>>'{race_search_weather,wind_direction_number}'),p.input_snapshot->>'wind_direction',p.created_at,1 from public.race_prediction_trials p join public.suijin_admins a using(user_id) where (p.race_date,p.venue_code,p.race_no)=(e.race_date,e.venue_code,e.race_no) and p.engine_version='standard_post_exhibition_v1' and p.forecast_snapshot->>'source'='suijin-post-exhibition-worker' and p.created_at<=t and p.created_at<e.deadline_at
 ) z where z.wind_speed is not null or z.dir is not null or z.label is not null or z.wave_height is not null order by z.stamp desc,z.priority desc limit 1
) w on true)
 insert into private.suijin_rsearch_facts_v1(day,venue,race,venue_name,deadline,observed_at,boats)
 select d,venue_code,race_no,max(venue_name),max(deadline_at),t,jsonb_object_agg(lane::text,metrics) from valueset group by venue_code,race_no having count(*)=6
 on conflict(day,venue,race) do update set venue_name=excluded.venue_name,deadline=excluded.deadline,observed_at=excluded.observed_at,boats=excluded.boats;
 get diagnostics n=row_count;return n;
end$$;
create or replace function private.suijin_rsearch_evaluate_v1(boats jsonb,conds jsonb,logic text) returns jsonb language plpgsql immutable set search_path='' as $$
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
create or replace function private.suijin_rsearch_validate_v1(conds jsonb) returns void language plpgsql immutable set search_path='' as $$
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