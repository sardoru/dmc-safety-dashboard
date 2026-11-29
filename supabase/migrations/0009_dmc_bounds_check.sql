-- ════════════════════════════════════════════════════════════════════════════
-- Core Downtown Memphis Safety Dashboard — 0009: DMC district coordinate guard
--
--   • Enforces the Downtown Memphis Commission (CBID) bounding envelope on
--     new and updated rows in `public.reports`.
--   • Uses `NOT VALID` so existing databases with historical out-of-district
--     rows apply cleanly while rejecting any future out-of-district writes.
--
-- Additive and idempotent: safe to run more than once (and a no-op on fresh
-- installs where `0001_init.sql` already created `check_dmc_lat_lng`).
-- ════════════════════════════════════════════════════════════════════════════

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'check_dmc_lat_lng'
       and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports
      add constraint check_dmc_lat_lng
      check (lat between 35.125 and 35.165 and lng between -90.070 and -90.035)
      not valid;
  end if;
end $$;
