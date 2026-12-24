# Steady

**A free, simple seizure log for people living with seizures and the parents, partners, and caregivers who love them.**

Live at **[steady.heldlegacy.com](https://steady.heldlegacy.com)** · Current version: **0.11.1** · [Release notes](https://steady.heldlegacy.com/releases) · [Vision and roadmap](https://steady.heldlegacy.com/roadmap)

When a seizure starts, panic makes it hard to think, and doctors usually see the aftermath, not the seizure. Steady gives families a calm, quick way to time a seizure, record what they saw, and bring better information to appointments.

<img src="docs/steady-home.jpg" alt="Steady's home screen, with the Start timer button" width="320">

## What it does

- **Start timer, no account needed.** One tap times a seizure, lets you tap what you're seeing, and clearly flags when it's been 5 minutes. Timers survive reloads and are stored only on the device until you choose to save them.
- **Quick logging.** Record seizure type, duration, rescue meds, symptoms, triggers, and notes for each person you track.
- **Fill in from notes.** Type or dictate what happened, and Steady parses it into the log, including common speech-to-text mix-ups ("my clonic" → myoclonic).
- **Private sign-in.** Email one-time codes, no passwords. Each family's data is isolated with database row-level security.
- **Export and print.** CSV export, plus free printable Seizure Emergency Cards for teachers, sitters, and EMS.
- **Designed for hard moments.** Dark, calm interface with no flashing, large touch targets, and a sticky Stop/Save bar so the key action is always one tap away.

## How it's built

| Layer | Choice |
| --- | --- |
| Front end | Plain HTML, CSS, and a single ES-module `app.js` (no framework, no build step) |
| Offline | Service worker with network-first caching; installable as a home-screen app |
| Back end | Supabase: Postgres with row-level security, email OTP auth |
| Email | Resend SMTP on a verified sending subdomain |
| Hosting | Cloudflare Pages, with a strict Content Security Policy in `_headers` |
| Analytics | Cloudflare Web Analytics (cookieless) |

```
public/          The website: everything that gets deployed
  app.js         App logic and rendering
  parse.js       Free-text and voice note parser
  sw.js          Service worker
  printables/    Seizure Emergency Card PDFs
supabase/        Database schema and migrations (with RLS policies)
tools/           Release-notes builder (CHANGELOG.md → releases.html)
```

## Privacy

No ads, no selling data, and no third-party trackers. The only key in the front end is Supabase's publishable key, which is designed to be public; row-level security policies in `supabase/schema.sql` ensure each signed-in user can only read and change their own records.

## Where it's headed

Next up: charts and a short visit summary to bring to neurology appointments. Longer term: pattern research that lines up a family's log with free public data, like barometric pressure and moon phase, to see what holds up for them. See the [roadmap](https://steady.heldlegacy.com/roadmap) and the [1-minute vision video](https://steady.heldlegacy.com/media/steady-vision.mp4).

## About

Steady is built by **Amanda McClary** ([LinkedIn](https://www.linkedin.com/in/amanda-mcclary/)), a Vermont parent, under Held Legacy LLC, with AI-assisted development. It's an early prototype shaped by feedback from families.

Questions or ideas: hello@heldlegacy.com

## License

Copyright © 2026 Held Legacy LLC. All rights reserved. The source is shared so people can see how Steady works; please don't copy or redistribute it without permission. See [LICENSE](LICENSE).
