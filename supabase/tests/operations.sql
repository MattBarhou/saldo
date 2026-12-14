begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.accounts(id,user_id,name,type) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','First','credit'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Second','credit');
insert into public.transactions(id,user_id,account_id,source,external_id,date,merchant,merchant_key,amount_cents,kind,category_id,category_source)
select '30000000-0000-4000-8000-000000000001',user_id,'20000000-0000-4000-8000-000000000001','plaid','test','2025-01-01','Original','original',-100,'expense',id,'provider'
from public.categories where user_id='10000000-0000-4000-8000-000000000001' and key='housing';

set local role anon;
do $$
begin
  begin
    perform public.delete_transaction('30000000-0000-4000-8000-000000000001');
    raise exception 'anonymous RPC';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.effective_transactions;
    raise exception 'anonymous view';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
declare
  imported uuid := '30000000-0000-4000-8000-000000000001';
  input jsonb := '{"accountId":"20000000-0000-4000-8000-000000000001","date":"2025-01-01","merchant":"Test","amountCents":-1,"kind":"expense"}';
  cat uuid := (select id from public.categories where key='income');
  purchase uuid;
  refund uuid;
  edited public.effective_transactions;
begin
  select id into strict purchase from public.save_transaction(input || jsonb_build_object('categoryId',cat),null,'test');
  select * into strict edited from public.save_transaction('{"categoryId":null,"amountCents":-2}',purchase);
  if edited.category_source<>'default' or edited.amount_cents<>-2 then raise exception 'manual edit'; end if;
  select id into strict refund from public.save_transaction(input || jsonb_build_object('refundOfId',purchase,'kind','refund','amountCents',2),null,'test');
  perform public.save_transaction(jsonb_build_object('date','2022-12-31','categoryId',cat),purchase);
  if not exists(select from public.effective_transactions where id=refund and date='2025-01-01'
      and category_id=cat and category_source='override' and visible)
    then raise exception 'cross-period refund category'; end if;
  begin
    perform public.save_transaction('{"amountCents":"-100"}',purchase);
    raise exception 'unexpected string amount';
  exception when check_violation then null; end;
  perform public.delete_transaction(purchase);
  if exists(select from public.transactions where id=purchase or refund_of_id=purchase) then raise exception 'dependent links'; end if;
  select * into strict edited from public.save_transaction(jsonb_build_object('categoryId',cat,'merchant','Edited'),imported,'edited');
  if edited.category_id<>cat or edited.merchant<>'Edited' or edited.category_source<>'override'
    or (select merchant from public.transactions where id=imported)<>'Original' then raise exception 'override'; end if;
  begin
    perform public.save_transaction('{"kind":"income","note":"invalid"}',imported);
    raise exception 'invalid sign';
  exception when check_violation then null; end;
  select * into strict edited from public.save_transaction('{"categoryId":null}',imported);
  if edited.category_source<>'provider' or edited.note is not null or edited.merchant<>'Edited' then raise exception 'rollback or clear'; end if;
  begin
    perform public.save_transaction('{"amountCents":-4}',imported);
    raise exception 'provider mutation';
  exception when check_violation then null; end;
  begin
    perform public.save_transaction('{"accountId":"20000000-0000-4000-8000-000000000002"}',refund);
    raise exception 'foreign reference';
  exception when no_data_found then null; end;
end $$;

set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
do $$
declare imported uuid := '30000000-0000-4000-8000-000000000001';
begin
  if exists(select from public.effective_transactions) or exists(select from public.transaction_overrides)
    then raise exception 'foreign read'; end if;
  begin
    perform public.save_transaction(jsonb_build_object(
      'accountId','20000000-0000-4000-8000-000000000002','date','2025-01-01',
      'merchant','Refund','amountCents',1,'kind','refund','refundOfId',imported),null,'refund');
    raise exception 'foreign refund';
  exception when no_data_found then null; end;
  begin
    perform public.save_transaction('{"note":"bad"}',imported);
    raise exception 'foreign patch';
  exception when no_data_found then null; end;
  begin
    perform public.delete_transaction(imported);
    raise exception 'foreign delete';
  exception when no_data_found then null; end;
end $$;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
select public.delete_transaction('30000000-0000-4000-8000-000000000001');
do $$
begin
  if exists(select from public.effective_transactions where source='plaid')
    or not exists(select from public.transactions where source='plaid' and deleted_at is not null)
    then raise exception 'tombstone'; end if;
end $$;
reset role;
insert into public.transactions(user_id,account_id,source,date,merchant,merchant_key,amount_cents,kind,category_id,category_source,duplicate_of_id,duplicate_decision)
select user_id,account_id,'manual',date,merchant,merchant_key,amount_cents,kind,category_id,'default',id,'exclude'
from public.transactions where kind='refund';
set local role authenticated;
do $$
begin
  perform public.delete_transaction(id) from public.effective_transactions where kind='refund' and visible;
  if exists(select from public.effective_transactions where visible)
    or not exists(select from public.effective_transactions where not visible and duplicate_of_id is null)
    then raise exception 'suppressed entry resurrected'; end if;
end $$;
rollback;
