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

-- Clients: one row per person or company we work with. Seeded once from QuickBooks + Monday,
-- then grown by new inquiries. QuickBooks stays the master for billing details.
create table if not exists clients (
  id            serial primary key,
  name          text not null,              -- how we refer to them (QuickBooks display name)
  company       text,
  contact       text,                       -- person's full name, when name is a company
  email         text,
  phone         text,
  address       text,
  client_type   text,
  tax_exempt    boolean not null default false,
  frequent      boolean not null default false,
  qbo_id        text,
  monday_id     text,
  review        text,                       -- why this one needs a look (possible duplicate, no contact info, ...)
  source        text not null default 'app',  -- quickbooks | monday | both | app
  created_by    text,
  created_at    timestamptz not null default now()
);
create index if not exists clients_email on clients (lower(email));
create index if not exists clients_name on clients (lower(name));
alter table inquiries add column if not exists client_id integer references clients(id);
-- The client's NY resale/exemption certificate (ST-120), as Monday had it: a file link or name.
alter table clients add column if not exists st120 text;
-- company | individual; empty = let the app decide (has people, business-sounding name, or a company field).
alter table clients add column if not exists kind text;
alter table clients add column if not exists tags text[] not null default '{}';
alter table clients add column if not exists notes text;

-- More people at the same client (a company with several contacts). The client row's own
-- name/email/phone stays the main contact; these are everyone else.
create table if not exists client_contacts (
  id          serial primary key,
  client_id   integer not null references clients(id) on delete cascade,
  name        text not null,
  role        text,
  email       text,
  phone       text,
  created_by  text,
  created_at  timestamptz not null default now()
);
create index if not exists client_contacts_client on client_contacts (client_id);
create index if not exists client_contacts_email on client_contacts (lower(email));
alter table inquiries add column if not exists contact_id integer references client_contacts(id) on delete set null;

-- A client import waiting for review: the parsed, merged list as JSON.
create table if not exists client_imports (
  id          serial primary key,
  created_by  text,
  created_at  timestamptz not null default now(),
  data        text not null,
  done_at     timestamptz
);

-- Web form: extra fields, and the spam limiter's hit log.
alter table inquiries add column if not exists cert_name text;
alter table inquiries add column if not exists ip_hash text;
alter table inquiries add column if not exists emailed boolean not null default false;
create table if not exists form_hits (ip_hash text not null, kind text not null, at timestamptz not null default now());
create index if not exists form_hits_recent on form_hits (ip_hash, kind, at);

-- Emails forwarded to inquire@ that have been read, so each one is added once.
create table if not exists mail_in (
  msg_id     text primary key,
  ref        text,
  status     text not null,          -- added | failed | skipped
  attempts   integer not null default 1,
  error      text,
  at         timestamptz not null default now()
);

-- App settings, e.g. the Dropbox connection (refresh token, account).
create table if not exists settings (
  key    text primary key,
  value  text
);

-- Proposals: one per inquiry, built on the Proposal Generator page. data is the working draft (JSON);
-- sent_data is the copy the client sees, frozen each time it is sent. token is the client's private link.
create table if not exists proposals (
  id           serial primary key,
  inquiry_id   integer not null unique references inquiries(id) on delete cascade,
  token        text unique not null,
  version      integer not null default 0,   -- 0 = never sent; goes up each time it is sent
  status       text not null default 'draft', -- draft | sent | signed
  data         text not null,
  sent_data    text,
  sent_at      timestamptz,
  sent_to      text,
  viewed_at    timestamptz,
  signed_at    timestamptz,
  signed_name  text,
  signed_ip    text,
  updated_by   text,
  updated_at   timestamptz not null default now()
);
-- Second sign-off: whoever didn't prepare it approves this exact content before it can be sent.
alter table proposals add column if not exists approved_by text;
alter table proposals add column if not exists approved_at timestamptz;
alter table proposals add column if not exists approved_key text;
-- The QuickBooks deposit invoice made at signing, and when its payment was seen. check_until keeps an eye on it
-- for a week after it's paid, because a bank transfer can bounce and reopen the invoice.
alter table proposals add column if not exists qbo_invoice_id text;
alter table proposals add column if not exists qbo_invoice_no text;
alter table proposals add column if not exists qbo_balance numeric;
alter table proposals add column if not exists deposit_check_until timestamptz;
alter table proposals add column if not exists sent_cc text;
alter table proposals add column if not exists pay_method text;
alter table proposals add column if not exists pay_method_at timestamptz;
alter table proposals add column if not exists payinfo_sent_at timestamptz;
alter table proposals add column if not exists paid_claim_at timestamptz;
alter table proposals add column if not exists paid_claim_amount numeric;
alter table proposals add column if not exists paid_claim_on date;
alter table proposals add column if not exists paid_claim_method text;
-- Deposit paid = the job is an active project.
alter table inquiries add column if not exists deposit_paid_at timestamptz;
-- What Claude read off the tax certificate attached to the inquiry form (JSON), carried into the proposal.
alter table inquiries add column if not exists cert_read text;
-- Certificate reads from the public inquiry form, to cap them per visitor.
create table if not exists cert_reads (ip text not null, at timestamptz not null default now());

