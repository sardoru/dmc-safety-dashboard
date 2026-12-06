-- ════════════════════════════════════════════════════════════════════════════
-- Core Downtown Memphis Safety Dashboard — 0012: Super Admin Owner Audit Log
--
--   • Strictly scoped to the platform owner account: sardoru@gmail.com
--     (verified against auth.users.email AND public.profiles.role = 'admin').
--   • Protects the owner account from role demotion in guard_profile_role().
--   • Creates an append-only, immutable `public.user_activity_logs` ledger
--     capturing every user's clicks, page navigations, form submissions,
--     incident/BOLO mutations, scanner events, auth events, legal acceptances,
--     and administrative changes.
--   • Enforces strict RLS: ONLY `public.is_super_admin()` (sardoru@gmail.com)
--     may SELECT from `user_activity_logs`; nobody can UPDATE or DELETE rows.
--   • Wires automatic DB triggers on `reports`, `report_updates`, `bolos`,
--     `businesses`, `profiles`, and `audit_log` so every server/DB write is
--     captured reliably alongside client-side clicks & navigations.
--   • Stores NO listener IP addresses, honoring the Platform Privacy Policy.
--
-- Additive and idempotent: safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Owner Super Admin helper & role protection ───────────────────────────

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from auth.users u
      join public.profiles p on p.id = u.id
     where u.id = auth.uid()
       and lower(coalesce(u.email, '')) = 'sardoru@gmail.com'
       and p.role = 'admin'
  );
$$;

revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated;

-- Ensure the owner account always holds the admin role if already registered.
update public.profiles p
   set role = 'admin'
  from auth.users u
 where p.id = u.id
   and lower(coalesce(u.email, '')) = 'sardoru@gmail.com'
   and p.role <> 'admin';

-- Harden guard_profile_role() so nobody can ever demote the owner account.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_auth_email text;
begin
  if new.role is distinct from old.role then
    select lower(coalesce(email, '')) into v_auth_email from auth.users where id = old.id;
    if v_auth_email = 'sardoru@gmail.com' and new.role <> 'admin' then
      new.role := 'admin';
      return new;
    end if;
    if auth.uid() is not null and not public.is_admin() then
      new.role := old.role;
    end if;
  end if;
  return new;
end;
$$;

-- ── 2. Append-only comprehensive user activity ledger ───────────────────────

create table if not exists public.user_activity_logs (
  id           uuid primary key default gen_random_uuid(),
  session_id   text,
  user_id      uuid references public.profiles (id) on delete set null,
  user_email   text,
  user_role    text,
  user_name    text,
  category     text not null check (
    category in (
      'navigation',
      'click',
      'submission',
      'auth',
      'incident',
      'bolo',
      'scanner',
      'profile',
      'admin',
      'legal',
      'system'
    )
  ),
  event_type   text not null check (length(btrim(event_type)) between 1 and 80),
  action_label text not null check (length(btrim(action_label)) between 1 and 240),
  path         text,
  target_type  text,
  target_id    text,
  target_label text,
  meta         jsonb not null default '{}'::jsonb,
  user_agent   text,
  created_at   timestamptz not null default now()
);

create index if not exists user_activity_logs_created_idx
  on public.user_activity_logs (created_at desc);

create index if not exists user_activity_logs_user_created_idx
  on public.user_activity_logs (user_id, created_at desc);

create index if not exists user_activity_logs_email_created_idx
  on public.user_activity_logs (lower(user_email), created_at desc);

create index if not exists user_activity_logs_category_created_idx
  on public.user_activity_logs (category, created_at desc);

create index if not exists user_activity_logs_event_created_idx
  on public.user_activity_logs (event_type, created_at desc);

create index if not exists user_activity_logs_session_created_idx
  on public.user_activity_logs (session_id, created_at desc)
  where session_id is not null;

alter table public.user_activity_logs enable row level security;

