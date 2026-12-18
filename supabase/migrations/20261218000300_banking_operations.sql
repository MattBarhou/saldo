grant select(current_cents,available_cents,fetched_at,as_of,balance_source) on public.accounts to authenticated;

-- A kept pair is resolved even for direct reads of the invoker view.
-- The decision survives provider updates and prevents future suggestions.
create function private.resolve_kept_pair() returns trigger language plpgsql set search_path='' as $$
begin
  if new.duplicate_decision='keep' then new.duplicate_of_id:=null; end if;
  return new;
end $$;
create trigger resolve_kept_pair before update of duplicate_decision on public.transactions
  for each row execute function private.resolve_kept_pair();
update public.transactions set duplicate_of_id=null where duplicate_decision='keep' and duplicate_of_id is not null;

create function private.instant(ts timestamptz) returns text language sql stable set search_path='' as $$
  select to_char(ts at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;
create function private.connection_dto(c public.connections) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',c.id,'institution',c.institution,'status',c.status,
    'lastSyncedAt',private.instant(c.last_synced_at),'retainHistory',c.retain_history,
    'unsupportedAccountCount',c.unsupported_count,'sync',jsonb_build_object(
    'phase',c.phase,'history',c.history,'revision',c.revision,'requestedFrom',c.requested_from,
    'earliestPosted',c.earliest_posted,'lastResult',c.last_result,'issue',c.issue))
$$;
create function public.bank_connections(env text, target uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(private.connection_dto(c) order by c.id),'[]')
  from public.connections c where c.user_id=auth.uid() and c.environment=env
    and (target is null or c.id=target) and (c.institution_id is not null or c.status='disconnected')
$$;
revoke all on function public.bank_connections from public,anon;
grant execute on function public.bank_connections to authenticated;

create function private.throttle(owner_id uuid, op text, cap integer) returns void
language plpgsql set search_path='' as $$
declare n integer;
begin
  insert into private.bank_limits as l values(owner_id,op,date_trunc('minute',now()),1)
  on conflict(user_id,action) do update set bucket=excluded.bucket,
    hits=case when l.bucket=excluded.bucket then l.hits+1 else 1 end returning hits into n;
  if n>cap then raise sqlstate 'PT429'; end if;
end $$;

create function private.snap(owner_id uuid, target uuid, snapshot jsonb, new_accounts jsonb default '[]') returns void
language plpgsql set search_path='' as $$
declare a jsonb; b jsonb;
begin
  if jsonb_array_length(snapshot->'accounts')=0 or exists (
    select from public.accounts x where x.user_id=owner_id and x.connection_id=target
    and not exists(select from jsonb_array_elements(snapshot->'accounts') s
      where s->>'externalId'=x.external_id and s->>'type'=x.type))
    then raise check_violation; end if;
  for a in select * from jsonb_array_elements(snapshot->'accounts') loop
    b:=a->'balance';
    insert into public.accounts(id,user_id,connection_id,external_id,name,provider_name,type,mask,currency,
      current_cents,available_cents,fetched_at,as_of,balance_source)
    values(coalesce((select (n->>'id')::uuid from jsonb_array_elements(new_accounts) n
      where n->>'externalId'=a->>'externalId'),gen_random_uuid()),
      owner_id,target,a->>'externalId',a->>'name',a->>'name',a->>'type',a->>'mask',a->>'currency',
      (b->>'currentCents')::bigint,(b->>'availableCents')::bigint,(b->>'fetchedAt')::timestamptz,
      (b->>'asOf')::timestamptz,b->>'source')
    on conflict(user_id,connection_id,external_id) do update set
      provider_name=excluded.provider_name,mask=excluded.mask,current_cents=excluded.current_cents,
      available_cents=excluded.available_cents,fetched_at=excluded.fetched_at,
      as_of=excluded.as_of,balance_source=excluded.balance_source;
  end loop;
  update public.connections set unsupported_count=jsonb_array_length(snapshot->'unsupportedIds')
    where user_id=owner_id and id=target;
end $$;

