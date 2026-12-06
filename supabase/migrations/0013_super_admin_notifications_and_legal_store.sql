-- ════════════════════════════════════════════════════════════════════════════
-- Core Downtown Memphis Safety Dashboard — 0013:
--   Super Admin New-Signup Notifications + Stored Legal Agreements Archive
--
--   • `public.legal_agreement_versions`: immutable archive of the exact Terms
--     of Service / Privacy Policy / Disclaimer / Indemnification text & SHA-256
--     checksum for each policy version.
--   • Extends `public.legal_acceptances` with signer display_name, user_role,
--     explicit acknowledgments array, and agreement_sha256 so administrators
--     can view, inspect, print, and export every member's signed legal record.
--   • `public.super_admin_notifications`: owner-only (sardoru@gmail.com)
--     in-dashboard notification inbox with Realtime enabled + deduplicated
--     `email_sent_at` tracking so every new user signup triggers both a live
--     dashboard alert and an email notification.
--   • Automatic DB trigger on `public.profiles` (after insert) creates a
--     `user.signup` notification for every new user account regardless of
--     signup path (access code, invite, magic link, password, or waitlist).
--
-- Additive and idempotent: safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Stored Legal Agreement Versions (immutable text archive) ─────────────

create table if not exists public.legal_agreement_versions (
  version        text primary key check (length(btrim(version)) between 1 and 64),
  effective_date text not null,
  title          text not null,
  content_sha256 text not null,
  agreement_json jsonb not null,
  created_at     timestamptz not null default now()
);

alter table public.legal_agreement_versions enable row level security;

revoke all on public.legal_agreement_versions from anon, authenticated;
grant select on public.legal_agreement_versions to authenticated;

drop policy if exists legal_agreement_versions_select on public.legal_agreement_versions;
create policy legal_agreement_versions_select on public.legal_agreement_versions
  for select to authenticated
  using (true);

-- ── 2. Enrich legal_acceptances with signer metadata & checksum ─────────────

alter table public.legal_acceptances add column if not exists display_name text;
alter table public.legal_acceptances add column if not exists user_role text;
alter table public.legal_acceptances add column if not exists acknowledgments jsonb not null default '[]'::jsonb;
alter table public.legal_acceptances add column if not exists agreement_sha256 text;

-- Update accept_legal_terms RPC to populate signer metadata as well.
create or replace function public.accept_legal_terms(
  p_version    text,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid       uuid := auth.uid();
  v_version text := btrim(coalesce(p_version, ''));
  v_ua      text := left(btrim(coalesce(p_user_agent, '')), 300);
  v_email   text;
  v_name    text;
  v_role    text;
  v_sha     text;
  v_now     timestamptz := now();
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_version = '' or length(v_version) > 64 then
    raise exception 'Valid terms version is required' using errcode = '22023';
  end if;

  select email, display_name, role
    into v_email, v_name, v_role
    from public.profiles
   where id = uid;

  select content_sha256 into v_sha
    from public.legal_agreement_versions
   where version = v_version;

  update public.profiles
     set terms_version     = v_version,
         terms_accepted_at = v_now
   where id = uid;

  insert into public.legal_acceptances (
    user_id, email, display_name, user_role, terms_version, accepted_at,
    acknowledgments, agreement_sha256, user_agent
  )
  values (
    uid,
    v_email,
    coalesce(nullif(btrim(v_name), ''), split_part(coalesce(v_email, ''), '@', 1)),
    v_role,
    v_version,
    v_now,
    '["emergency_non_affiliation_scanner","terms_privacy_indemnification_continual_use"]'::jsonb,
    v_sha,
    nullif(v_ua, '')
  );

  perform public.audit(
    'legal.accepted',
    coalesce(v_email, uid::text),
    jsonb_build_object('version', v_version, 'role', v_role)
  );

  return jsonb_build_object(
    'ok', true,
    'terms_version', v_version,
    'terms_accepted_at', v_now
  );
end;
$$;

revoke all on function public.accept_legal_terms(text, text) from public, anon;
grant execute on function public.accept_legal_terms(text, text) to authenticated;

-- ── 3. Owner-only Super Admin Notification Inbox ────────────────────────────

create table if not exists public.super_admin_notifications (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('user.signup', 'waitlist.request', 'legal.accepted')),
  dedupe_key      text unique,
  subject_user_id uuid references public.profiles (id) on delete set null,
  subject_email   text,
  subject_name    text,
  subject_role    text,
  title           text not null,
  body            text not null,
  meta            jsonb not null default '{}'::jsonb,
  email_sent_at   timestamptz,
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists super_admin_notifications_created_idx
  on public.super_admin_notifications (created_at desc);

create index if not exists super_admin_notifications_unread_idx
  on public.super_admin_notifications (created_at desc)
  where read_at is null;

alter table public.super_admin_notifications enable row level security;

revoke all on public.super_admin_notifications from anon, authenticated;
grant select on public.super_admin_notifications to authenticated;
grant update (read_at) on public.super_admin_notifications to authenticated;

drop policy if exists super_admin_notifications_select on public.super_admin_notifications;
create policy super_admin_notifications_select on public.super_admin_notifications
  for select to authenticated
  using (public.is_super_admin());

drop policy if exists super_admin_notifications_update on public.super_admin_notifications;
create policy super_admin_notifications_update on public.super_admin_notifications
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- Enable Supabase Realtime so the owner dashboard gets live pop-up alerts.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'super_admin_notifications'
  ) then
    alter publication supabase_realtime add table public.super_admin_notifications;
  end if;
end $$;

-- ── 4. Trigger: notify Super Admin whenever ANY new user profile is created ─

create or replace function public.trg_notify_super_admin_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(new.email, '')));
  v_name  text := coalesce(nullif(btrim(new.display_name), ''), nullif(split_part(v_email, '@', 1), ''), 'New member');
  v_via   text := coalesce(new.joined_via, 'invite');
begin
  -- Never notify about the owner's own bootstrap account.
  if v_email = 'sardoru@gmail.com' then
    return new;
  end if;

  insert into public.super_admin_notifications (
    kind,
    dedupe_key,
    subject_user_id,
    subject_email,
    subject_name,
    subject_role,
    title,
    body,
    meta
  )
  values (
    'user.signup',
    'signup:' || new.id::text,
    new.id,
    nullif(v_email, ''),
    v_name,
    new.role,
    'New user signed up: ' || coalesce(nullif(v_email, ''), v_name),
    v_name || ' (' || coalesce(nullif(v_email, ''), 'no email') || ') joined as ' || coalesce(new.role, 'business') || ' via ' || v_via || '.',
    jsonb_build_object(
      'joined_via', v_via,
      'access_code_id', new.access_code_id,
      'role', new.role
    )
  )
  on conflict (dedupe_key) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_z_notify_super_admin_new_user on public.profiles;
create trigger trg_z_notify_super_admin_new_user
  after insert on public.profiles
  for each row execute function public.trg_notify_super_admin_new_user();
