CREATE OR REPLACE FUNCTION public.suijin_shared_motor_recent_runs(p_venue_code smallint, p_start_date date, p_end_date date, p_before_race_no smallint, p_motor_numbers integer[])
 RETURNS TABLE(motor_number integer, run_number bigint, race_date date, race_no smallint, lane smallint, racer_name text, racer_class text, exhibition_time numeric, exhibition_rank numeric, actual_course smallint, finish_label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with gate as (
select max(g.motor_start_date) generation from public.suijin_motor_generation_dates g
where g.venue_code=p_venue_code and g.motor_start_date<=p_end_date
having auth.uid() is not null and exists(select 1 from public.suijin_members m where m.user_id=auth.uid() and m.status='active')
and p_venue_code between 1 and 24 and p_before_race_no between 1 and 12 and cardinality(p_motor_numbers) between 1 and 6 and p_end_date<=(now() at time zone 'Asia/Tokyo')::date
), existing_m as (
select h.race_date,h.race_no,h.lane,min(h.motor_number)::integer motor_number,min(h.racer_registration_no) reg,min(h.racer_name) racer_name,min(h.racer_class) racer_class,min(h.exhibition_time) exhibition_time,null::smallint official_course,null::text official_finish
from public.historical_motor_entries h cross join gate g
where h.venue_code=p_venue_code and h.race_date>=greatest(g.generation,p_start_date) and g.generation is not null and (h.race_date,h.race_no)<(p_end_date,p_before_race_no)
and h.source_name='boatraceopenapi-v1+boatcast-original-exhibition'
group by h.race_date,h.race_no,h.lane
having count(distinct h.motor_number)=1 and count(distinct h.racer_registration_no)=1 and bool_and(h.racer_registration_no ~ '^[0-9]{4}$' and h.motor_number>0) and count(distinct h.exhibition_time)<=1
), m as (
select * from existing_m
union all
select l.race_date,l.race_no,l.lane,l.motor_number,l.racer_registration_no,l.racer_name,l.racer_class,l.exhibition_time,l.actual_course,l.finish_label
from private.suijin_lzh_verified_candidates_v1 l cross join gate g
where l.venue_code=p_venue_code and g.generation is not null and l.motor_start_date=g.generation
and l.race_date>=greatest(g.generation,p_start_date) and (l.race_date,l.race_no)<(p_end_date,p_before_race_no)
and not exists(select 1 from existing_m e where (e.race_date,e.race_no,e.lane)=(l.race_date,l.race_no,l.lane))
), ranked as (
select m.*,case when exhibition_time is not null and count(exhibition_time) over(partition by race_date,race_no)=6 then rank() over(partition by race_date,race_no order by exhibition_time)::numeric end exhibition_rank from m
), chosen as (
select r.*,row_number() over(partition by r.motor_number order by r.race_date desc,r.race_no desc,r.lane) run_number from ranked r where r.motor_number=any(p_motor_numbers)
)
select c.motor_number,c.run_number,c.race_date,c.race_no,c.lane,c.racer_name,case c.racer_class when '1' then 'A1' when '2' then 'A2' when '3' then 'B1' when '4' then 'B2' else c.racer_class end,c.exhibition_time,c.exhibition_rank,
coalesce(case when rr.courses=1 then rr.course end,c.official_course),coalesce(case when rr.ranks=1 then rr.finish::text end,case when c.official_finish ~ '^0?[1-6]$' then (c.official_finish::integer)::text end)
from chosen c left join lateral (select count(distinct r.actual_course) courses,min(r.actual_course) course,count(distinct r.finish_rank) ranks,min(r.finish_rank) finish from public.historical_racer_entries r where r.venue_code=p_venue_code and r.race_date=c.race_date and r.race_no=c.race_no and r.lane=c.lane and r.racer_registration_no=c.reg and r.source_name in ('boatraceopenapi-v1-auto','boatraceopenapi-v1-backfill','boatraceopenapi-v1-history','stored-race-result-backfill')) rr on true
where c.run_number<=10 order by c.motor_number,c.run_number
$function$
;
