-- Only the parent records needed for ledger provenance. No provider secrets.
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  institution text not null,
  provider_item_id text not null,
  status text not null check (status in ('active','attention','disconnected')),
  last_synced_at timestamptz,
  cursor text,
  unique(user_id, provider_item_id)
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) > 0),
  type text not null check (type in ('chequing','savings','credit')),
  currency text not null default 'CAD' check (currency='CAD'),
  archived boolean not null default false,
  mask text check (mask ~ '^[0-9]{4}$'),
  connection_id uuid,
  external_id text,
  check ((connection_id is null) = (external_id is null)),
  unique(user_id,connection_id,external_id)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  key text not null,
  name text not null,
  color_key text generated always as (key) stored,
  unique(user_id,key)
);

create table public.imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  account_id uuid not null,
  file_hash text not null,
  mapping_hash text not null,
  row_count integer not null check (row_count >= 0),
  skipped_count integer not null check (skipped_count between 0 and row_count),
  unique(user_id,account_id,file_hash),
  unique(user_id,account_id,id)
);

create domain public.ledger_kind as text
  check (value in ('expense','income','refund','transfer','cardPayment'));

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  account_id uuid not null,
  source text not null check (source in ('manual','csv','plaid')),
  external_id text,
  import_id uuid,
  line integer check (line > 0),
  date date not null check (date between date '0001-01-01' and date '9999-12-31'),
  merchant text not null check (length(trim(merchant)) between 1 and 160),
  merchant_key text not null,
  amount_cents bigint not null check (amount_cents between -9007199254740991 and 9007199254740991 and amount_cents <> 0),
  currency text not null default 'CAD' check (currency='CAD'),
  status text not null default 'posted' check (status in ('pending','posted')),
  kind public.ledger_kind not null,
  category_id uuid not null,
  category_source text not null check (category_source in ('override','rule','provider','default')),
  note text check (length(note)<=500),
  refund_of_id uuid,
  duplicate_of_id uuid,
  duplicate_decision text check (duplicate_decision in ('keep','exclude')),
  removed_at timestamptz,
  deleted_at timestamptz,
  check ((source='plaid') = (external_id is not null)),
  check ((source='csv') = (import_id is not null) and (source='csv') = (line is not null)),
  check (source <> 'manual' or status='posted'),
  check (kind <> 'expense' or amount_cents < 0),
  check (kind not in ('income','refund') or amount_cents > 0),
  check (refund_of_id is null or (kind='refund' and id<>refund_of_id)),
  check (duplicate_of_id<>id),
  unique(user_id,account_id,external_id),
  unique(user_id,import_id,line)
);
create index ledger_date on public.transactions(user_id,date,id);
create index ledger_account on public.transactions(user_id,account_id,date);
create index ledger_category on public.transactions(user_id,category_id,date);

create table public.transaction_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  transaction_id uuid not null,
  merchant text check (length(trim(merchant)) between 1 and 160),
  merchant_key text,
  kind public.ledger_kind,
  category_id uuid,
  refund_of_id uuid check (refund_of_id<>transaction_id),
  clear_refund boolean not null default false,
  check (not clear_refund or refund_of_id is null),
  unique(user_id,transaction_id)
);

create function public.touch_ledger_row() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
revoke all on function public.touch_ledger_row() from public, anon, authenticated;

do $$
declare relation text;
begin
  foreach relation in array array['connections','accounts','categories','imports','transactions','transaction_overrides'] loop
    execute format('alter table public.%I add unique(user_id,id),
      add created_at timestamptz not null default now(),
      add updated_at timestamptz not null default now()',relation);
    execute format('create trigger touch before update on public.%I
      for each row execute function public.touch_ledger_row()',relation);
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public, anon, authenticated',relation);
    execute format('create policy own on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',relation);
  end loop;
end $$;

alter table public.accounts add foreign key(user_id,connection_id) references public.connections(user_id,id);
alter table public.imports add foreign key(user_id,account_id) references public.accounts(user_id,id);
alter table public.transactions
  add foreign key(user_id,account_id) references public.accounts(user_id,id),
  add foreign key(user_id,account_id,import_id) references public.imports(user_id,account_id,id),
  add foreign key(user_id,category_id) references public.categories(user_id,id),
  add foreign key(user_id,refund_of_id) references public.transactions(user_id,id) on delete set null (refund_of_id),
  add foreign key(user_id,duplicate_of_id) references public.transactions(user_id,id) on delete set null (duplicate_of_id);
alter table public.transaction_overrides
  add foreign key(user_id,transaction_id) references public.transactions(user_id,id) on delete cascade,
  add foreign key(user_id,category_id) references public.categories(user_id,id),
  add foreign key(user_id,refund_of_id) references public.transactions(user_id,id) on delete set null (refund_of_id);

grant select(id,user_id,name,type,currency,archived,mask,connection_id),
  insert(name,type), update(name,archived) on public.accounts to authenticated;
grant select on public.categories to authenticated;
-- Invoker views require access to the referenced columns only.
grant select(user_id,id,account_id,date,merchant,amount_cents,currency,category_id,
  kind,status,source,category_source,duplicate_of_id,duplicate_decision,refund_of_id,
  note,updated_at,removed_at,deleted_at) on public.transactions to authenticated;
grant select(user_id,transaction_id,merchant,category_id,kind,clear_refund,refund_of_id,
  updated_at) on public.transaction_overrides to authenticated;

create function public.seed_categories(owner_id uuid) returns void
language sql set search_path='' as $$
  insert into public.categories(user_id,key,name)
  select owner_id,k,initcap(k) from unnest(array[
    'housing','groceries','dining','transport','utilities','shopping','health',
    'entertainment','subscriptions','income','transfers','uncategorized']) k
  on conflict (user_id,key) do nothing;
$$;
revoke all on function public.seed_categories(uuid) from public, anon, authenticated;
create function public.seed_new_owner() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.seed_categories(new.id);
  return new;
end $$;
revoke all on function public.seed_new_owner() from public, anon, authenticated;
create trigger saldo_categories after insert on auth.users
  for each row execute function public.seed_new_owner();
select public.seed_categories(id) from auth.users;
