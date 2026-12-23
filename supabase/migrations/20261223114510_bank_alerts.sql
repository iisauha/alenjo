-- Notify when a bank needs you to sign in again, is about to disconnect, or has quietly
-- stopped updating (push function, action 'banks'). Before this, the only sign was inside the app.
-- Additive only: one setting, one server-only table, one cron job.

-- Settings switch (on by default, like the others)
alter table public.notification_settings add column if not exists banks boolean not null default true;

-- Each problem notifies once. Rows go away when the bank is healthy again.
create table if not exists public.bank_alerts_sent (
  plaid_item_id uuid not null references public.plaid_items(id) on delete cascade,
  kind text not null check (kind in ('signin', 'ending', 'stale')),
  user_id uuid not null references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (plaid_item_id, kind)
);
alter table public.bank_alerts_sent enable row level security;
revoke all on public.bank_alerts_sent from anon, authenticated;
grant select, insert, update, delete on public.bank_alerts_sent to service_role;
create index if not exists bank_alerts_sent_user_id_idx on public.bank_alerts_sent (user_id);

-- Hourly, and only when a bank looks wrong or an earlier alert may need clearing
select cron.unschedule('bank-alerts') where exists (select 1 from cron.job where jobname = 'bank-alerts');
select cron.schedule('bank-alerts', '20 * * * *', $cron$
  select net.http_post(
    'https://itkufrockebnlzcroigc.supabase.co/functions/v1/push',
    '{"action":"banks"}'::jsonb, '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    30000
  ) where exists (select 1 from public.bank_alerts_sent)
     or exists (select 1 from public.plaid_items i where i.status = 'active' and (
          i.error_code is not null
          or i.notice_code in ('PENDING_DISCONNECT', 'PENDING_EXPIRATION', 'USER_PERMISSION_REVOKED', 'USER_ACCOUNT_REVOKED')
          or i.consent_expires_at < now() + interval '7 days'
          or i.plaid_last_checked_at < now() - interval '48 hours'));
$cron$);
