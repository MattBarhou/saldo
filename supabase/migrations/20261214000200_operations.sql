create view public.effective_transactions with (security_invoker=true) as
select t.user_id, t.id, t.account_id, t.date,
  coalesce(o.merchant,t.merchant) as merchant, t.amount_cents,t.currency,
  -- Resolve the original purchase before PostgREST applies date/account/category filters.
  coalesce(po.category_id,p.category_id,o.category_id,t.category_id) as category_id,
  coalesce(o.kind,t.kind) as kind,t.status,t.source,
  case when po.category_id is not null then 'override'
       when p.id is not null then p.category_source
       when o.category_id is null then t.category_source else 'override' end as category_source,
  t.duplicate_of_id,t.duplicate_decision,
  case when o.clear_refund then null else coalesce(o.refund_of_id,t.refund_of_id) end as refund_of_id,
  t.note,greatest(t.updated_at,o.updated_at) as updated_at,
  t.duplicate_decision is distinct from 'exclude' as visible
from public.transactions t left join public.transaction_overrides o
  on (t.user_id,t.id)=(o.user_id,o.transaction_id)
left join public.transactions p on p.user_id=t.user_id and p.id=
  case when o.clear_refund then null else coalesce(o.refund_of_id,t.refund_of_id) end
  and p.deleted_at is null and p.removed_at is null and p.duplicate_decision is distinct from 'exclude'
left join public.transaction_overrides po on (p.user_id,p.id)=(po.user_id,po.transaction_id)
where t.removed_at is null and t.deleted_at is null;

revoke all on public.effective_transactions from public,anon,authenticated;
grant select on public.effective_transactions to authenticated;

