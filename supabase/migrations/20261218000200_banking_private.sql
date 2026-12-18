-- AES-GCM envelopes contain only standard padded base64 and a version label.
create domain private.bank_envelope as jsonb check (
  value is null or (jsonb_typeof(value)='object'
    and value ?& array['version','nonce','tag','ciphertext']
    and value - array['version','nonce','tag','ciphertext']='{}'
    and jsonb_strip_nulls(value)=value
    and value->>'version' ~ '^[A-Za-z0-9_-]{1,32}$'
    and length(decode(value->>'nonce','base64'))=12
    and length(decode(value->>'tag','base64'))=16
    and length(decode(value->>'ciphertext','base64'))>0)
);
create table private.connection_secrets (
  user_id uuid not null, connection_id uuid not null, environment text not null,
  envelope private.bank_envelope not null,
  primary key(user_id,connection_id),
  foreign key(user_id,connection_id,environment) references public.connections(user_id,id,environment) on delete restrict
);
create table private.link_attempts (
  id uuid primary key, user_id uuid not null references auth.users on delete cascade,
  environment text not null check (environment in ('sandbox','production')),
  mode text not null check (mode in ('create','update')),
  connection_id uuid, expires_at timestamptz not null, envelope private.bank_envelope,
  state text not null default 'open' check (state in ('open','exchanging','staged','complete','failed')),
  exchange_key uuid, digest text, created_at timestamptz not null default now(),
  unique(user_id,environment,exchange_key),
  foreign key(user_id,connection_id,environment) references public.connections(user_id,id,environment) on delete cascade,
  check ((state='open')=(envelope is not null))
);
create index link_expiry on private.link_attempts(expires_at);
create table private.bank_jobs (
  user_id uuid not null, connection_id uuid not null, environment text not null,
  generation bigint not null default 1 check (generation>0),
  claimed bigint, lease_id uuid, lease_until timestamptz,
  attempts integer not null default 0 check (attempts>=0),
  due_at timestamptz default now(),
  primary key(user_id,connection_id),
  foreign key(user_id,connection_id,environment) references public.connections(user_id,id,environment) on delete cascade,
  check ((lease_id is null)=(lease_until is null) and (lease_id is null)=(claimed is null)),
  check (claimed<=generation)
);
create index due_jobs on private.bank_jobs(environment,due_at);
create table private.webhook_receipts (
  environment text not null check (environment in ('sandbox','production')),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null default now()+interval '48 hours',
  primary key(environment,digest)
);
create index receipt_expiry on private.webhook_receipts(expires_at);
create table private.bank_limits (
  user_id uuid not null references auth.users on delete cascade,
  action text not null, bucket timestamptz not null, hits integer not null,
  primary key(user_id,action)
);
-- Explicit production owner enrollment, provisioned only after release authorization.
create table private.bank_approvals (
  user_id uuid primary key references auth.users on delete cascade
);
do $$
declare rel text;
begin
  foreach rel in array array['connection_secrets','link_attempts','bank_jobs','webhook_receipts','bank_limits','bank_approvals'] loop
    execute format('alter table private.%I enable row level security',rel);
    execute format('revoke all on private.%I from public,anon,authenticated,service_role',rel);
  end loop;
end $$;
