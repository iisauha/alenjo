-- Encrypts what Alenjo saves about people with a key kept outside the database (README, Encrypted
-- data). This only makes room for it: nothing is encrypted until the DATA_KEY function secret is
-- set, and nothing readable is erased until seal-data is told to.

-- 1. One encrypted value per row, holding its private columns
alter table public.synced_transactions add column if not exists sealed text;
alter table public.transaction_actions add column if not exists sealed text;
alter table public.liabilities add column if not exists sealed text;
alter table public.investment_holdings add column if not exists sealed text;
alter table public.investment_securities add column if not exists sealed text;
alter table public.category_budgets add column if not exists sealed text;
alter table public.user_category_map add column if not exists sealed text;

-- The readable columns are empty once a row is encrypted. A row always has one or the other.
alter table public.synced_transactions alter column amount drop not null, alter column date drop not null;
alter table public.liabilities alter column liability_type drop not null;
alter table public.investment_holdings alter column quantity drop not null;
alter table public.category_budgets alter column amount drop not null, alter column kind drop not null;
alter table public.synced_transactions add constraint synced_transactions_has_data check (sealed is not null or (amount is not null and date is not null));
alter table public.liabilities add constraint liabilities_has_data check (sealed is not null or liability_type is not null);
alter table public.investment_holdings add constraint investment_holdings_has_data check (sealed is not null or quantity is not null);
alter table public.category_budgets add constraint category_budgets_has_data check (sealed is not null or (amount is not null and kind is not null));

-- 2. When a key was handed out or used outside the app: whose, for what, when. Never the key or any
-- data. Only the server writes it.
create table if not exists public.key_log (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  what text not null,
  at timestamptz not null default now()
);
create index if not exists key_log_user_at on public.key_log (user_id, at desc);
alter table public.key_log enable row level security;
revoke all on public.key_log from anon, authenticated;

-- 3. Moving rows between readable and encrypted (seal-data). A change applies only if the row is
-- still exactly as it was read, so an edit made in between is never overwritten.
create or replace function public.seal_apply(p_user_id uuid, p_table text, p_changes jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  c jsonb; v_cols text; v_same text; v_n int; v_done int := 0;
begin
  if p_table not in ('synced_transactions', 'transaction_actions', 'liabilities', 'investment_holdings',
                     'investment_securities', 'category_budgets', 'user_category_map') then
    raise exception 'unknown table';
  end if;
  v_same := case when p_table in ('category_budgets', 'user_category_map') then '' else ' and t.id::text = $2->>''id''' end
            || ' and to_jsonb(t) = $2';
  for c in select * from jsonb_array_elements(p_changes) loop
    if c->'del' = 'true'::jsonb then
      execute format('delete from public.%I t where t.user_id = $1', p_table) || v_same using p_user_id, c->'was';
    else
      select string_agg(format('%1$I = r.%1$I', k), ', ') into v_cols
      from jsonb_object_keys(c->'set') k where k not in ('id', 'user_id');
      execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $3) r where t.user_id = $1', p_table, v_cols) || v_same
        using p_user_id, c->'was', c->'set';
    end if;
    get diagnostics v_n = row_count;
    v_done := v_done + v_n;
  end loop;
  return v_done;
end $$;

-- 4. Reconnecting a bank: matching old and new transactions needs amounts and names, so the server
-- function does it (reconnect.js). The database says which accounts pair up, then applies the plan.
-- merge_reconnected_history stays until everyone's data is encrypted.
create or replace function public.reconnect_pairs(p_user_id uuid, p_item_id uuid)
returns table(old_id uuid, new_id uuid, old_pid text, new_pid text)
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_key text; v_inst text;
begin
  select institution_id into v_inst from plaid_items where id = p_item_id and user_id = p_user_id and status = 'active';
  if v_inst is null then return; end if;
  select public.private_get_encryption_key() into v_key;
  return query
  with old_accts as (
    select oa.id, oa.type, oa.subtype, pgp_sym_decrypt(oa.plaid_account_id_enc, v_key) as pid,
           pgp_sym_decrypt(oa.mask_enc, v_key) as mask, pgp_sym_decrypt(oa.name_enc, v_key) as nm
    from accounts oa join plaid_items oi on oi.id = oa.plaid_item_id
    where oa.user_id = p_user_id and oa.closed_at is not null
      and oi.user_id = p_user_id and oi.status = 'removed' and oi.institution_id = v_inst
  ), new_accts as (
    select na.id, na.type, na.subtype, pgp_sym_decrypt(na.plaid_account_id_enc, v_key) as pid,
           pgp_sym_decrypt(na.mask_enc, v_key) as mask, pgp_sym_decrypt(na.name_enc, v_key) as nm
    from accounts na where na.user_id = p_user_id and na.plaid_item_id = p_item_id and na.closed_at is null
  ), candidates as (
    select oc.id as o, nc.id as n, oc.pid as op, nc.pid as np,
           count(*) over (partition by oc.id) as n_for_old, count(*) over (partition by nc.id) as n_for_new
    from old_accts oc join new_accts nc on nc.type = oc.type and coalesce(nc.subtype, '') = coalesce(oc.subtype, '')
      and (case when oc.mask is not null and nc.mask is not null then oc.mask = nc.mask else oc.nm = nc.nm end)
  )
  -- Only when the pairing is unambiguous (one old account to one new account)
  select c.o, c.n, c.op, c.np from candidates c where c.n_for_old = 1 and c.n_for_new = 1;
