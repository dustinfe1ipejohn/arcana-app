# arcana-app

The ARCANA project app at **app.arcana.work**: inquiry board first, then clients, projects and the client portal.
Design reference: the "ARCANA Project Inquiry App" design canvas (Board, AppNav, Scoping, Clients, ...).

## Built so far
- **Sign-in:** one password per person (`PASSWORD_DUSTIN`, `PASSWORD_JACK`), remembered for 30 days. Every change is logged with the person's name.
- **Leads board** (`/leads`): New → In discussion → Ready to quote → Proposal sent, each with its clock
  (24-hour callback, nudge after 3 days, proposal out within 3 days, follow up after a week). Click a card for the next step.
- **Ticket** (`/leads/INQ-…`): client, their words, files, next step, callback owner, notes and history.
- **+ New inquiry** for calls, emails, referrals and walk-ins.

## Dashboard calendar (/dashboard, the home page)
Two weeks by default (Month one tap away). Rule: every date has one owner record; the calendar only shows it.
- Shown from their own records: project deadline and next-step date (Projects), a lead's needed-by (Leads), a date in a
  log note (quick log / Log page; tagged Delivery = delivery / install). Dragging one to another day changes that record
  and writes the move into its history.
- Stored for the calendar itself: shop-wide events (holiday closures, the weekly Monday meeting) and crew time off.
- Time off: crew ask in the time clock (arcana-clock `/off`, name + PIN), which posts to `/api/timeoff` with
  `PROJECTS_FEED_SECRET`. It shows striped until Dustin or Jack approves or denies it on the dashboard. New requests email
  `INTAKE_EMAILS` (not on preview builds).
- Phone calendar: a read-only .ics address on the dashboard (Phone calendar), keyed off `SESSION_SECRET`.
- Job timelines: each active job runs through the calendar as a line (from its schedule; deposit → deadline, striped,
  until it has one). Toggle all or per job above the grid (remembered per browser).

## Project schedule (Gantt, on the project card)
- Built from the job questions by **Schedule rules** (`/projects/rules`): when an answer is X, add task Y, N work days,
  placed at the start / after a task / after a phase / right before a task. Windows split the proposal timeline
  (4 to 6 weeks = 2 weeks drawings/PM + 4 weeks fabrication); the "fills fabrication" task stretches to fit.
- Until a job has tasks the card shows the suggested plan; **Use this plan** saves it. Drag bars to move, drag edges to
  change dates; later tasks move with it. Every change is written to the shop log. Shop events with "closed" in the
  name are skipped as work days.
- Proposal generator: **Ft-in → in** in the file gallery converts architectural dimensions to whole inches.

## Quick log (log.arcana.work, or app.arcana.work/log)
Phone page for the play-by-play: tabs for Projects, Photos, Proposals (open inquiries) and Shop & admin.
Photos: pick Site, Sample or Progress, then the job, take or pick photos and add a typed or spoken note. They are
shrunk on the phone and saved to the project's `05_Photos/<Site|Samples|Progress>` folder (an inquiry's `01_Intake`;
no folder yet → `Arcana Projects/_Log Photos/<code>`); a small preview stays in the database for the log screens. Tap a thread to type,
hold it to talk (chirp, talk, let go, chirp). A voice note is transcribed by OpenAI and saved to Dropbox at the same time;
a tag screen follows, and a spoken date ("install moved to Monday") becomes a real date, asked about when it could mean two.
Each note also goes into that project's or inquiry's history. Notes wait on the phone without signal; audio waits in the
database until it is transcribed and in Dropbox (the 5-minute cron retries). Log → Week report groups the last 7 days by thread.

Settings (Vercel → Environment Variables):
- `OPENAI_API_KEY` (required for voice notes); `OPENAI_TRANSCRIBE_MODEL` (default `gpt-4o-mini-transcribe`)
- `LOG_VOCAB_CSV_URL`: a Google Sheet published as CSV. Column A = word to spell right (vendors, people, materials),
  column B = what it gets misheard as (several separated by `;`). Read once an hour.
- `LOG_DROPBOX_ROOT` (default `Arcana Projects/_Log Audio`), audio filed by month.
- `LOG_AUDIO_KEEP_DAYS` (default 30): recordings are deleted from Dropbox this long after they were made, once
  transcribed. The transcripts stay. `0` keeps recordings forever.
- `LOG_WRITE_EVENTS`: notes go into job histories everywhere except Vercel preview builds; set `1` to force on, `0` off.
- Domain: add `log.arcana.work` to this Vercel project; the middleware shows only the log (and sign-in) there.

## Run locally
`npm install && npm run dev` → http://localhost:3000. Without `DATABASE_URL` it uses a built-in database in `./.data`;
sign in with password `changeme`.

## Coming next
1. Move the public inquiry form (inquire.arcana.work), Dropbox uploads and intake email here from arcana-clock.
2. Bring over the inquiries already received, then point inquire.arcana.work at this project.
