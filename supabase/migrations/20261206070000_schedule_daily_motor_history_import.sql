-- Run the previous day's BOAT MOTOR LAB motor history import every morning at 07:00 JST.
-- pg_cron uses UTC by default, so 22:00 UTC on the previous day is 07:00 JST.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'race_result_sync_cron_token'
  ) then
    raise exception 'Required Vault secret race_result_sync_cron_token is missing';
  end if;
end
$$;

select cron.unschedule(jobid)
from cron.job
where jobname = 'daily-motor-history-import';

select cron.schedule(
  'daily-motor-history-import',
  '0 22 * * *',
  $job$
    select net.http_post(
      url := 'https://lampwxgrkrxjszmeodls.supabase.co/functions/v1/auto-import-motor-history',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-token', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'race_result_sync_cron_token'
          limit 1
        )
      ),
      body := '{}'::jsonb
    );
  $job$
);
