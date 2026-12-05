-- SUIJIN shared-data migration: read-only preflight
-- SAFE: SELECT statements only. This file does not change production data or schema.
-- Run against a disposable staging project first. Never run DDL/backfill on production
-- until a separate staging environment has passed parity and rollback checks.

-- 1) Current source row counts and owner distribution.
select 'historical_motor_entries' as table_name, count(*) as row_count,
       count(distinct user_id) as owner_count
from public.historical_motor_entries
union all
select 'historical_racer_entries', count(*), count(distinct user_id)
from public.historical_racer_entries
union all
select 'race_payout_results', count(*), count(distinct user_id)
from public.race_payout_results
union all
select 'racer_master', count(*), count(distinct user_id)
from public.racer_master;

-- 2) Natural-key collision checks WITHOUT user_id.
-- Any nonzero result must be investigated before shared-table design/backfill.
select 'historical_motor_entries' as table_name, count(*) as duplicate_key_groups
from (
  select race_date, venue_code, race_no, lane
  from public.historical_motor_entries
  group by race_date, venue_code, race_no, lane
  having count(*) > 1
) d
union all
select 'historical_racer_entries', count(*)
from (
  select race_date, venue_code, race_no, lane
  from public.historical_racer_entries
  group by race_date, venue_code, race_no, lane
  having count(*) > 1
) d
union all
select 'race_payout_results', count(*)
from (
  select race_date, venue_code, race_no
  from public.race_payout_results
  group by race_date, venue_code, race_no
  having count(*) > 1
) d
union all
select 'racer_master', count(*)
from (
  select racer_registration_no
  from public.racer_master
  group by racer_registration_no
  having count(*) > 1
) d;

-- 3) Preserve exact deployed indexes/constraints for review.
select t.relname as table_name, i.relname as index_name,
       ix.indisprimary as is_primary, ix.indisunique as is_unique,
       pg_get_indexdef(ix.indexrelid) as index_definition
from pg_class t
join pg_index ix on t.oid = ix.indrelid
join pg_class i on i.oid = ix.indexrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public'
  and t.relname in (
    'historical_motor_entries','historical_racer_entries',
    'race_payout_results','racer_master',
    'racer_f_incidents','racer_f_incidents_enriched',
    'racer_incident_source_snapshots',
    'racer_shobugake_source_snapshots',
    'racer_f_period_summary','original_exhibition_collection_checks'
  )
order by t.relname, ix.indisprimary desc, ix.indisunique desc, i.relname;

-- 4) RLS policies on source tables. Shared copies must get explicit,
-- read-only authenticated policies and service-role-only write access.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'historical_motor_entries','historical_racer_entries',
    'race_payout_results','racer_master',
    'racer_f_incidents','racer_f_incidents_enriched',
    'racer_incident_source_snapshots',
    'racer_shobugake_source_snapshots',
    'racer_f_period_summary','original_exhibition_collection_checks'
  )
order by tablename, policyname;
