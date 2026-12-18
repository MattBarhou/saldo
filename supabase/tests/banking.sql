-- Synthetic, transactional acceptance. Requires migrated isolated postgres.
begin;
do $$
declare actor text;
begin
  foreach actor in array array['anon','authenticated'] loop
    if has_schema_privilege(actor,'private','usage') or exists(
      select from pg_proc where pronamespace='public'::regnamespace
        and proname in ('bank_action','bank_job','bank_link','bank_claim','bank_apply','bank_webhook')
        and has_function_privilege(actor,oid,'execute')
    ) then raise exception 'banking privileges leaked'; end if;
  end loop;
end $$;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
set local role anon;
do $$ begin
  begin perform public.bank_claim('sandbox'); raise exception 'anonymous claim';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
do $$ begin
  begin perform public.bank_claim('sandbox'); raise exception 'browser claim';
  exception when insufficient_privilege then null; end;
  begin perform envelope from private.connection_secrets; raise exception 'read secrets';
  exception when insufficient_privilege then null; end;
  begin perform external_id from public.accounts; raise exception 'read provider ID';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$
declare
  u uuid:='10000000-0000-4000-8000-000000000001';
  other_owner uuid:='10000000-0000-4000-8000-000000000002';
  cid uuid:=gen_random_uuid();
  new_account uuid:=gen_random_uuid();
  env text:='sandbox';
  p jsonb:=jsonb_build_object('attemptId',gen_random_uuid(),'key',gen_random_uuid(),
    'expiration',now()+interval '10 minutes','digest','sample','itemId','example',
    'envelope','{"version":"one","nonce":"AAAAAAAAAAAAAAAA","tag":"AAAAAAAAAAAAAAAAAAAAAA==","ciphertext":"YQ=="}'::jsonb);
  snap jsonb:='{"accounts":[{"externalId":"checking","name":"Example","type":"chequing","currency":"CAD",
    "balance":{"currentCents":1200,"availableCents":900,"fetchedAt":"2026-01-01T00:00:00Z","source":"cached"}}],"unsupportedIds":[]}';
  q jsonb; stale jsonb; r jsonb; b jsonb; row_data jsonb; tid uuid; acct uuid; manual uuid; original jsonb;
