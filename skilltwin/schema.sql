create table if not exists sessions (
  id serial primary key,
  user_id text not null,
  name text,
  question text,
  score int,
  verdict text,
  report jsonb,
  created_at timestamptz default now()
);
create index if not exists sessions_user on sessions (user_id);

create table if not exists users (
  id text primary key,
  name text not null,
  email text unique not null,
  password_hash text,
  provider text not null default 'local',
  created_at timestamptz default now()
);
