-- Warn when one card or account stops updating while its bank keeps going. When a bank replaces or
-- closes a card, Plaid just stops sending it, with no error, so its purchases went missing quietly
-- (a Bank of America card replaced after fraud, Dec 24, 2026).
-- Additive only: one function, one server-only table, and the bank-alerts cron job also runs for it.

-- Accounts a week behind. Every sync stamps balance_last_updated_at on each account Plaid sends,
-- used or not. Compared with the bank's other accounts, or with the bank's last sync when it is the
-- only one. Same rule as stoppedSince() in app.js.
create or replace function public.stopped_accounts()
returns table (account_id uuid, user_id uuid, plaid_item_id uuid, type text, plaid_account_id text, label text, bank text, since timestamptz)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
as $function$
declare v_key text;
begin
  select public.private_get_encryption_key() into v_key;
  return query
  select a.id, a.user_id, a.plaid_item_id, a.type::text,
         extensions.pgp_sym_decrypt(a.plaid_account_id_enc, v_key),
         coalesce(nullif(a.nickname, ''), extensions.pgp_sym_decrypt(a.name_enc, v_key)),
         extensions.pgp_sym_decrypt(i.institution_name_enc, v_key),
         a.balance_last_updated_at
  from public.accounts a
  join public.plaid_items i on i.id = a.plaid_item_id and i.status = 'active' and i.error_code is null
  left join lateral (
    select count(*) as n, max(b.balance_last_updated_at) as latest from public.accounts b
    where b.plaid_item_id = a.plaid_item_id and b.id <> a.id and b.closed_at is null and not coalesce(b.is_manual, false)
  ) o on true
  where not coalesce(a.is_hidden, false) and not coalesce(a.is_manual, false) and a.closed_at is null
    and a.plaid_account_id_enc is not null
    and (case when o.n > 0 then o.latest else i.tx_last_synced_at end) - a.balance_last_updated_at >= interval '7 days';
end $function$;
revoke all on function public.stopped_accounts() from public, anon, authenticated;
grant execute on function public.stopped_accounts() to service_role;

-- Each account notifies once per time it stops (since = when it last updated)
create table if not exists public.stopped_alerts_sent (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  since timestamptz not null,
  sent_at timestamptz not null default now()
);
alter table public.stopped_alerts_sent enable row level security;
revoke all on public.stopped_alerts_sent from anon, authenticated;
grant select, insert, update, delete on public.stopped_alerts_sent to service_role;
create index if not exists stopped_alerts_sent_user_id_idx on public.stopped_alerts_sent (user_id);

-- Hourly, and only when something looks wrong or an earlier alert may need clearing
select cron.unschedule('bank-alerts') where exists (select 1 from cron.job where jobname = 'bank-alerts');
select cron.schedule('bank-alerts', '20 * * * *', $cron$
  select net.http_post(
    'https://itkufrockebnlzcroigc.supabase.co/functions/v1/push',
    '{"action":"banks"}'::jsonb, '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    30000
  ) where exists (select 1 from public.bank_alerts_sent)
     or exists (select 1 from public.stopped_accounts() s where not exists (
          select 1 from public.stopped_alerts_sent t where t.account_id = s.account_id and t.since = s.since))
     or exists (select 1 from public.plaid_items i where i.status = 'active' and (
          i.error_code is not null
          or i.notice_code in ('PENDING_DISCONNECT', 'PENDING_EXPIRATION', 'USER_PERMISSION_REVOKED', 'USER_ACCOUNT_REVOKED')
          or i.consent_expires_at < now() + interval '7 days'
          or i.plaid_last_checked_at < now() - interval '48 hours'));
$cron$);
