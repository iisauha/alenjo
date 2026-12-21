-- A loan's monthly payment, entered by you, for lenders that don't share it.
-- SoFi student loans come through Plaid Liabilities with no minimum payment and no due
-- date, so the loan card, Home and the payment reminders had nothing to show.
-- Used only while Plaid sends neither an amount nor a due date. If the lender starts
-- sending either one, Plaid's numbers are shown again.
-- Additive only: two columns, one helper, and the two functions that read liabilities.

alter table public.accounts add column if not exists loan_payment_amount numeric;
-- The first due date you entered; it repeats every month from there
alter table public.accounts add column if not exists loan_payment_date date;
alter table public.accounts drop constraint if exists accounts_loan_payment_check;
alter table public.accounts add constraint accounts_loan_payment_check check (
  (loan_payment_amount is null and loan_payment_date is null)
  or (loan_payment_amount > 0 and loan_payment_date is not null));
grant update (loan_payment_amount, loan_payment_date) on public.accounts to authenticated;

-- The first monthly repeat of p_first on or after p_from. Counted from p_first each time, so a
-- payment due on the 31st goes back to the 31st after a short month.
create or replace function public.next_monthly_date(p_first date, p_from date)
returns date
language sql
immutable
set search_path to ''
as $function$
  select min(d)::date
  from (select p_first + make_interval(months => m.n + i) as d
        from (select greatest(0, (extract(year from p_from)::int - extract(year from p_first)::int) * 12
                                + extract(month from p_from)::int - extract(month from p_first)::int) as n) m,
             generate_series(0, 1) i) x
  where d >= p_from;
$function$;
revoke all on function public.next_monthly_date(date, date) from public, anon, authenticated;
grant execute on function public.next_monthly_date(date, date) to service_role;

-- Same as before, plus: payment_from_you, payment_from_bank and the two values you entered
create or replace function public.get_user_liabilities()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_key text;
  v_result jsonb;
  v_today date;
begin
  perform public.require_mfa();
  select public.private_get_encryption_key() into v_key;
  -- Today where you are, so a payment due today doesn't jump to next month in the evening
  begin
    v_today := (now() at time zone coalesce(
      (select n.tz from public.notification_settings n where n.user_id = auth.uid()), 'America/New_York'))::date;
  exception when invalid_parameter_value then
    v_today := current_date;
  end;

  select jsonb_agg(to_jsonb(t) || case when t.payment_from_you then jsonb_build_object(
           'minimum_payment_amount', t.loan_payment_amount,
           'next_payment_due_date', public.next_monthly_date(t.loan_payment_date, v_today)) else '{}'::jsonb end)
  into v_result
  from (
    select
      l.*,
      case when a.name_enc is not null then extensions.pgp_sym_decrypt(a.name_enc, v_key) end as account_name,
      case when a.balance_current_enc is not null then extensions.pgp_sym_decrypt(a.balance_current_enc, v_key) end as balance_current,
      case when a.balance_limit_enc is not null then extensions.pgp_sym_decrypt(a.balance_limit_enc, v_key) end as balance_limit,
      a.nickname,
      a.type as account_type,
      a.subtype as account_subtype,
      case when pi.institution_name_enc is not null then extensions.pgp_sym_decrypt(pi.institution_name_enc, v_key) end as institution,
      a.loan_payment_amount,
      a.loan_payment_date,
      coalesce(l.minimum_payment_amount, l.next_monthly_payment) is not null or l.next_payment_due_date is not null as payment_from_bank,
      a.type = 'loan' and a.loan_payment_date is not null and l.next_payment_due_date is null
        and coalesce(l.minimum_payment_amount, l.next_monthly_payment) is null as payment_from_you
    from public.liabilities l
    join public.accounts a on a.id = l.account_id
    left join public.plaid_items pi on a.plaid_item_id = pi.id
    where l.user_id = auth.uid()
      and a.is_hidden = false
    order by
      case l.liability_type when 'mortgage' then 1 when 'student' then 2 when 'credit' then 3 end,
      l.next_payment_due_date asc nulls last
  ) t;

  return coalesce(v_result, '[]'::jsonb);
end;
$function$;

-- Reminders use the payment you entered under the same rule
create or replace function public.get_bill_reminder_rows(p_from date, p_to date)
returns table(
  liability_id uuid, user_id uuid, account_id uuid, plaid_account_id text, label text,
  is_hidden boolean, closed_at timestamptz, liability_type text, next_payment_due_date date,
  minimum_payment_amount numeric, last_statement_balance numeric, last_statement_issue_date date,
  next_monthly_payment numeric, last_payment_date date, last_payment_amount numeric, loan_status text)
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare v_key text;
begin
  select public.private_get_encryption_key() into v_key;
  return query
  select l.id, l.user_id, a.id,
         case when a.plaid_account_id_enc is null then null else extensions.pgp_sym_decrypt(a.plaid_account_id_enc, v_key) end,
         coalesce(nullif(a.nickname, ''), extensions.pgp_sym_decrypt(a.name_enc, v_key)),
         coalesce(a.is_hidden, false), a.closed_at, l.liability_type, e.due,
         case when e.yours then a.loan_payment_amount else l.minimum_payment_amount end,
         l.last_statement_balance, l.last_statement_issue_date,
         l.next_monthly_payment, l.last_payment_date, l.last_payment_amount, l.loan_status
  from public.liabilities l
  join public.accounts a on a.id = l.account_id
  cross join lateral (
    select y.yours, case when y.yours then public.next_monthly_date(a.loan_payment_date, p_from) else l.next_payment_due_date end as due
    from (select a.type = 'loan' and a.loan_payment_date is not null and l.next_payment_due_date is null
                 and coalesce(l.minimum_payment_amount, l.next_monthly_payment) is null as yours) y
  ) e
  where e.due between p_from and p_to;
end $function$;

-- The hourly job only calls the function when something is due soon: count these payments too
select cron.unschedule('bill-reminders') where exists (select 1 from cron.job where jobname = 'bill-reminders');
select cron.schedule('bill-reminders', '0 * * * *', $cron$
  select net.http_post(
    'https://itkufrockebnlzcroigc.supabase.co/functions/v1/push',
    '{"action":"bills"}'::jsonb, '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'))
  ) where exists (select 1 from public.liabilities l where l.next_payment_due_date between current_date - 1 and current_date + 3)
       or exists (select 1 from public.accounts a where a.loan_payment_date is not null
                  and public.next_monthly_date(a.loan_payment_date, current_date - 1) <= current_date + 3);
$cron$);
