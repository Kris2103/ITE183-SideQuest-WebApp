-- Durable server-side sessions for the Flask app.
--
-- The browser cookie holds only a random session id. This table keeps the
-- Supabase access and refresh tokens on the server, keyed by a SHA-256 hash of
-- that id, so a leaked table row cannot be replayed as a cookie.
--
-- The table lives in the private schema, which the Supabase Data API does not
-- expose. Only the Flask server reaches it, through SESSION_DATABASE_URL.

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;

create table private.auth_sessions (
  id_hash text primary key
    constraint auth_sessions_id_hash_format check (id_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint auth_sessions_expiry_after_creation check (expires_at > created_at)
);

comment on table private.auth_sessions is
  'Server-side Flask sessions. Holds Supabase tokens; never expose through the Data API.';

create index auth_sessions_user_idx on private.auth_sessions (user_id);
create index auth_sessions_expires_idx on private.auth_sessions (expires_at);
create index auth_sessions_last_seen_idx on private.auth_sessions (last_seen_at);

-- Defense in depth: even if the schema were exposed, API roles get no rows.
alter table private.auth_sessions enable row level security;
revoke all on table private.auth_sessions from public, anon, authenticated;
