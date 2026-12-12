create table private.suijin_lzh_daily_v1(race_date date primary key, b_sha256 text not null, k_sha256 text not null, b_archive bytea not null,k_archive bytea not null, parsed_count integer not null, saved_at timestamptz default now());
create table private.suijin_lzh_rows_v1(race_date date not null references private.suijin_lzh_daily_v1, venue smallint not null, race_no smallint not null,lane smallint not null, payload jsonb not null,status text not null,motor_start_date date,primary key(race_date,venue,race_no,lane));
alter table private.suijin_lzh_daily_v1 enable row level security;
alter table private.suijin_lzh_rows_v1 enable row level security;
revoke all on private.suijin_lzh_daily_v1, private.suijin_lzh_rows_v1 from public,anon,authenticated;
create function private.suijin_lzh_ingest_v1(d date,b bytea,k bytea,items jsonb) returns integer language plpgsql set search_path='' as $$
declare n integer;
begin
if d >= (now() at time zone 'Asia/Tokyo')::date then raise exception 'completed dates only'; end if;
insert into private.suijin_lzh_daily_v1 values(d,encode(sha256(b),'hex'),encode(sha256(k),'hex'),b,k,jsonb_array_length(items),now()) on conflict do nothing;
if not found then return 0; end if;
insert into private.suijin_lzh_rows_v1
select d,x.venue,x.race_no,x.lane,to_jsonb(x),
case when x.issue is not null then 'quarantine:'||x.issue
when exists(select 1 from public.historical_racer_entries h where (h.race_date,h.venue_code,h.race_no,h.lane)=(d,x.venue,x.race_no,x.lane) and h.racer_registration_no is distinct from x.reg) then 'quarantine:registration'
when exists(select 1 from public.historical_motor_entries h where (h.race_date,h.venue_code,h.race_no,h.lane)=(d,x.venue,x.race_no,x.lane) and (h.racer_registration_no is distinct from x.reg or h.motor_number is distinct from x.motor)) then 'quarantine:existing_conflict'
when g.motor_start_date is null or d<g.motor_start_date then 'quarantine:generation'
when exists(select 1 from public.historical_motor_entries h where (h.race_date,h.venue_code,h.race_no,h.lane)=(d,x.venue,x.race_no,x.lane)) then 'existing'
else 'missing_candidate' end,g.motor_start_date
from jsonb_to_recordset(items) x(venue smallint,race_no smallint,lane smallint,reg text,motor integer,racer_class text,name text,exhibition numeric,course integer,finish text,issue text)
left join lateral(select max(motor_start_date) motor_start_date from (select motor_start_date from public.suijin_motor_generation_dates where venue_code=x.venue union all select motor_start_date from public.suijin_motor_reset_confirmations where venue_code=x.venue) a) g on true;
get diagnostics n=row_count; return n;
end $$;
revoke all on function private.suijin_lzh_ingest_v1(date,bytea,bytea,jsonb) from public,anon,authenticated;