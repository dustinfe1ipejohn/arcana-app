# arcana-app

The ARCANA project app at **app.arcana.work**: inquiry board first, then clients, projects and the client portal.
Design reference: the "ARCANA Project Inquiry App" design canvas (Board, AppNav, Scoping, Clients, ...).

## Built so far
- **Sign-in:** one password per person (`PASSWORD_DUSTIN`, `PASSWORD_JACK`), remembered for 30 days. Every change is logged with the person's name.
- **Leads board** (`/leads`): New → In discussion → Ready to quote → Proposal sent, each with its clock
  (24-hour callback, nudge after 3 days, proposal out within 3 days, follow up after a week). Click a card for the next step.
- **Ticket** (`/leads/INQ-…`): client, their words, files, next step, callback owner, notes and history.
- **+ New inquiry** for calls, emails, referrals and walk-ins.

## Run locally
`npm install && npm run dev` → http://localhost:3000. Without `DATABASE_URL` it uses a built-in database in `./.data`;
sign in with password `changeme`.

## Coming next
1. Move the public inquiry form (inquire.arcana.work), Dropbox uploads and intake email here from arcana-clock.
2. Bring over the inquiries already received, then point inquire.arcana.work at this project.