-- Strictly owner-only SELECT; zero direct client INSERT/UPDATE/DELETE.
revoke all on public.user_activity_logs from anon, authenticated;
grant select on public.user_activity_logs to authenticated;

drop policy if exists user_activity_logs_super_admin_select on public.user_activity_logs;
create policy user_activity_logs_super_admin_select on public.user_activity_logs
  for select to authenticated
  using (public.is_super_admin());

-- ── 3. Internal trigger helper (never directly callable from browser) ───────

create or replace function public.record_activity(
  p_user_id      uuid,
  p_category     text,
  p_event_type   text,
  p_action_label text,
  p_path         text default null,
  p_target_type  text default null,
  p_target_id    text default null,
  p_target_label text default null,
  p_meta         jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid   uuid := coalesce(p_user_id, auth.uid());
  v_email text;
  v_role  text;
  v_name  text;
begin
  if v_uid is not null then
    select coalesce(u.email, p.email),
           p.role,
           coalesce(nullif(btrim(p.display_name), ''), nullif(split_part(coalesce(u.email, p.email, ''), '@', 1), ''))
      into v_email, v_role, v_name
      from public.profiles p
      left join auth.users u on u.id = p.id
     where p.id = v_uid;
  end if;

  insert into public.user_activity_logs (
    user_id, user_email, user_role, user_name,
    category, event_type, action_label,
    path, target_type, target_id, target_label, meta
  )
  values (
    v_uid,
    lower(nullif(btrim(coalesce(v_email, '')), '')),
    v_role,
    coalesce(v_name, case when v_uid is null then 'System' else 'Member' end),
    p_category,
    left(btrim(p_event_type), 80),
    left(btrim(p_action_label), 240),
    left(nullif(btrim(coalesce(p_path, '')), ''), 240),
    left(nullif(btrim(coalesce(p_target_type, '')), ''), 60),
    left(nullif(btrim(coalesce(p_target_id, '')), ''), 160),
    left(nullif(btrim(coalesce(p_target_label, '')), ''), 240),
    coalesce(p_meta, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.record_activity(uuid, text, text, text, text, text, text, text, jsonb)
  from public, anon, authenticated;

-- ── 4. Client batch ingestion RPC (authenticated users only; identity bound to JWT)

create or replace function public.log_user_activities(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid       uuid := auth.uid();
  v_email   text;
  v_role    text;
  v_name    text;
  v_item    jsonb;
  v_cat     text;
  v_evt     text;
  v_label   text;
  v_count   integer := 0;
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;

  select coalesce(u.email, p.email),
         p.role,
         coalesce(nullif(btrim(p.display_name), ''), nullif(split_part(coalesce(u.email, p.email, ''), '@', 1), ''), 'Member')
    into v_email, v_role, v_name
    from public.profiles p
    left join auth.users u on u.id = p.id
   where p.id = uid;

  for v_item in
    select value from jsonb_array_elements(p_events) limit 50
  loop
    if jsonb_typeof(v_item) <> 'object' then
      continue;
    end if;

    v_cat := coalesce(v_item->>'category', 'click');
    if v_cat not in ('navigation','click','submission','auth','incident','bolo','scanner','profile','admin','legal','system') then
      v_cat := 'click';
    end if;

    v_evt := left(btrim(coalesce(v_item->>'eventType', '')), 80);
    v_label := left(btrim(coalesce(v_item->>'actionLabel', '')), 240);
    if v_evt = '' or v_label = '' then
      continue;
    end if;

    insert into public.user_activity_logs (
      session_id,
      user_id,
      user_email,
      user_role,
      user_name,
      category,
      event_type,
      action_label,
      path,
      target_type,
      target_id,
      target_label,
      meta,
      user_agent
    )
    values (
      left(nullif(btrim(coalesce(v_item->>'sessionId', '')), ''), 64),
      uid,
      lower(nullif(btrim(coalesce(v_email, '')), '')),
      v_role,
      v_name,
      v_cat,
      v_evt,
      v_label,
      left(nullif(btrim(coalesce(v_item->>'path', '')), ''), 240),
      left(nullif(btrim(coalesce(v_item->>'targetType', '')), ''), 60),
      left(nullif(btrim(coalesce(v_item->>'targetId', '')), ''), 160),
      left(nullif(btrim(coalesce(v_item->>'targetLabel', '')), ''), 240),
      case when jsonb_typeof(v_item->'meta') = 'object' then v_item->'meta' else '{}'::jsonb end,
      left(nullif(btrim(coalesce(v_item->>'userAgent', '')), ''), 300)
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.log_user_activities(jsonb) from public, anon;
grant execute on function public.log_user_activities(jsonb) to authenticated;

-- ── 5. Automatic DB triggers on core platform tables ────────────────────────

-- 5a. Incident reports created / updated
create or replace function public.trg_activity_reports()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text;
begin
  if tg_op = 'INSERT' then
    v_label := 'Submitted ' || coalesce(new.incident_type, 'incident') || ' report'
      || case when coalesce(btrim(new.address), '') <> '' then ' at ' || left(btrim(new.address), 80) else '' end;
    perform public.record_activity(
      coalesce(auth.uid(), new.reporter_id),
      'submission',
      'report.created',
      v_label,
      '/report',
      'report',
      new.id::text,
      coalesce(nullif(btrim(new.title), ''), new.incident_type),
      jsonb_build_object(
        'source', new.source,
        'kind', new.kind,
        'category', new.incident_type,
        'priority', new.priority,
        'visibility', new.visibility,
        'address', new.address
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      perform public.record_activity(
        auth.uid(),
        'incident',
        'report.status_changed',
        'Changed report status: ' || coalesce(old.status, '—') || ' → ' || coalesce(new.status, '—'),
        '/ops',
        'report',
        new.id::text,
        coalesce(nullif(btrim(new.title), ''), new.incident_type),
        jsonb_build_object('from', old.status, 'to', new.status, 'address', new.address)
      );
    end if;

    if new.priority is distinct from old.priority then
      perform public.record_activity(
        auth.uid(),
        'incident',
        'report.priority_changed',
        'Changed report priority: P' || coalesce(old.priority::text, '?') || ' → P' || coalesce(new.priority::text, '?'),
        '/ops',
        'report',
        new.id::text,
        coalesce(nullif(btrim(new.title), ''), new.incident_type),
        jsonb_build_object('from', old.priority, 'to', new.priority)
      );
    end if;

    if new.assigned_to is distinct from old.assigned_to then
      perform public.record_activity(
        auth.uid(),
        'incident',
        'report.assigned',
        case when new.assigned_name is not null
          then 'Assigned report to ' || new.assigned_name
          else 'Unassigned report'
        end,
        '/ops',
        'report',
        new.id::text,
        coalesce(nullif(btrim(new.title), ''), new.incident_type),
        jsonb_build_object('assigned_to', new.assigned_to, 'assigned_name', new.assigned_name)
      );
    end if;

    if coalesce(cardinality(new.acknowledged_by), 0) > coalesce(cardinality(old.acknowledged_by), 0)
       and auth.uid() is not null then
      perform public.record_activity(
        auth.uid(),
        'incident',
        'report.seen',
        'Marked incident alert as seen',
        null,
        'report',
        new.id::text,
        coalesce(nullif(btrim(new.title), ''), new.incident_type),
        jsonb_build_object('seen_count', cardinality(new.acknowledged_by))
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_z_activity_reports on public.reports;
create trigger trg_z_activity_reports
  after insert or update on public.reports
  for each row execute function public.trg_activity_reports();

-- 5b. Incident updates / notes / sightings
create or replace function public.trg_activity_report_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'system' and auth.uid() is null then
    return new;
  end if;

  perform public.record_activity(
    coalesce(auth.uid(), new.author_id),
    'submission',
    'report.' || coalesce(new.kind, 'note'),
    case new.kind
      when 'sighting' then 'Logged a BOLO sighting update'
      when 'note' then 'Added a note on an incident'
      else 'Added incident update (' || coalesce(new.kind, 'note') || ')'
    end,
    null,
    'report',
    new.report_id::text,
    left(coalesce(new.body, ''), 120),
    jsonb_build_object('kind', new.kind, 'internal', new.internal)
  );
  return new;
end;
$$;

drop trigger if exists trg_z_activity_report_updates on public.report_updates;
create trigger trg_z_activity_report_updates
  after insert on public.report_updates
  for each row execute function public.trg_activity_report_updates();

-- 5c. BOLOs (Lookout board)
create or replace function public.trg_activity_bolos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.record_activity(
      coalesce(auth.uid(), new.created_by),
      'bolo',
      'bolo.created',
      'Published ' || coalesce(new.kind, 'lookout') || ' BOLO: ' || left(coalesce(new.title, ''), 100),
      '/bolo',
      'bolo',
      new.id::text,
      new.title,
      jsonb_build_object('kind', new.kind, 'status', new.status)
    );
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      perform public.record_activity(
        auth.uid(),
        'bolo',
        'bolo.status_changed',
        'Updated BOLO status: ' || coalesce(old.status, '—') || ' → ' || coalesce(new.status, '—'),
        '/bolo',
        'bolo',
        new.id::text,
        new.title,
        jsonb_build_object('from', old.status, 'to', new.status)
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_z_activity_bolos on public.bolos;
create trigger trg_z_activity_bolos
  after insert or update on public.bolos
  for each row execute function public.trg_activity_bolos();

-- 5d. Business storefront registrations & edits
create or replace function public.trg_activity_businesses()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.record_activity(
    coalesce(auth.uid(), new.owner_id),
    'profile',
    case when tg_op = 'INSERT' then 'business.registered' else 'business.updated' end,
    case when tg_op = 'INSERT' then 'Registered business storefront: ' else 'Updated business storefront: ' end || left(coalesce(new.name, ''), 100),
    '/account',
    'business',
    new.id::text,
    new.name,
    jsonb_build_object('address', new.address, 'type', new.type)
  );
  return new;
end;
$$;

drop trigger if exists trg_z_activity_businesses on public.businesses;
create trigger trg_z_activity_businesses
  after insert or update on public.businesses
  for each row execute function public.trg_activity_businesses();

-- 5e. Profile edits & legal acceptance
create or replace function public.trg_activity_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.display_name is distinct from old.display_name then
    perform public.record_activity(
      coalesce(auth.uid(), new.id),
      'profile',
      'profile.display_name_changed',
      'Updated display name to "' || coalesce(new.display_name, '(cleared)') || '"',
      '/account',
      'profile',
      new.id::text,
      new.email,
      jsonb_build_object('from', old.display_name, 'to', new.display_name)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_z_activity_profiles on public.profiles;
create trigger trg_z_activity_profiles
  after update on public.profiles
  for each row execute function public.trg_activity_profiles();

-- 5f. Mirror every admin / system audit_log row into user_activity_logs
create or replace function public.trg_activity_audit_mirror()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat text := case
    when new.action like 'legal.%' then 'legal'
    when new.action like 'code.redeemed' then 'auth'
    else 'admin'
  end;
begin
  perform public.record_activity(
    new.actor_id,
    v_cat,
    new.action,
    coalesce(new.actor_label, 'System') || ' · ' || new.action || case when new.target is not null then ' (' || left(new.target, 80) || ')' else '' end,
    '/admin',
    'audit',
    new.id::text,
    new.target,
    coalesce(new.meta, '{}'::jsonb) || jsonb_build_object('audit_log_id', new.id, 'actor_label', new.actor_label)
  );
  return new;
end;
$$;

drop trigger if exists trg_z_activity_audit_mirror on public.audit_log;
create trigger trg_z_activity_audit_mirror
  after insert on public.audit_log
  for each row execute function public.trg_activity_audit_mirror();