-- One atomic mutation. Only explicit fields are writable. Never accept an owner.
create function public.save_transaction(changes jsonb, target uuid default null, normalized_key text default null)
returns setof public.effective_transactions
language plpgsql security definer set search_path='' as $$
declare
  owner_id uuid := auth.uid();
  current_row public.effective_transactions;
  result public.effective_transactions;
  account uuid := (changes->>'accountId')::uuid;
  category uuid := (changes->>'categoryId')::uuid;
  refund uuid := (changes->>'refundOfId')::uuid;
  fallback uuid;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if changes is null or jsonb_typeof(changes)<>'object' or changes='{}'
    or changes - array['accountId','date','merchant','amountCents','kind','categoryId','refundOfId','note','duplicateDecision'] <> '{}'
    then raise check_violation; end if;

  if changes ? 'amountCents' and (jsonb_typeof(changes->'amountCents') <> 'number'
      or changes->>'amountCents' !~ '^-?[0-9]+$') then raise check_violation; end if;
  if changes ? 'merchant' and (jsonb_typeof(changes->'merchant') <> 'string'
      or nullif(trim(normalized_key),'') is null) then raise check_violation; end if;
  if changes ? 'note' and jsonb_typeof(changes->'note') not in ('string','null')
    then raise check_violation; end if;
  if target is not null then
    perform 1 from public.transactions where user_id=owner_id and id=target for update;
    select * into current_row from public.effective_transactions where user_id=owner_id and id=target;
    if not found then raise no_data_found; end if;
    if current_row.source<>'manual' and changes ?| array['accountId','date','amountCents']
      then raise check_violation; end if;
  end if;
  if changes ? 'duplicateDecision' and current_row.duplicate_of_id is null then raise check_violation; end if;
  if account is not null and not exists(select from public.accounts where user_id=owner_id and id=account)
    then raise no_data_found; end if;
  if category is not null and not exists(select from public.categories where user_id=owner_id and id=category)
    then raise no_data_found; end if;
  if refund is not null then
    perform 1 from public.transactions where user_id=owner_id and id=refund for update;
    if not exists(select from public.effective_transactions where user_id=owner_id and id=refund)
      then raise no_data_found; end if;
    if refund=target or not exists(select from public.effective_transactions where user_id=owner_id and id=refund and kind='expense')
      then raise check_violation; end if;
  end if;

  if target is null then
    select id into strict fallback from public.categories where user_id=owner_id and key='uncategorized';
    insert into public.transactions(user_id,account_id,source,date,merchant,merchant_key,amount_cents,kind,category_id,category_source,note,refund_of_id)
    values(owner_id,account,'manual',(changes->>'date')::date,changes->>'merchant',normalized_key,
      (changes->>'amountCents')::bigint,changes->>'kind',fallback,'default',changes->>'note',refund)
    returning id into target;
  else
    update public.transactions set
      account_id=coalesce(account,account_id),
      date=coalesce((changes->>'date')::date,date),
      amount_cents=coalesce((changes->>'amountCents')::bigint,amount_cents),
      merchant=case when source='manual' then coalesce(changes->>'merchant',merchant) else merchant end,
      merchant_key=case when source='manual' and changes ? 'merchant' then normalized_key else merchant_key end,
      kind=case when source='manual' then coalesce(changes->>'kind',kind) else kind end,
      refund_of_id=case when source='manual' and changes ? 'refundOfId' then refund else refund_of_id end,
      note=case when changes ? 'note' then changes->>'note' else note end,
      duplicate_decision=coalesce(changes->>'duplicateDecision',duplicate_decision)
    where user_id=owner_id and id=target;
  end if;

  if changes ? 'categoryId' or current_row.source in ('csv','plaid') then
    insert into public.transaction_overrides as o(user_id,transaction_id,category_id,merchant,merchant_key,kind,refund_of_id,clear_refund)
    values(owner_id,target,category,
      case when current_row.source<>'manual' then changes->>'merchant' end,
      case when current_row.source<>'manual' then normalized_key end,
      case when current_row.source<>'manual' then changes->>'kind' end,
      case when current_row.source<>'manual' then refund end,
      coalesce(current_row.source<>'manual' and changes ? 'refundOfId' and refund is null,false))
    on conflict(user_id,transaction_id) do update set
      category_id=case when changes ? 'categoryId' then excluded.category_id else o.category_id end,
      merchant=coalesce(excluded.merchant,o.merchant),
      merchant_key=coalesce(excluded.merchant_key,o.merchant_key),
      kind=coalesce(excluded.kind,o.kind),
      refund_of_id=case when changes ? 'refundOfId' then excluded.refund_of_id else o.refund_of_id end,
      clear_refund=case when changes ? 'refundOfId' then excluded.clear_refund else o.clear_refund end;
  end if;

  select * into strict result from public.effective_transactions where user_id=owner_id and id=target;
  if (result.kind='expense' and result.amount_cents>0)
    or (result.kind in ('income','refund') and result.amount_cents<0)
    or (result.kind<>'refund' and result.refund_of_id is not null)
    or (result.kind<>'expense' and exists(select from public.effective_transactions
      where user_id=owner_id and refund_of_id=target))
    then raise check_violation; end if;
  return next result;
end $$;

create function public.delete_transaction(target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then raise insufficient_privilege; end if;
  perform 1 from public.transactions where user_id=owner_id and id=target
    and deleted_at is null and removed_at is null for update;
  if not found then raise no_data_found; end if;
  update public.transaction_overrides set refund_of_id=null,clear_refund=true
    where user_id=owner_id and refund_of_id=target;
  update public.transactions set refund_of_id=null where user_id=owner_id and refund_of_id=target;
  -- Removing a duplicate's original must not resurrect an explicitly suppressed row.
  update public.transactions set duplicate_of_id=null
    where user_id=owner_id and duplicate_of_id=target;
  delete from public.transactions where user_id=owner_id and id=target and source='manual';
  if not found then
    update public.transactions set deleted_at=now() where user_id=owner_id and id=target;
  end if;
end $$;

revoke all on function public.save_transaction(jsonb,uuid,text),public.delete_transaction(uuid) from public,anon,authenticated;
grant execute on function public.save_transaction(jsonb,uuid,text),public.delete_transaction(uuid) to authenticated;
