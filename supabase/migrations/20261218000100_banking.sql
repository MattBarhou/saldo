-- G1 shipped no provider. Legacy Items require an explicit audited migration.
do $$ begin
  if exists (select from public.connections) or exists (select from public.transactions where source='plaid')
    then raise exception 'Audit legacy banking identities and environments before upgrading'; end if;
end $$;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
alter table public.connections
  drop constraint connections_status_check,
  drop constraint connections_user_id_provider_item_id_key,
  alter column provider_item_id drop not null,
  add environment text not null check (environment in ('sandbox','production')),
  add institution_id text,
  add phase text not null default 'queued' check (phase in ('idle','queued','running','failed')),
  add history text not null default 'waiting' check (history in ('unknown','waiting','initial','complete')),
  add revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  add requested_from date,
  add earliest_posted date,
  add last_result jsonb,
  add unsupported_count integer not null default 0 check (unsupported_count>=0),
  add retain_history boolean not null default false,
  add revoked_at timestamptz,
  add issue text check (issue in ('reauth','consent','unsupported','duplicate','unavailable','revocation','review')),
  add check (status in ('active','attention','disconnecting','disconnected')),
  add check ((status='disconnected')=(revoked_at is not null)),
  add check ((status='disconnected')=(provider_item_id is null)),
  add check (status not in ('active','attention') or institution_id is not null),
  add unique(environment,provider_item_id),
  add unique(user_id,id,environment);
create unique index one_bank on public.connections(user_id,environment,institution_id)
  where status<>'disconnected' or retain_history;

alter table public.accounts
  add provider_name text,
  add current_cents bigint check (current_cents between -9007199254740991 and 9007199254740991),
  add available_cents bigint check (available_cents between -9007199254740991 and 9007199254740991),
  add fetched_at timestamptz,
  add as_of timestamptz,
  add balance_source text check (balance_source in ('cached','live')),
  add check ((fetched_at is null and balance_source is null and current_cents is null
    and available_cents is null and as_of is null) or
    (connection_id is not null and fetched_at is not null and balance_source is not null)),
  add unique(user_id,id,connection_id);
alter table public.transactions
  add pending_external_id text,
  add unique(user_id,id,account_id);
create index reconciliation on public.transactions(user_id,account_id,date,amount_cents,merchant_key);
create table private.provider_aliases (
  user_id uuid not null, connection_id uuid not null, environment text not null,
  external_id text not null, account_id uuid not null, transaction_id uuid not null,
  retired boolean not null default false,
  primary key(environment,connection_id,external_id),
  foreign key(user_id,connection_id,environment) references public.connections(user_id,id,environment) on delete cascade,
  foreign key(user_id,account_id,connection_id) references public.accounts(user_id,id,connection_id),
  foreign key(user_id,transaction_id,account_id) references public.transactions(user_id,id,account_id) on delete cascade
);
create unique index current_alias on private.provider_aliases(user_id,transaction_id) where not retired;
alter table private.provider_aliases enable row level security;
revoke all on private.provider_aliases from public,anon,authenticated;