end $$;

create or replace function public.apply_reconnect(p_user_id uuid, p_item_id uuid, p_old_id uuid, p_new_id uuid, p_plan jsonb)
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_old accounts; v_new_pid text;
begin
  select a.* into v_old from accounts a join plaid_items i on i.id = a.plaid_item_id
  where a.id = p_old_id and a.user_id = p_user_id and a.closed_at is not null and i.status = 'removed' for update of a;
  if not found then raise exception 'nothing to merge'; end if;
  select pgp_sym_decrypt(plaid_account_id_enc, public.private_get_encryption_key()) into v_new_pid
  from accounts where id = p_new_id and user_id = p_user_id and plaid_item_id = p_item_id and closed_at is null;
  if v_new_pid is null then raise exception 'new account not found'; end if;

  -- Both copies had edits: the combined ones
  update transaction_actions n set
    action_type = r.action_type, split_ways = r.split_ways, split_portion = r.split_portion,
    category_override = r.category_override, nickname = r.nickname, date_override = r.date_override, note = r.note,
    amount_override = r.amount_override, amount_fixed = r.amount_fixed, logo_override = r.logo_override,
    category_parts = r.category_parts, sealed = r.sealed, updated_at = now()
  from jsonb_populate_recordset(null::transaction_actions, p_plan->'sets') r
  where n.user_id = p_user_id and n.transaction_id = r.transaction_id;
  delete from transaction_actions where user_id = p_user_id
    and transaction_id in (select jsonb_array_elements_text(p_plan->'drop_actions'));
  update transaction_actions a set transaction_id = m->>'to'
  from jsonb_array_elements(p_plan->'moves') m
  where a.user_id = p_user_id and a.transaction_id = m->>'from';
  delete from synced_transactions where user_id = p_user_id
    and id in (select jsonb_array_elements_text(p_plan->'drop_tx'));
  update synced_transactions set plaid_item_id = p_item_id, plaid_account_id = v_new_pid, account_id = null
  where user_id = p_user_id and id in (select jsonb_array_elements_text(p_plan->'keep_tx'));

  update accounts na set
    nickname = coalesce(na.nickname, v_old.nickname), card_design_id = coalesce(na.card_design_id, v_old.card_design_id),
    apy = coalesce(na.apy, v_old.apy), bonus_target_amount = coalesce(na.bonus_target_amount, v_old.bonus_target_amount),
    bonus_start_date = coalesce(na.bonus_start_date, v_old.bonus_start_date), bonus_months = coalesce(na.bonus_months, v_old.bonus_months),
    sort_order = coalesce(na.sort_order, v_old.sort_order), is_hidden = coalesce(v_old.is_hidden, na.is_hidden),
    exclude_from_totals = coalesce(v_old.exclude_from_totals, na.exclude_from_totals),
    count_from = v_old.count_from,   -- reconnecting keeps your earlier choice
    added_later = v_old.added_later, count_choice_pending = false, updated_at = now()
  where na.id = p_new_id and na.user_id = p_user_id;
  delete from accounts where id = p_old_id and user_id = p_user_id;
  -- The old connection is done once none of its accounts are left
  delete from plaid_items i where i.id = v_old.plaid_item_id and i.user_id = p_user_id and i.status = 'removed'
    and not exists (select 1 from accounts where plaid_item_id = i.id);
end $$;

-- 5. Payment reminders: the encrypted rows too. bills.js unlocks them and checks the due date.
drop function if exists public.get_bill_reminder_rows(date, date);
create function public.get_bill_reminder_rows(p_from date, p_to date)
returns table(liability_id uuid, user_id uuid, account_id uuid, plaid_account_id text, label text, is_hidden boolean,
  closed_at timestamptz, liability_type text, next_payment_due_date date, minimum_payment_amount numeric,
  last_statement_balance numeric, last_statement_issue_date date, next_monthly_payment numeric, last_payment_date date,
  last_payment_amount numeric, loan_status text, sealed text)
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_key text;
begin
  select public.private_get_encryption_key() into v_key;
  return query
  select l.id, l.user_id, a.id,
         case when a.plaid_account_id_enc is null then null else pgp_sym_decrypt(a.plaid_account_id_enc, v_key) end,
         coalesce(nullif(a.nickname, ''), pgp_sym_decrypt(a.name_enc, v_key)),
         coalesce(a.is_hidden, false), a.closed_at, l.liability_type, l.next_payment_due_date,
         l.minimum_payment_amount, l.last_statement_balance, l.last_statement_issue_date,
         l.next_monthly_payment, l.last_payment_date, l.last_payment_amount, l.loan_status, l.sealed
  from public.liabilities l join public.accounts a on a.id = l.account_id
  where l.next_payment_due_date between p_from and p_to
     or (l.liability_type is null and l.sealed is not null);
end $$;

revoke all on function public.seal_apply(uuid, text, jsonb), public.reconnect_pairs(uuid, uuid),
  public.apply_reconnect(uuid, uuid, uuid, uuid, jsonb), public.get_bill_reminder_rows(date, date)
  from public, anon, authenticated;
grant execute on function public.seal_apply(uuid, text, jsonb), public.reconnect_pairs(uuid, uuid),
  public.apply_reconnect(uuid, uuid, uuid, uuid, jsonb), public.get_bill_reminder_rows(date, date) to service_role;