-- Reserve exchange before the non-repeatable provider write. Stage an encrypted
-- revocation job immediately afterwards so a crash during inspection is recoverable.
create function public.bank_link(owner_id uuid, env text, op text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  attempt uuid:=(p->>'attemptId')::uuid;
  target uuid:=(p->>'connectionId')::uuid;
  k uuid:=(p->>'key')::uuid;
  a private.link_attempts;
  c public.connections;
  token jsonb;
begin
  if env='production' and op in ('start','reserve','resume','save','activate') and not exists
    (select from private.bank_approvals where user_id=owner_id) then raise insufficient_privilege; end if;
  if op='start' or op='save' then
    if op='start' then perform private.throttle(owner_id,'link',6); end if;
    if target is not null then
      select * into strict c from public.connections where user_id=owner_id and id=target
        and environment=env and status in ('active','attention') for update;
      select envelope into strict token from private.connection_secrets where user_id=owner_id and connection_id=target;
    end if;
    if op='start' then return jsonb_build_object('itemId',c.provider_item_id,'envelope',token); end if;
    if (p->>'expiration')::timestamptz<=now() then raise check_violation; end if;
    insert into private.link_attempts(id,user_id,environment,mode,connection_id,expires_at,envelope)
      values(attempt,owner_id,env,case when target is null then 'create' else 'update' end,
        target,(p->>'expiration')::timestamptz,p->'envelope');
    return null;
  end if;
  select * into strict a from private.link_attempts where id=attempt and user_id=owner_id and environment=env for update;
  if op='resume' and a.state='open' and a.expires_at>now() and (a.connection_id is null or exists(
    select from public.connections where user_id=owner_id and id=a.connection_id and status in ('active','attention')))
    then return jsonb_build_object('envelope',a.envelope,'connectionId',a.connection_id,'expiration',private.instant(a.expires_at)); end if;
  if a.mode<>'create' or k is null then raise unique_violation; end if;
  if op='reserve' and a.state='open' and a.expires_at>now() then
    perform private.throttle(owner_id,'exchange',6);
    update private.link_attempts set state='exchanging',exchange_key=k,digest=p->>'digest',envelope=null where id=attempt;
    return null;
  end if;
  if k is distinct from a.exchange_key or a.digest is distinct from (p->>'digest') then raise unique_violation; end if;
  if op='reserve' and a.state='complete' then
    return (select private.connection_dto(x) from public.connections x where x.user_id=owner_id and x.id=a.connection_id);
  end if;
  if op='stage' and a.state='exchanging' then
    insert into public.connections(user_id,id,environment,institution,provider_item_id,status)
      values(owner_id,target,env,'Bank',p->>'itemId','disconnecting');
    insert into private.connection_secrets values(owner_id,target,env,p->'envelope');
    insert into private.bank_jobs(user_id,connection_id,environment,due_at)
      values(owner_id,target,env,now()+interval '2 minutes');
    update private.link_attempts set state='staged',connection_id=target where id=attempt;
    return null;
  end if;
  if a.state<>'staged' or a.connection_id is distinct from target or op not in ('activate','abort')
    then raise unique_violation; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
  select * into strict c from public.connections where user_id=owner_id and environment=env and id=target
    and status='disconnecting' and provider_item_id=p->>'itemId' for update;
  update private.bank_jobs set due_at=now() where user_id=owner_id and connection_id=target and lease_id is null;
  if not found then raise unique_violation; end if;
  if op='abort' then
    update private.link_attempts set state='failed' where id=attempt;
    update public.connections set phase='running' where user_id=owner_id and id=target;
    update private.bank_jobs set lease_id=gen_random_uuid(),claimed=generation,
      lease_until=clock_timestamp()+interval '75 seconds',attempts=1
      where user_id=owner_id and connection_id=target
      returning jsonb_build_object('userId',owner_id,'connectionId',target,'environment',env,
        'leaseId',lease_id,'generation',claimed,'revision',c.revision,'cursor',c.cursor) into token;
    return token;
  end if;
  perform private.snap(owner_id,target,p->'snapshot');
  update public.connections set status='active',institution=p->>'name',institution_id=p->>'institutionId',
    requested_from=(now() at time zone 'America/Toronto')::date-730
    where user_id=owner_id and id=target returning * into c;
  update private.link_attempts set state='complete' where id=attempt;
  return private.connection_dto(c);
end $$;

create function private.erase_history(owner_id uuid,target uuid) returns void
language plpgsql set search_path='' as $$
begin
  update public.connections set institution='Bank',institution_id=null,retain_history=false,
    requested_from=null,earliest_posted=null,last_result=null,last_synced_at=null,
    unsupported_count=0,history='unknown',revision=revision+1
    where id=target and user_id=owner_id and status='disconnected' and revoked_at is not null;
  if not found then raise unique_violation; end if;
  delete from public.transactions t using public.accounts a where a.user_id=owner_id and a.connection_id=target
    and t.user_id=a.user_id and t.account_id=a.id and t.source='plaid';
  delete from public.accounts a where a.user_id=owner_id and a.connection_id=target
    and not exists(select from public.transactions t where t.user_id=owner_id and t.account_id=a.id)
    and not exists(select from public.imports i where i.user_id=owner_id and i.account_id=a.id);
  update public.accounts set connection_id=null,external_id=null,provider_name=null,mask=null,
    name=case when name=provider_name then 'Archived account' else name end
    where user_id=owner_id and connection_id=target;
end $$;

create function private.queue(owner_id uuid,target uuid) returns void
language plpgsql set search_path='' as $$
begin
  update private.bank_jobs set generation=generation+1,due_at=now(),
    attempts=case when lease_id is null then 0 else attempts end
    where user_id=owner_id and connection_id=target;
  if not found then raise no_data_found; end if;
  update public.connections set phase='queued' where user_id=owner_id and id=target and phase<>'running';
end $$;

create function public.bank_action(owner_id uuid,env text,target uuid,op text,retain boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.connections;
begin
  perform private.throttle(owner_id,op,10);
  select * into strict c from public.connections where user_id=owner_id and id=target and environment=env
    and (institution_id is not null or status='disconnected') for update;
  if op='purge' then
    if c.status='disconnected' and not c.retain_history then return null; end if;
    perform private.erase_history(owner_id,target);
    return null;
  elsif op='disconnect' then
    if c.status='disconnected' then return private.connection_dto(c); end if;
    if c.status<>'disconnecting' then
      update public.connections set status='disconnecting',retain_history=retain,issue=null,phase='queued'
        where user_id=owner_id and id=target;
      update private.bank_jobs set lease_id=null,lease_until=null,claimed=null where user_id=owner_id and connection_id=target;
    elsif c.retain_history<>retain then raise unique_violation;
    else return private.connection_dto(c);
    end if;
  elsif op='sync' and c.status in ('active','attention') then
    if c.issue='consent' and not exists(select from private.link_attempts where user_id=owner_id
      and connection_id=target and mode='update' and state='open' and expires_at>now())
      then raise unique_violation; end if;
  else raise unique_violation;
  end if;
  perform private.queue(owner_id,target);
  return (select private.connection_dto(x) from public.connections x where x.user_id=owner_id and x.id=target);
end $$;

create function public.bank_webhook(env text,item text,digest_hex text,event text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.connections;
begin
  insert into private.webhook_receipts(environment,digest) values(env,digest_hex) on conflict do nothing;
  if not found then return; end if;
  select * into c from public.connections where environment=env and provider_item_id=item
    and status in ('active','attention') for update;
  if not found then return; end if;
  if event in ('consent','reauth') then
    update private.bank_jobs set generation=generation+1,claimed=null,lease_id=null,lease_until=null,due_at=null
      where user_id=c.user_id and connection_id=c.id;
    update public.connections set status='attention',phase='failed',
      issue=case when issue='consent' then issue else event end where user_id=c.user_id and id=c.id;
    delete from private.link_attempts where user_id=c.user_id and connection_id=c.id and mode='update';
  elsif (event in ('sync','repaired') and c.status='active') or (event='repaired' and c.issue='reauth')
    then perform private.queue(c.user_id,c.id);
  end if;
end $$;

create function public.bank_claim(env text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.connections; j private.bank_jobs; token jsonb;
begin
  delete from private.webhook_receipts where environment=env and expires_at<=now();
  delete from private.link_attempts where environment=env and
    ((state='open' and expires_at<=now()) or created_at<now()-interval '30 days');
  delete from private.bank_limits where bucket<now()-interval '30 days';
  select x.* into c from public.connections x join private.bank_jobs b
    on (x.user_id,x.id)=(b.user_id,b.connection_id)
    where x.environment=env and b.due_at<=now() and (b.lease_id is null or b.lease_until<=now())
      and x.status<>'disconnected' and (env='sandbox' or x.status='disconnecting'
        or exists(select from private.bank_approvals where user_id=x.user_id))
    order by (x.status='disconnecting') desc,b.due_at,x.id limit 1 for update of x skip locked;
  if not found then return null; end if;
  update private.bank_jobs set lease_id=gen_random_uuid(),claimed=generation,
    lease_until=clock_timestamp()+interval '75 seconds',attempts=attempts+1
    where user_id=c.user_id and connection_id=c.id returning * into strict j;
  update public.connections set phase='running' where user_id=c.user_id and id=c.id;
  select envelope into strict token from private.connection_secrets where user_id=c.user_id and connection_id=c.id;
  return jsonb_build_object('claim',jsonb_build_object('userId',c.user_id,'connectionId',c.id,
    'environment',env,'leaseId',j.lease_id,'generation',j.claimed,'revision',c.revision,'cursor',c.cursor),
    'revoke',c.status='disconnecting','envelope',token,'itemId',c.provider_item_id,
    'institutionId',c.institution_id);
end $$;

-- All job mutations lock the parent before the job. A new requested generation
-- can coexist with the generation currently owned by this lease.
create function private.lock_claim(q jsonb) returns public.connections
language plpgsql set search_path='' as $$
declare c public.connections;
begin
  select * into strict c from public.connections where id=(q->>'connectionId')::uuid
    and user_id=(q->>'userId')::uuid and environment=q->>'environment'
    and revision=(q->>'revision')::bigint and cursor is not distinct from (q->>'cursor')
    and phase='running' and status<>'disconnected' for update;
  perform from private.bank_jobs where user_id=c.user_id and connection_id=c.id
    and lease_id=(q->>'leaseId')::uuid and claimed=(q->>'generation')::bigint
    and lease_until>clock_timestamp() for update;
  if not found then raise serialization_failure; end if;
  return c;
end $$;

create function public.bank_job(q jsonb, op text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  c public.connections:=private.lock_claim(q);
  j private.bank_jobs;
  reason text:=p->>'issue';
  retry_at timestamptz;
  rows_json jsonb;
begin
  if op='renew' then
    update private.bank_jobs set lease_until=clock_timestamp()+interval '75 seconds'
      where user_id=c.user_id and connection_id=c.id;
    if p ? 'envelope' then
      update private.connection_secrets set envelope=p->'envelope' where user_id=c.user_id and connection_id=c.id;
    end if;
  elsif op='read' and c.status<>'disconnecting' then
    -- Include suppressed rows. Only expose external IDs in this Item's namespace.
    select jsonb_agg(jsonb_build_object('externalId',case when a.connection_id=c.id then t.external_id end,
      'suppressed',e.id is null or not e.visible,'row',jsonb_build_object(
      'id',t.id,'accountId',t.account_id,'date',t.date,'merchant',coalesce(e.merchant,o.merchant,t.merchant),
      -- Keep the provider baseline independent of editable overrides and refund projections.
      'amountCents',t.amount_cents,'currency',t.currency,'categoryId',t.category_id,
      'kind',coalesce(o.kind,t.kind),'status',t.status,'source',t.source,'recurring',false,
      'categorySource',t.category_source,
      'duplicateOfId',case when t.duplicate_decision is null then t.duplicate_of_id end,
      'refundOfId',case when o.clear_refund then null else coalesce(o.refund_of_id,t.refund_of_id) end,
      'note',t.note,'updatedAt',private.instant(greatest(t.updated_at,o.updated_at)))) order by t.id)
    into rows_json from public.transactions t join public.accounts a on (a.user_id,a.id)=(t.user_id,t.account_id)
    left join public.effective_transactions e on (e.user_id,e.id)=(t.user_id,t.id)
    left join public.transaction_overrides o on (o.user_id,o.transaction_id)=(t.user_id,t.id)
    where t.user_id=c.user_id;
    return jsonb_build_object('existing',coalesce(rows_json,'[]'),'accountIds',coalesce((
      select jsonb_agg(jsonb_build_object('externalId',external_id,'id',id))
        from public.accounts where user_id=c.user_id and connection_id=c.id),'[]'),'categories',(
      select jsonb_agg(jsonb_build_object('id',id,'key',key,'name',name,'colorKey',color_key))
        from public.categories where user_id=c.user_id));
  elsif op='fail' then
    select * into strict j from private.bank_jobs where user_id=c.user_id and connection_id=c.id;
    if c.status='disconnecting' then reason:='revocation'; end if;
    if reason='revocation' or (reason='unavailable' and (j.attempts<6 or j.generation>j.claimed)) then
      retry_at:=now()+make_interval(secs=>least(3600,15*power(2,least(j.attempts,8)))+random()*10);
    end if;
    update private.bank_jobs set lease_id=null,claimed=null,lease_until=null,due_at=retry_at
      where user_id=c.user_id and connection_id=c.id;
    update public.connections set issue=reason,phase=case when retry_at is null then 'failed' else 'queued' end,
      status=case when status='disconnecting' then status when retry_at is null then 'attention' else status end
      where user_id=c.user_id and id=c.id;
  elsif op='revoked' and c.status='disconnecting' then
    delete from private.connection_secrets where user_id=c.user_id and connection_id=c.id;
    delete from private.bank_jobs where user_id=c.user_id and connection_id=c.id;
    delete from private.provider_aliases where user_id=c.user_id and connection_id=c.id;
    delete from private.link_attempts where user_id=c.user_id and connection_id=c.id;
    -- G1 requires a provenance key for imported history. Replace provider
    -- identities with local row UUIDs once the Item can never sync again.
    update public.transactions t set external_id=t.id::text,pending_external_id=null
      from public.accounts a where a.user_id=c.user_id and a.connection_id=c.id
      and t.user_id=a.user_id and t.account_id=a.id and t.source='plaid';
    update public.accounts set archived=true,external_id=id::text,current_cents=null,available_cents=null,
      fetched_at=null,as_of=null,balance_source=null where user_id=c.user_id and connection_id=c.id;
    update public.connections set status='disconnected',revoked_at=now(),provider_item_id=null,cursor=null,
      phase='idle',issue=null,revision=revision+1 where user_id=c.user_id and id=c.id;
    if not c.retain_history then perform private.erase_history(c.user_id,c.id); end if;
  else raise check_violation;
  end if;
  return null;
end $$;

create function public.bank_apply(q jsonb,batch jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  c public.connections:=private.lock_claim(q);
  changes jsonb:=batch->'changes';
  r jsonb;
  ext text;
  pending text;
  acct uuid;
  tx uuid;
  prior uuid;
  alias_row private.provider_aliases;
  added integer:=0;
  modified integer:=0;
  removed integer:=0;
  stamp timestamptz:=clock_timestamp();
  result jsonb;
  again boolean;
begin
  if c.status not in ('active','attention') or changes->>'nextCursor' is null
    or exists(select from jsonb_array_elements(changes->'upserts') u group by u->>'externalId' having count(*)>1)
    then raise check_violation; end if;
  if c.environment='production' and not exists(select from private.bank_approvals where user_id=c.user_id)
    then raise insufficient_privilege; end if;
  perform private.snap(c.user_id,c.id,batch->'snapshot',batch->'newAccounts');
  -- Retire pending aliases before removals. Never infer identity from an amount or label.
  for r in select * from jsonb_array_elements(changes->'upserts') loop
    ext:=r->>'externalId';
    pending:=r->>'pendingExternalId';
    select id into strict acct from public.accounts where user_id=c.user_id and connection_id=c.id
      and external_id=r->>'externalAccountId';
    select * into alias_row from private.provider_aliases where user_id=c.user_id and connection_id=c.id and external_id=ext;
    if alias_row.retired then continue; end if;
    if alias_row.account_id<>acct then raise check_violation; end if;
    tx:=alias_row.transaction_id;
    if pending is not null then
      if pending=ext or r->>'status'<>'posted' then raise check_violation; end if;
      select transaction_id into prior from private.provider_aliases where user_id=c.user_id
        and connection_id=c.id and external_id=pending;
      if prior is not null and prior is distinct from tx then
        if tx is not null or not exists(select from public.transactions where user_id=c.user_id
          and id=prior and account_id=acct and external_id=pending and status='pending')
          or not exists(select from jsonb_array_elements(changes->'replacements') v
            where v->>'pendingId'=pending and v->>'postedId'=ext) then raise check_violation; end if;
        tx:=prior;
        update private.provider_aliases set retired=true where user_id=c.user_id and connection_id=c.id and external_id=pending;
      end if;
    end if;
    if tx is null then
      insert into public.transactions(user_id,account_id,source,external_id,pending_external_id,date,
        merchant,merchant_key,amount_cents,currency,status,kind,category_id,category_source)
      values(c.user_id,acct,'plaid',ext,pending,(r->>'date')::date,r->>'merchant',r->>'merchantKey',
        (r->>'amountCents')::bigint,r->>'currency',r->>'status',r->>'kind',(r->>'categoryId')::uuid,r->>'categorySource')
      returning id into tx;
      added:=added+1;
    else
      update public.transactions set external_id=ext,pending_external_id=pending,date=(r->>'date')::date,
        merchant=r->>'merchant',merchant_key=r->>'merchantKey',amount_cents=(r->>'amountCents')::bigint,
        status=r->>'status',kind=r->>'kind',category_id=(r->>'categoryId')::uuid,
        category_source=r->>'categorySource',removed_at=null
        where user_id=c.user_id and id=tx and account_id=acct and source='plaid'
        and (external_id,pending_external_id,date,merchant,merchant_key,amount_cents,status,kind,category_id,category_source,removed_at)
        is distinct from (ext,pending,(r->>'date')::date,r->>'merchant',r->>'merchantKey',(r->>'amountCents')::bigint,
          r->>'status',r->>'kind',(r->>'categoryId')::uuid,r->>'categorySource',null::timestamptz);
      if found then modified:=modified+1; end if;
    end if;
    if alias_row.transaction_id is null then
      insert into private.provider_aliases values(c.user_id,c.id,c.environment,ext,acct,tx,false);
    end if;
    if pending is not null then
      insert into private.provider_aliases values(c.user_id,c.id,c.environment,pending,acct,tx,true) on conflict do nothing;
    end if;
  end loop;
  update public.transactions t set duplicate_of_id=(s->>'duplicateOfId')::uuid
    from jsonb_array_elements(changes->'suggestions') s join private.provider_aliases a on a.external_id=s->>'externalId'
    where a.user_id=c.user_id and a.connection_id=c.id and not a.retired and t.user_id=c.user_id
      and t.id=a.transaction_id and t.duplicate_decision is null and t.duplicate_of_id is null;
  if exists(select from jsonb_array_elements_text(changes->'removed') d
    join jsonb_array_elements(changes->'upserts') u on u->>'externalId'=d.value)
    then raise check_violation; end if;
  update public.transactions t set removed_at=stamp from private.provider_aliases a
    where a.user_id=c.user_id and a.connection_id=c.id and not a.retired
      and a.external_id in (select jsonb_array_elements_text(changes->'removed'))
      and t.user_id=c.user_id and t.id=a.transaction_id and t.removed_at is null;
  get diagnostics removed=row_count;
  if exists(select from public.effective_transactions e where e.user_id=c.user_id and
    ((e.kind='expense' and e.amount_cents>0) or (e.kind in ('income','refund') and e.amount_cents<0)
      or (e.refund_of_id is not null and e.kind<>'refund')
      or (e.kind<>'expense' and exists(select from public.effective_transactions f
        where f.user_id=c.user_id and f.refund_of_id=e.id)))) then raise check_violation; end if;

  result:=jsonb_build_object('added',added,'modified',modified,'removed',removed,'syncedAt',private.instant(stamp));
  update private.bank_jobs set due_at=case when generation>claimed then now()
    when changes->>'history'='complete' then now()+interval '6 hours'
    when c.revision<5 then now()+interval '2 minutes' else now()+interval '1 hour' end,
    attempts=0,lease_id=null,claimed=null,lease_until=null
    where user_id=c.user_id and connection_id=c.id and lease_until>clock_timestamp()
    returning due_at<=now() into again;
  if not found then raise serialization_failure; end if;
  update public.connections set cursor=changes->>'nextCursor',revision=revision+1,
    last_synced_at=stamp,last_result=result,status='active',issue=null,
    history=case when history='complete' or (history='initial' and changes->>'history' in ('unknown','waiting'))
      then history else changes->>'history' end,
    phase=case when again then 'queued' else 'idle' end,
    earliest_posted=least(earliest_posted,(select min((u->>'date')::date)
      from jsonb_array_elements(changes->'upserts') u where u->>'status'='posted'))
    where user_id=c.user_id and id=c.id;
  return result;
end $$;

revoke all on function public.bank_link,public.bank_action,public.bank_webhook,public.bank_claim,
  public.bank_job,public.bank_apply from public,anon,authenticated;
grant execute on function public.bank_link,public.bank_action,public.bank_webhook,public.bank_claim,
  public.bank_job,public.bank_apply to service_role;
