-- DESIGN ONLY: do not apply to the production Supabase project yet.
-- Additive storage for post-exhibition reevaluations.
-- Intentionally separate from race_prediction_trials and auto_prediction_jobs.

create table if not exists public.race_post_exhibition_trials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  race_date date not null,
  venue_code smallint not null,
  venue_name text,
  race_no smallint not null check (race_no between 1 and 12),
  revision_no integer not null default 1 check (revision_no > 0),
  engine_version text not null default 'standard_post_exhibition_v1',
  status text not null default 'completed'
    check (status in ('completed', 'insufficient_data', 'failed')),
  source_snapshot jsonb not null default '{}'::jsonb,
  input_snapshot jsonb not null default '{}'::jsonb,
  boat_rankings jsonb not null default '[]'::jsonb,
  scenario_snapshot jsonb not null default '{}'::jsonb,
  bet_combinations text[] not null default '{}',
  unit_stake_yen integer not null default 100 check (unit_stake_yen > 0),
  investment_yen integer not null default 0 check (investment_yen >= 0),
  forecast_snapshot jsonb not null default '{}'::jsonb,
  evaluated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint race_post_exhibition_trials_race_revision_key
    unique (user_id, race_date, venue_code, race_no, revision_no)
);

create index if not exists race_post_exhibition_trials_user_race_idx
  on public.race_post_exhibition_trials
  (user_id, race_date, venue_code, race_no, revision_no desc);

alter table public.race_post_exhibition_trials enable row level security;

create policy "Users can read their own post exhibition trials"
  on public.race_post_exhibition_trials for select
  using (auth.uid() = user_id);

create policy "Users can insert their own post exhibition trials"
  on public.race_post_exhibition_trials for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own post exhibition trials"
  on public.race_post_exhibition_trials for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- No delete policy by design: retain audit history.
