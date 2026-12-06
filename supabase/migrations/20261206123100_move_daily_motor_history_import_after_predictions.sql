-- Run motor history import after the daily prediction worker window.
-- 03:31 UTC = 12:31 JST. This avoids the 04:00-12:00 JST prediction-worker window.
select cron.unschedule(jobid)
from cron.job
where jobname = 'daily-motor-history-import';

select cron.schedule(
  'daily-motor-history-import',
  '31 3 * * *',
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
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);