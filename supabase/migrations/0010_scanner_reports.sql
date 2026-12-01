-- ════════════════════════════════════════════════════════════════════════════
-- Core Downtown Memphis Safety Dashboard — 0010: Automated police scanner reports
--
--   • Widens `public.reports` source/kind constraints to accept `'scanner'`
--     so the police-scanner listener worker can log verified DMC-boundary
--     dispatches directly onto the live map and operations queue.
--   • Updates `sync_community_report()` so community copies of scanner reports
--     carry a clean public label ("MPD Police Scanner") without leaking any
--     private fields.
--   • Adds `public.scanner_worker_status` so the Admin System panel can show
--     live scanner worker health, heartbeat, DMC incident count, and out-of-
--     bounds filter counts.
--
-- Additive and idempotent: safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- ── reports: allow 'scanner' source & kind ───────────────────────────────────

alter table public.reports drop constraint if exists reports_source_check;
alter table public.reports add constraint reports_source_check
  check (source in ('officer', 'business', 'scanner'));

alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check
  check (kind in ('voice', 'quick', 'incident', 'form', 'scanner'));

create index if not exists reports_scanner_recent_idx
  on public.reports (created_at desc)
  where source = 'scanner';

-- ── community_reports: preserve clean scanner label on community copies ──────

do $$
begin
  if exists (
    select 1 from information_schema.tables
     where table_schema = 'public' and table_name = 'community_reports'
  ) then
    execute $fn$
      create or replace function public.sync_community_report(p_id uuid)
      returns void language plpgsql security definer set search_path = public as $body$
      begin
        insert into public.community_reports as c (
          id, created_at, updated_at, occurred_at, source, kind, incident_type, priority, status, title,
          description, address, location_note, lat, lng, happening_now, weapons_seen, injuries, visibility,
          subjects, vehicles, business_name, assigned_name, photo_count, seen_count
        )
        select r.id,
               r.created_at,
               coalesce(r.updated_at, r.created_at),
               r.occurred_at,
               r.source,
               r.kind,
               r.incident_type,
               r.priority,
               r.status,
               r.title,
               coalesce(r.description, ''),
               r.address,
               r.location_note,
               r.lat,
               r.lng,
               coalesce(r.happening_now, false),
               coalesce(r.weapons_seen, false),
               coalesce(r.injuries, false),
               'community',
               public.keep_fields(r.subjects, array['id', 'ageRange', 'sex', 'height', 'build', 'hair', 'clothingTop',
                                                    'clothingBottom', 'footwear', 'distinguishing', 'behavior', 'direction']),
               public.keep_fields(r.vehicles, array['id', 'make', 'model', 'color', 'bodyType', 'plate', 'plateState',
                                                    'direction', 'notes']),
               case
                 when r.source = 'scanner' then coalesce(nullif(btrim(r.business_name), ''), 'MPD Police Scanner')
                 when r.source = 'business' and exists (select 1 from public.businesses b where b.id = r.business_id)
                   then nullif(btrim(r.business_name), '')
                 else null
               end,
               nullif(btrim(r.assigned_name), ''),
               coalesce(cardinality(r.photos), 0),
               coalesce(cardinality(r.acknowledged_by), 0)
          from public.reports r
         where r.id = p_id
           and r.visibility = 'community'
        on conflict (id) do update
           set created_at    = excluded.created_at,
               updated_at    = excluded.updated_at,
               occurred_at   = excluded.occurred_at,
               source        = excluded.source,
               kind          = excluded.kind,
               incident_type = excluded.incident_type,
               priority      = excluded.priority,
               status        = excluded.status,
               title         = excluded.title,
               description   = excluded.description,
               address       = excluded.address,
               location_note = excluded.location_note,
               lat           = excluded.lat,
               lng           = excluded.lng,
               happening_now = excluded.happening_now,
               weapons_seen  = excluded.weapons_seen,
               injuries      = excluded.injuries,
               visibility    = excluded.visibility,
               subjects      = excluded.subjects,
               vehicles      = excluded.vehicles,
               business_name = excluded.business_name,
               assigned_name = excluded.assigned_name,
               photo_count   = excluded.photo_count,
               seen_count    = excluded.seen_count
         where (c.created_at, c.occurred_at, c.source, c.kind, c.incident_type, c.priority, c.status, c.title,
                c.description, c.address, c.location_note, c.lat, c.lng, c.happening_now, c.weapons_seen, c.injuries,
                c.visibility, c.subjects, c.vehicles, c.business_name, c.assigned_name, c.photo_count, c.seen_count)
               is distinct from
               (excluded.created_at, excluded.occurred_at, excluded.source, excluded.kind, excluded.incident_type,
                excluded.priority, excluded.status, excluded.title, excluded.description, excluded.address,
                excluded.location_note, excluded.lat, excluded.lng, excluded.happening_now, excluded.weapons_seen,
                excluded.injuries, excluded.visibility, excluded.subjects, excluded.vehicles, excluded.business_name,
                excluded.assigned_name, excluded.photo_count, excluded.seen_count);

        delete from public.community_reports c
         where c.id = p_id
           and not exists (select 1 from public.reports r where r.id = p_id and r.visibility = 'community');
      end; $body$;
    $fn$;
    revoke all on function public.sync_community_report(uuid) from public, anon, authenticated;
  end if;
end $$;

-- ── scanner_worker_status: heartbeat & telemetry for the Admin System panel ──

create table if not exists public.scanner_worker_status (
  worker_id              text primary key default 'default',
  status                 text not null default 'idle'
                         check (status in ('listening', 'reconnecting', 'error', 'idle')),
  feed_label             text not null default 'MPD & Shelby County Scanner',
  last_heartbeat_at      timestamptz not null default now(),
  last_transcript_at     timestamptz,
  last_incident_at       timestamptz,
  chunks_processed       bigint not null default 0,
  transcripts_count      bigint not null default 0,
  incidents_logged       bigint not null default 0,
  filtered_out_of_bounds bigint not null default 0,
  last_error             text,
  updated_at             timestamptz not null default now()
);

alter table public.scanner_worker_status enable row level security;

revoke all on public.scanner_worker_status from anon, authenticated;
grant select on public.scanner_worker_status to authenticated;

drop policy if exists scanner_worker_status_officer_select on public.scanner_worker_status;
create policy scanner_worker_status_officer_select on public.scanner_worker_status
  for select to authenticated
  using (public.is_officer());
