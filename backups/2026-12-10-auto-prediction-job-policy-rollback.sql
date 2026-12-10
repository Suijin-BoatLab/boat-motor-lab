-- Rollback for common prediction job policy migration
alter policy auto_prediction_jobs_insert_own on public.auto_prediction_jobs with check (auth.uid() = user_id);
alter policy auto_prediction_jobs_update_own on public.auto_prediction_jobs using (auth.uid() = user_id) with check (auth.uid() = user_id);
