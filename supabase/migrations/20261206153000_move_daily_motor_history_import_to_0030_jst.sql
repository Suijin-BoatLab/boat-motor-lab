-- Run the previous day's motor-history import at 00:30 JST.
-- Supabase pg_cron uses UTC: 15:30 UTC = 00:30 JST on the following day.
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'daily-motor-history-import'),
  schedule := '30 15 * * *'
);
