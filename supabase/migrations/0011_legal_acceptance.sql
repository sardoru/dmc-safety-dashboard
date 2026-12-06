-- ════════════════════════════════════════════════════════════════════════════
-- Core Downtown Memphis Safety Dashboard — 0011: Legal acceptance tracking
--
--   • Adds `terms_version` and `terms_accepted_at` to `public.profiles` so
--     every signed-in user's accepted Legal Terms version is tracked in DB.
--   • Adds an append-only `public.legal_acceptances` ledger recording each
--     affirmative acceptance event (no IP addresses are stored, honoring the
--     Platform Privacy Policy).
--   • Provides `public.accept_legal_terms(p_version, p_user_agent)` as a
--     SECURITY DEFINER RPC so authenticated users cannot backdate timestamps
--     or alter protected profile columns directly.
--
-- Additive and idempotent: safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- ── profiles: current accepted terms version & timestamp ────────────────────

alter table public.profiles add column if not exists terms_version text;
alter table public.profiles add column if not exists terms_accepted_at timestamptz;

-- ── legal_acceptances: immutable audit trail (no IP addresses stored) ───────

create table if not exists public.legal_acceptances (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  email         text,
  terms_version text not null check (length(btrim(terms_version)) between 1 and 64),
  accepted_at   timestamptz not null default now(),
  user_agent    text
);

create index if not exists legal_acceptances_user_idx
  on public.legal_acceptances (user_id, accepted_at desc);

alter table public.legal_acceptances enable row level security;

revoke all on public.legal_acceptances from anon, authenticated;
grant select on public.legal_acceptances to authenticated;

drop policy if exists legal_acceptances_select on public.legal_acceptances;
create policy legal_acceptances_select on public.legal_acceptances
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ── RPC: record affirmative acceptance for the currently signed-in user ─────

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
  v_now     timestamptz := now();
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_version = '' or length(v_version) > 64 then
    raise exception 'Valid terms version is required' using errcode = '22023';
  end if;

  select email into v_email from public.profiles where id = uid;

  update public.profiles
     set terms_version     = v_version,
         terms_accepted_at = v_now
   where id = uid;

  insert into public.legal_acceptances (user_id, email, terms_version, accepted_at, user_agent)
  values (uid, v_email, v_version, v_now, nullif(v_ua, ''));

  perform public.audit(
    'legal.accepted',
    coalesce(v_email, uid::text),
    jsonb_build_object('version', v_version)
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