begin
  perform public.bank_link(u,env,'start','{}');
  perform public.bank_link(u,env,'save',p);
  begin perform public.bank_link(other_owner,env,'reserve',p); raise exception 'foreign attempt';
  exception when no_data_found then null; end;
  perform public.bank_link(u,env,'reserve',p);
  begin perform public.bank_link(u,env,'reserve',p); raise exception 'double exchange';
  exception when unique_violation then null; end;
  p:=p||jsonb_build_object('connectionId',cid,'snapshot',snap,'name','Example','institutionId','sample');
  perform public.bank_link(u,env,'stage',p);
  original:=public.bank_link(u,env,'activate',p);
  if public.bank_link(u,env,'reserve',p) is distinct from original then raise exception 'lost replay'; end if;
  if public.bank_connections(env)<>'[]' then raise exception 'foreign read'; end if;
  begin perform public.bank_action(other_owner,env,cid,'sync'); raise exception 'foreign action';
  exception when no_data_found then null; end;
  begin delete from auth.users where id=u; raise exception 'deleted active owner';
  exception when foreign_key_violation or restrict_violation then null; end;
  begin
    insert into public.connections(user_id,environment,institution_id,institution,provider_item_id,status)
      values(u,env,'sample','Duplicate','other','active');
    raise exception 'duplicate institution';
  exception when unique_violation then null; end;
  perform set_config('request.jwt.claim.sub',u::text,true);
  select id into strict acct from public.accounts where connection_id=cid and current_cents=1200;
  select id into strict manual from public.save_transaction(jsonb_build_object('accountId',acct,'date','2026-01-01',
    'merchant','Manual','amountCents',-50,'kind','expense'),null,'manual');
  stale:=public.bank_claim(env)->'claim';
  if public.bank_claim(env) is not null then raise exception 'concurrent claim'; end if;
  update private.bank_jobs set lease_until=now()-interval '1 second' where connection_id=cid;
  q:=public.bank_claim(env)->'claim';
  begin perform public.bank_job(stale,'renew'); raise exception 'stale worker';
  exception when serialization_failure then null; end;
  perform public.bank_job(q,'renew');
  if not (public.bank_job(q,'read')->'accountIds' @>
    jsonb_build_array(jsonb_build_object('externalId','checking','id',acct)))
    then raise exception 'missing first sync identity'; end if;
  perform public.bank_webhook(env,'example',repeat('a',64),'sync');
  perform public.bank_webhook(env,'example',repeat('a',64),'sync');
  if (select generation from private.bank_jobs where connection_id=cid)<>2 then raise exception 'webhook replay'; end if;
  row_data:=jsonb_build_object('externalId','pending','externalAccountId','checking','merchant','Example',
    'merchantKey','example','date','2026-01-01','amountCents',-100,'kind','expense','currency','CAD',
    'status','pending','categorySource','provider','categoryId',(select id from public.categories where user_id=u and key='housing'));
  b:=jsonb_build_object('snapshot',snap,'changes',jsonb_build_object('upserts',jsonb_build_array(row_data),
    'suggestions',jsonb_build_array(jsonb_build_object('externalId','pending','duplicateOfId',manual)),
    'replacements','[]'::jsonb,'removed','[]'::jsonb,'nextCursor','first','history','initial'));
  begin
    perform public.bank_apply(q,jsonb_set(b,'{changes,suggestions,0,duplicateOfId}',to_jsonb(gen_random_uuid())));
    raise exception 'accepted bad duplicate';
  exception when foreign_key_violation then null; end;
  if exists(select from public.transactions where source='plaid' and user_id=u)
    or exists(select from public.connections where id=cid and cursor is not null) then raise exception 'rollback'; end if;
  r:=public.bank_apply(q,b);
  if r->>'added'<>'1' then raise exception 'initial count'; end if;
  select id into strict tid from public.transactions where user_id=u and source='plaid';
  -- Roll this branch back to exercise exclusion against the same initial pair below.
  begin
    perform public.save_transaction(jsonb_build_object('duplicateDecision','keep','categoryId',
      (select id from public.categories where user_id=u and key='health')),tid,null);
    q:=public.bank_claim(env)->'claim';
    if exists(select from jsonb_array_elements(public.bank_job(q,'read')->'existing') x
      where x->>'externalId'='pending' and x->'row'->>'categorySource'='override')
      then raise exception 'override leaked into provider baseline'; end if;
    b:=jsonb_set(b,'{snapshot,accounts,1}',(snap->'accounts'->0)||'{"externalId":"new"}');
    b:=b||jsonb_build_object('newAccounts',jsonb_build_array(jsonb_build_object('externalId','new','id',new_account)));
    perform public.bank_apply(q,b);
    if not exists(select from public.accounts where connection_id=cid and external_id='new' and id=new_account)
      then raise exception 'new account mapping'; end if;
    if not exists(select from public.effective_transactions where id=tid and duplicate_of_id is null
      and visible and duplicate_decision='keep' and category_source='override') then raise exception 'keep lost'; end if;
    perform public.save_transaction('{"categoryId":null}',tid,null);
    if not exists(select from public.effective_transactions where id=tid and category_source='provider')
      then raise exception 'override did not clear'; end if;
    raise sqlstate 'PT001';
  exception when sqlstate 'PT001' then null; end;
  perform public.save_transaction('{"duplicateDecision":"exclude","merchant":"Mine"}',tid,'mine');
  q:=public.bank_claim(env)->'claim';
  if q->>'cursor' is distinct from 'first' or jsonb_array_length(public.bank_job(q,'read')->'existing')<>2
    then raise exception 'lost queued work'; end if;
  row_data:=row_data||'{"externalId":"posted","status":"posted","pendingExternalId":"pending","amountCents":-120}';
  b:=jsonb_build_object('snapshot',snap,'changes',jsonb_build_object('upserts',jsonb_build_array(row_data),
    'suggestions','[]'::jsonb,'replacements','[{"pendingId":"pending","postedId":"posted"}]'::jsonb,
    'removed','["pending"]'::jsonb,'nextCursor','second','history','complete'));
  r:=public.bank_apply(q,b);
  if r->>'modified'<>'1' or not exists(select from public.effective_transactions where id=tid and not visible
    and status='posted' and amount_cents=-120 and merchant='Mine') then raise exception 'pending identity'; end if;
  perform public.bank_action(u,env,cid,'sync');
  q:=public.bank_claim(env)->'claim';
  r:=public.bank_apply(q,b);
  if r->>'modified'<>'0' or r->>'added'<>'0' then raise exception 'batch replay'; end if;
  perform public.bank_action(u,env,cid,'sync');
  q:=public.bank_claim(env)->'claim';
  r:=public.bank_apply(q,jsonb_set(jsonb_set(b,'{changes,upserts}','[]'),'{changes,removed}','["posted"]'));
  if r->>'removed'<>'1' then raise exception 'removal'; end if;
  perform public.bank_action(u,env,cid,'sync');
  stale:=public.bank_claim(env)->'claim';
  perform public.bank_action(u,env,cid,'disconnect',true);
  begin perform public.bank_apply(stale,b); raise exception 'disconnect race';
  exception when no_data_found or serialization_failure then null; end;
  begin perform public.bank_action(u,env,cid,'purge'); raise exception 'early purge';
  exception when unique_violation then null; end;
  q:=public.bank_claim(env)->'claim';
  perform public.bank_job(q,'fail','{"issue":"revocation"}');
  if not exists(select from private.connection_secrets where connection_id=cid) then raise exception 'lost revocation'; end if;
  update private.bank_jobs set due_at=now() where connection_id=cid;
  q:=public.bank_claim(env)->'claim';
  perform public.bank_job(q,'revoked');
  if exists(select from private.connection_secrets where connection_id=cid)
    or not exists(select from public.transactions where id=tid) then raise exception 'retention'; end if;
  perform public.bank_action(u,env,cid,'purge');
  if exists(select from public.transactions where id=tid) or not exists(select from public.transactions where id=manual)
    or exists(select from public.accounts where id=acct and connection_id is not null) then raise exception 'purge'; end if;

  -- A new exchange that fails eligibility must be reclaimable by the revoker.
  p:=p||jsonb_build_object('attemptId',gen_random_uuid(),'key',gen_random_uuid(),'connectionId',null);
  perform public.bank_link(u,env,'save',p);
  perform public.bank_link(u,env,'reserve',p);
  cid:=gen_random_uuid();
  p:=p||jsonb_build_object('connectionId',cid);
  perform public.bank_link(u,env,'stage',p);
  q:=public.bank_link(u,env,'abort',p);
  perform public.bank_job(q,'revoked');
  if exists(select from private.connection_secrets where connection_id=cid) then raise exception 'failed compensation'; end if;
end $$;
rollback;
