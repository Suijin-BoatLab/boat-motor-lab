create table if not exists public.motor_maintenance_source_events (
 id uuid primary key default gen_random_uuid(),
 venue_code integer not null,
 venue_name text not null,
 motor_number integer not null,
 maintenance_date date not null,
 maintenance_type text not null default '部品交換・中間整備',
 maintenance_detail text not null,
 racer_name text,
 racer_registration_no text,
 race_no integer,
 lane integer,
 source text not null default 'kyoteibiyori_daily',
 source_url text not null,
 source_payload jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists motor_maintenance_source_events_motor_date_idx on public.motor_maintenance_source_events(venue_code,motor_number,maintenance_date desc);
create index if not exists motor_maintenance_source_events_date_idx on public.motor_maintenance_source_events(maintenance_date desc);
create unique index if not exists motor_maintenance_source_events_dedupe_idx on public.motor_maintenance_source_events(venue_code,motor_number,maintenance_date,maintenance_detail,(coalesce(racer_registration_no,'')));
alter table public.motor_maintenance_source_events enable row level security;
drop policy if exists "authenticated can read public motor maintenance source events" on public.motor_maintenance_source_events;
create policy "authenticated can read public motor maintenance source events" on public.motor_maintenance_source_events for select to authenticated using (true);
grant select on public.motor_maintenance_source_events to authenticated;
