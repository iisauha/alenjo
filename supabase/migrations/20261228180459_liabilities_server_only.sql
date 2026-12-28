-- Security audit Dec 28, 2026 (SA-01). Card, loan and investment details come from Plaid and are only
-- written by the server, but a signed-in user could add rows to these tables too. A liability pointing at
-- someone else's account made get_user_liabilities() unlock that account's name, balance and bank.

-- 1. Only the server writes them. The app only reads.
revoke insert, update, delete on public.liabilities, public.investment_holdings, public.investment_securities from authenticated;

-- 2. A bill only ever joins an account of the same person. Otherwise both functions are unchanged.
create or replace function public.get_user_liabilities()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
DECLARE
  v_key text;
  v_result jsonb;
BEGIN
  PERFORM public.require_mfa();
  SELECT public.private_get_encryption_key() INTO v_key;

  SELECT jsonb_agg(row_to_json(t))
  INTO v_result
  FROM (
    SELECT
      l.*,
      CASE WHEN a.name_enc IS NOT NULL THEN extensions.pgp_sym_decrypt(a.name_enc, v_key) END AS account_name,
      CASE WHEN a.balance_current_enc IS NOT NULL THEN extensions.pgp_sym_decrypt(a.balance_current_enc, v_key) END AS balance_current,
      CASE WHEN a.balance_limit_enc IS NOT NULL THEN extensions.pgp_sym_decrypt(a.balance_limit_enc, v_key) END AS balance_limit,
      a.nickname,
      a.type as account_type,
      a.subtype as account_subtype,
      CASE WHEN pi.institution_name_enc IS NOT NULL THEN extensions.pgp_sym_decrypt(pi.institution_name_enc, v_key) END AS institution
    FROM public.liabilities l
    JOIN public.accounts a ON a.id = l.account_id AND a.user_id = l.user_id
    LEFT JOIN public.plaid_items pi ON a.plaid_item_id = pi.id
    WHERE l.user_id = auth.uid()
      AND a.is_hidden = false
    ORDER BY
      CASE l.liability_type WHEN 'mortgage' THEN 1 WHEN 'student' THEN 2 WHEN 'credit' THEN 3 END,
      l.next_payment_due_date ASC NULLS LAST
  ) t;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$;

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
         coalesce(a.is_hidden, false), a.closed_at, l.liability_type, l.next_payment_due_date,
         l.minimum_payment_amount, l.last_statement_balance, l.last_statement_issue_date,
         l.next_monthly_payment, l.last_payment_date, l.last_payment_amount, l.loan_status
  from public.liabilities l
  join public.accounts a on a.id = l.account_id and a.user_id = l.user_id
  where l.next_payment_due_date between p_from and p_to;
end $function$;
