-- Run only in an isolated test database as postgres. No persistent data.
begin;
insert into auth.users(id) values
 ('10000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002');
insert into public.accounts(id,user_id,name,type) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','First','credit'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Second','credit');

set local role anon;
do $$
begin
  begin
    perform 1 from public.accounts;
    raise exception 'anonymous read';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.accounts(name,type) values ('Anon','credit');
    raise exception 'anonymous write';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
begin
  if (select count(*) from public.categories)<>12 or (select count(*) from public.accounts)<>1 then
    raise exception 'owner scope or seeds';
  end if;
  update public.accounts set name='Bad' where id='20000000-0000-4000-8000-000000000002';
  if found then raise exception 'foreign write'; end if;
  begin
    insert into public.accounts(user_id,name,type) values ('10000000-0000-4000-8000-000000000002','Bad','credit');
    raise exception 'spoofed owner';
  exception when insufficient_privilege then null; end;
  insert into public.accounts(name,type) values ('Mine','credit');
  if has_column_privilege('authenticated','public.transactions','external_id','SELECT')
    or has_column_privilege('authenticated','public.accounts','external_id','SELECT')
    or has_function_privilege('anon','public.save_transaction(jsonb,uuid,text)','EXECUTE')
    or has_function_privilege('authenticated','public.seed_categories(uuid)','EXECUTE')
    then raise exception 'excess privileges'; end if;
  begin
    update public.accounts set external_id='Bad';
    raise exception 'provider write';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$
begin
  begin
    insert into public.transactions(user_id,account_id,source,date,merchant,merchant_key,amount_cents,kind,category_id,category_source)
    select user_id,'20000000-0000-4000-8000-000000000002','manual','2025-01-01','Test','test',-1,'expense',id,'default'
    from public.categories where user_id='10000000-0000-4000-8000-000000000001' and key='housing';
    raise exception 'foreign account reference';
  exception when foreign_key_violation then null; end;
end $$;
rollback;
