create or replace function private.suijin_rsearch_refresh_facts_v1(t timestamptz) returns integer language plpgsql set search_path='' as $$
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
create or replace function private.suijin_rsearch_evaluate_v1(boats jsonb,conds jsonb,logic text) returns jsonb language plpgsql immutable set search_path='' as $$
declare c jsonb; a numeric;b numeric;x numeric; ok boolean; hits int:=0;outv jsonb:='[]'::jsonb; metric text;op text;begin
 for c in select value from jsonb_array_elements(conds) loop
 metric:=c->>'metric';op:=c->>'op';a:=private.suijin_rsearch_num_v1(boats->(c->>'lane')->>metric);b:=private.suijin_rsearch_num_v1(boats->(c->>'other')->>metric);x:=(c->>'value')::numeric;
 ok:=coalesce(case op when 'gte' then a>=x when 'lte' then a<=x when 'eq' then a=x when 'faster' then b-a>=x when 'greater' then a-b>=x when 'slower' then a-b>=x end,false);
 if ok then hits:=hits+1;end if;
 outv:=outv||jsonb_build_array(c||jsonb_build_object('actual',a,'other_actual',b,'matched',ok));
 end loop;
 return jsonb_build_object('matched',case when logic='and' then hits=jsonb_array_length(conds) and hits>0 else hits>0 end,'evidence',outv);
end$$;
create or replace function private.suijin_rsearch_validate_v1(conds jsonb) returns void language plpgsql immutable set search_path='' as $$
declare c jsonb;v numeric;begin
 if jsonb_typeof(conds) is distinct from 'array' or jsonb_array_length(conds) not between 1 and 12 then raise exception '1 to 12 conditions required' using errcode='22023';end if;
 for c in select value from jsonb_array_elements(conds) loop
 if jsonb_typeof(c) is distinct from 'object' or coalesce(c->>'lane','')!~'^[1-6]$' or coalesce(c->>'metric','') not in ('avg_st','exhibition_st','exhibition_f','tilt','exhibition_time','straight_time','lap_time','half_lap_time','turn_time','course','course_starts','course_win','nige_rate','sashi_rate','makuri_rate','makuri_sashi_rate','nuki_rate','national_win','local_win','motor_top2','f_count','parts_changed','wind','wave') or coalesce(c->>'op','') not in ('gte','lte','eq','faster','slower','greater') then raise exception 'invalid condition' using errcode='22023';end if;
 v:=private.suijin_rsearch_num_v1(c->>'value');if v is null or abs(v)>10000 then raise exception 'invalid value' using errcode='22023';end if;
 if c->>'op' in ('faster','slower','greater') and (coalesce(c->>'other','')!~'^[1-6]$' or c->>'other'=c->>'lane' or v<0) then raise exception 'invalid comparison' using errcode='22023';end if;
 end loop;
end$$;