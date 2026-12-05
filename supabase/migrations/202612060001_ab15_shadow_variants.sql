-- Development-only migration draft: A/B4 expanded 15-point shadow variants.
-- Do not apply to the production project until development verification is complete.
begin;

alter table public.suijin_shadow_prediction_trials
  drop constraint if exists suijin_shadow_prediction_trials_variant_check;

alter table public.suijin_shadow_prediction_trials
  add constraint suijin_shadow_prediction_trials_variant_check
  check (variant = any (array[
    'A'::text, 'B4'::text, 'B1'::text,
    'A15'::text, 'A15_EXTRA'::text,
    'B415'::text, 'B415_EXTRA'::text
  ]));

commit;

-- Existing unique key (user_id, race_date, venue_code, race_no, variant)
-- already isolates the four new variant records. Existing A/B4/B1 rows are
-- not updated, deleted, or rewritten. RLS policies remain unchanged.