-- Active projects: a job becomes one when its deposit is paid (or it was imported from Monday's Open Project Tracker).
-- code is the 26xxx project number. stage walks kickoff → drawings → fab → finish → ready → done → paid.
create table if not exists projects (
  id            serial primary key,
  code          text unique,
  inquiry_id    integer unique references inquiries(id) on delete set null,
  client_id     integer,
  name          text not null,
  client_name   text,
  company       text,
  email         text,
  phone         text,
  address       text,
  stage         text not null default 'kickoff',
  hold          boolean not null default false,
  hold_note     text,
  priority      text,
  kickoff       date,
  deadline      date,
  total         numeric,
  exit          text,
  deposit_at    timestamptz,
  final_paid_at timestamptz,
  dropbox_folder text,
  monday_id     text unique,
  stage_at      timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
-- Status = the next step: what it is, who it's waiting on, and by when.
alter table projects add column if not exists next_step text;
alter table projects add column if not exists waiting_on text;
alter table projects add column if not exists next_due date;
alter table projects add column if not exists next_at timestamptz;
-- Fabrication and Finishing were one column from Dec 13, 2026.
update projects set stage = 'fab' where stage = 'finish';
create table if not exists project_events (
  id          serial primary key,
  project_id  integer not null references projects(id) on delete cascade,
  at          timestamptz not null default now(),
  who         text,
  body        text not null
);

-- Quick log (log.arcana.work): voice and typed notes from the phone, one per thread. A thread is a project,
-- an open inquiry (Proposals tab) or a shop & admin item. Each note also goes into that project's or inquiry's
-- history (event_id), so the desktop pages show it. Audio waits in log_audio until it is in Dropbox and transcribed.
create table if not exists shop_threads (
  id          serial primary key,
  code        text unique not null,           -- SHOP-01, SHOP-02, ...
  title       text not null,
  created_by  text,
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
create table if not exists log_notes (
  id           serial primary key,
  cid          text unique,                    -- the phone's own id for the note, so a retried upload is saved once
  at           timestamptz not null default now(),  -- when it was recorded
  who          text,
  thread_kind  text not null,                  -- project | inquiry | shop
  thread_id    integer not null,
  source       text not null default 'text',   -- voice | text
  status       text not null default 'ready',  -- ready | pending (waiting for its transcript) | failed
  body         text,
  duration_ms  integer,
  audio_path   text,                           -- where the recording is in Dropbox
  tags         text[] not null default '{}',
  tags_user    boolean not null default false, -- true once someone picked the tags by hand (auto-tags then leave them alone)
  due_date     date,                           -- a date heard in the note ("install moved to Monday")
  date_heard   text,
  date_options text,                           -- JSON list of candidate dates when it could mean more than one
  date_state   text not null default 'none',   -- none | set | ask | cleared
  event_id     integer,
  attempts     integer not null default 0,
  error        text
);
create index if not exists log_notes_thread on log_notes (thread_kind, thread_id, at);
create index if not exists log_notes_at on log_notes (at);
-- Photos from the log's Photos tab (site, sample, progress), each tied to a note by the phone's note id (note_cid).
-- The full picture waits in data until it is in the job's Dropbox folder; the small thumb stays for the log screens.
create table if not exists log_photos (
  id          serial primary key,
  cid         text unique,
  note_cid    text,
  at          timestamptz not null default now(),
  who         text,
  thread_kind text not null,
  thread_id   integer not null,
  photo_kind  text not null,                 -- site | sample | progress
  path        text,
  w           integer,
  h           integer,
  thumb       bytea,
  data        bytea,
  attempts    integer not null default 0,
  error       text
);
create index if not exists log_photos_note on log_photos (note_cid);
create index if not exists log_photos_waiting on log_photos (id) where path is null;
alter table log_notes add column if not exists photo_kind text;
-- Shown on the client's portal page (its Progress section). On by default for progress photos only.
alter table log_photos add column if not exists shared boolean not null default false;
create table if not exists log_audio (
  note_id  integer primary key references log_notes(id) on delete cascade,
  mime     text,
  data     bytea not null
);

-- Calendar (dashboard). Most dates live on their own records (project deadline and next step, a lead's needed-by,
-- a log note's date); the calendar only shows them. These two tables hold the dates that belong to nothing else.
-- Shop-wide events: holiday closures, the Monday meeting (weekly = repeats on that weekday).
create table if not exists shop_events (
  id          serial primary key,
  title       text not null,
  day         date not null,
  end_day     date,
  weekly      boolean not null default false,
  created_by  text,
  created_at  timestamptz not null default now()
);
-- Crew time off, requested in the time clock (arcana-clock /off) and approved here by either partner.
create table if not exists time_off (
  id          serial primary key,
  person      text not null,
  start_day   date not null,
  end_day     date not null,
  part        text not null default 'full',   -- full | am | pm (am/pm only for a single day)
  reason      text,
  note        text,
  status      text not null default 'pending', -- pending | approved | denied | cancelled
  source      text not null default 'clock',
  source_id   text unique,                     -- the clock's request id, so a retried send is saved once
  requested_at timestamptz not null default now(),
  decided_by  text,
  decided_at  timestamptz,
  decide_note text
);
create index if not exists time_off_days on time_off (start_day, end_day);

-- Project schedule (Gantt). Tasks are built from the job questions by gantt_rules, then edited by hand.
create table if not exists project_tasks (
  id          serial primary key,
  project_id  integer not null references projects(id) on delete cascade,
  title       text not null,
  phase       text not null default 'fab',   -- pm | design | approval | material | fab | finish | exit | admin
  start_day   date not null,
  end_day     date not null,
  sort        integer not null default 0,
  done        boolean not null default false,
  rule_id     integer,                       -- the rule that made it (null = added by hand)
  edited      boolean not null default false,
  updated_by  text,
  updated_at  timestamptz not null default now()
);
create index if not exists project_tasks_project on project_tasks (project_id, sort);
-- Rules: when a job question has this answer (or always), add this task, this long (work days), placed like this.
create table if not exists gantt_rules (
  id        serial primary key,
  sort      integer not null default 0,
  when_key  text not null default '',        -- job question key (drawings, samples, exit, processes…), '' = every job
  when_val  text not null default '',
  title     text not null,
  phase     text not null default 'fab',
  days      integer not null default 1,
  place     text not null default 'start',   -- start | after (a task) | after_phase | before (a task)
  ref       text not null default '',
  fill      boolean not null default false,  -- stretches to fill the fabrication window
  active    boolean not null default true
);
-- The proposal timeline split into a design/PM window and a fabrication window, in weeks.
create table if not exists gantt_windows (
  timeline     text primary key,
  design_weeks integer not null,
  fab_weeks    integer not null
);

-- Failed sign-ins, to slow down password guessing.
create table if not exists login_fails (
  ip_hash  text not null,
  at       timestamptz not null default now()
);
create index if not exists login_fails_recent on login_fails (ip_hash, at);
-- Project card v2: job answers corrected after signing (JSON; overrides the signed proposal's answers).
alter table projects add column if not exists checks text;
-- Change orders: extra services added from the project card, billed on the final (balance) invoice.
-- kind = drawings | samples | storage | misc. Storage counts weeks from start_on until the final invoice is issued.
create table if not exists change_orders (
  id          serial primary key,
  project_id  integer not null references projects(id) on delete cascade,
  kind        text not null,
  description text not null,
  qty         numeric not null default 1,
  rate        numeric not null default 0,
  start_on    date,
  removed     boolean not null default false,
  who         text,
  at          timestamptz not null default now()
);
create index if not exists change_orders_project on change_orders (project_id);
-- The day the final (balance) invoice went out: storage stops counting then.
alter table projects add column if not exists final_invoiced_at timestamptz;
-- Invoice B made by the app in QuickBooks (balance + change orders).
alter table projects add column if not exists final_qbo_id text;
alter table projects add column if not exists final_qbo_no text;
alter table projects add column if not exists final_qbo_total numeric;
alter table projects add column if not exists final_qbo_link text;
-- Next steps: the project's to-do list (from "next steps …" in a note, or typed on the card). Assigned from the desktop.
create table if not exists project_todos (
  id             serial primary key,
  project_id     integer not null references projects(id) on delete cascade,
  body           text not null,
  sort           integer not null default 0,
  assignee       text,
  done           boolean not null default false,
  done_at        timestamptz,
  source_note_id integer,
  who            text,
  at             timestamptz not null default now()
);
create index if not exists project_todos_project on project_todos (project_id, sort);
-- Repair: a paid job reopened (damaged in shipping or after pickup). It comes back to the active list tagged Repair.
alter table projects add column if not exists repair boolean not null default false;
alter table projects add column if not exists repair_at timestamptz;
-- 3D model review: a .glb from the job's 03_Design/3D model folder shared with the client on a private link
-- (/m/<token>). The client orbits it, leaves comments that remember the view, and signs a review action.
create table if not exists model_reviews (
  id            serial primary key,
  project_id    integer not null references projects(id) on delete cascade,
  token         text unique not null,
  version       integer not null default 1,
  file_path     text not null,
  file_name     text not null,
  sent_to       text,
  shared_by     text,
  shared_at     timestamptz not null default now(),
  viewed_at     timestamptz,
  status        text not null default 'open',
  reviewer_name text,
  reviewer_firm text,
  reviewed_at   timestamptz,
  comments      jsonb not null default '[]'::jsonb
);
create index if not exists model_reviews_project on model_reviews (project_id, version);
alter table model_reviews add column if not exists kind text not null default 'model';
alter table model_reviews add column if not exists markups jsonb not null default '[]'::jsonb;
-- Sub-projects: parts of one job tracked on their own (a countertop and a floating shelf under one proposal).
-- One level only; they share the parent's client, folder and deposit date, and show indented under it.
alter table projects add column if not exists parent_id integer references projects(id) on delete cascade;
`;
