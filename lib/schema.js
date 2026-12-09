// Runs on every cold start; every statement is safe to repeat.
export const SCHEMA = `
-- Inquiry numbers start at 101 so they never clash with the INQ-26-00xx numbers
-- the old form (in arcana-clock) handed out before the move.
create sequence if not exists inquiry_no start 101;

create table if not exists inquiries (
  id            serial primary key,
  ref           text unique not null,
  stage         text not null default 'new',        -- new | talk | quote | sent | won | lost
  substatus     text,                               -- e.g. "Site visit — pick a date", "Waiting on client"
  due_at        timestamptz,                        -- when the current clock runs out (null = paused)
  stage_at      timestamptz not null default now(),
  owner         text,                               -- callback owner
  source        text not null default 'Web form',   -- Web form | Phone | Email | Referral | Walk-in
  name          text not null,
  company       text,
  phone         text,
  email         text,
  client_type   text,
  tax_exempt    boolean not null default false,
  project_name  text not null,
  needed_by     date,
  address       text,
  scope         text,
  file_names    text[] not null default '{}',
  dropbox_folder text,
  dropbox_url   text,
  created_by    text,
  created_at    timestamptz not null default now()
);
create index if not exists inquiries_stage on inquiries (stage, due_at);

-- Every change and note, with who made it: the inquiry's history.
create table if not exists inquiry_events (
  id          serial primary key,
  inquiry_id  integer not null references inquiries(id) on delete cascade,
  at          timestamptz not null default now(),
  who         text,
  kind        text not null,    -- created | stage | owner | note
  body        text
);
create index if not exists inquiry_events_inq on inquiry_events (inquiry_id, at);

-- App settings, e.g. the Dropbox connection (refresh token, account).
create table if not exists settings (
  key    text primary key,
  value  text
);

-- Failed sign-ins, to slow down password guessing.
create table if not exists login_fails (
  ip_hash  text not null,
  at       timestamptz not null default now()
);
create index if not exists login_fails_recent on login_fails (ip_hash, at);
`;
