create table private.suijin_lzh_fetch_cache_v1(race_date date not null,kind text not null check(kind in ('B','K')),archive bytea not null, fetched_at timestamptz not null default now(),primary key(race_date,kind));
alter table private.suijin_lzh_fetch_cache_v1 enable row level security;
revoke all on private.suijin_lzh_fetch_cache_v1 from public,anon,authenticated;
create function private.suijin_lzh_fetch_v1(d date) returns integer language plpgsql set search_path='' as $$
declare k text; r extensions.http_response; n integer:=0; b bytea;
begin
if d >= (now() at time zone 'Asia/Tokyo')::date then raise exception 'completed dates only'; end if;
if not pg_try_advisory_xact_lock(712121, (d-date '2000-01-01')) then return 0; end if;
if exists(select 1 from private.suijin_lzh_daily_v1 where race_date=d) then return 0; end if;
foreach k in array array['B','K'] loop
if exists(select 1 from private.suijin_lzh_fetch_cache_v1 where race_date=d and kind=k) then continue; end if;
if k='K' then perform pg_sleep(5); end if;
select * into r from extensions.http_get('https://www1.mbrace.or.jp/od2/'||k||'/'||to_char(d,'YYYYMM')||'/'||lower(k)||to_char(d,'YYMMDD')||'.lzh');
if r.status<>200 or r.content_type not like 'application/%lzh%' then continue; end if;
b:=extensions.text_to_bytea(r.content);
if octet_length(b) between 20 and 2000000 then
insert into private.suijin_lzh_fetch_cache_v1 values(d,k,b,now()) on conflict do nothing;
n:=n+1;
end if;
end loop; return n;
end $$;
revoke all on function private.suijin_lzh_fetch_v1(date) from public,anon,authenticated;;
select cron.schedule('suijin-lzh-fetch-dev-v1','30 15 * * *', $$select private.suijin_lzh_fetch_v1((now() at time zone 'Asia/Tokyo')::date-1)$$);
