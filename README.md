# Steady — setup guide

Steady is a lightweight seizure log for families, owned by **Held Legacy LLC**.
This folder has everything you need to put it online:

- `public/`: the website itself. This is the folder you upload.
- `supabase/schema.sql`: the database setup. You paste it in once.
- `README.md`: this guide.

Total setup time is about 2–3 hours. Steps 1–3 can be done on a phone; steps 4–6 are easier on a computer.

Use the Held Legacy email (heldlegacy@gmail.com) and the Held Legacy bank card for every account below, so everything belongs to the business.

---

## 1. Buy the domain (about $10–20/year)

1. Create a free Cloudflare account at cloudflare.com with the Held Legacy email.
2. Go to **Domain Registration → Register Domains** and buy your domain, e.g. `steadylog.app` or similar. Cloudflare sells domains at cost.
3. In the domain's contact info, put **Held Legacy LLC** as the organization.

## 2. Set up the database (Supabase, free to start)

1. Sign up at supabase.com with the Held Legacy email. Name the organization **Held Legacy LLC**.
2. **New project**: name it `steady`, pick a US East region, and create a strong database password. Save that password in a password manager.
3. When the project is ready, open **SQL Editor → New query**, paste in all of `supabase/schema.sql`, and click **Run**. You should see "Success."
4. Open **Authentication → Sign In / Providers** and make sure **Email** is on. Turn **Confirm email** on.
5. Open **Authentication → URL Configuration**:
   - **Site URL:** `https://YOUR-DOMAIN`
   - **Redirect URLs:** add `https://YOUR-DOMAIN/**`
6. Open **Project Settings → API** (or the **Connect** button) and copy two things:
   - the **Project URL**
   - the **anon / publishable key**. Never copy the `service_role` or secret key into the website.

## 3. Set up sign-in emails (Resend, free up to 3,000/month)

Supabase's built-in email is only for testing and is heavily rate-limited, so use Resend.

1. Sign up at resend.com with the Held Legacy email.
2. **Domains → Add domain** and enter your domain. Resend shows a few DNS records. If your domain is on Cloudflare, Resend can usually add them for you; otherwise add them in Cloudflare under **DNS**.
3. **API Keys → Create** a key with sending access. Copy it.
4. Back in Supabase, open **Authentication → Emails → SMTP Settings** and turn on custom SMTP:
   - Host `smtp.resend.com`, Port `465`, Username `resend`, Password your Resend API key
   - Sender email `signin@YOUR-DOMAIN`, Sender name `Steady`
5. In **Authentication → Emails → Templates → Magic Link**, you can change the subject to "Your Steady sign-in link".

## 4. Fill in your details

Edit these with any text editor:

- `public/config.js`: paste in your Project URL and anon key, and set `supportEmail`.
- `public/privacy.html` and `public/terms.html`: replace every `[BRACKETED]` item: effective date, support email, mailing address, backup retention, liability amount, dispute terms. **Have a lawyer review both before you invite anyone outside your family.**

## 5. Put it online (Cloudflare Pages, free)

1. In Cloudflare, go to **Workers & Pages → Create → Pages → Upload assets** (direct upload, no GitHub needed).
2. Name the project `steady` and upload the **contents of the `public` folder**.
3. When it's deployed, open the project's **Custom domains** tab and add your domain.
4. To update the site later, upload the `public` folder again as a new deployment.

The `_headers` file in `public/` turns on security protections automatically on Cloudflare.

## 6. Test it yourself before anyone else

Do this on your phone **and** a computer:

- [ ] Open your domain, enter your email, and get the sign-in link (check spam the first time).
- [ ] Tap the link. You land in Steady signed in.
- [ ] Add a person, log an event with the timer, and save.
- [ ] Tap **Speak an update** and say a sentence. It shows up in Notes.
- [ ] Export a CSV and print a report.
- [ ] Sign in from a second email in a private window. You should see an **empty** log, not your data. This is the most important check.
- [ ] Add Steady to your home screen (iPhone: Share → Add to Home Screen; Android: menu → Install app).
- [ ] Make a throwaway account, then use **Account → Delete my account** and confirm it's gone in Supabase under **Authentication → Users**.

## 7. Before families rely on it

- **Upgrade Supabase to Pro ($25/month)** once real families are logging. Free projects pause after a week of no activity, and Pro adds daily backups.
- Get the lawyer's sign-off on the privacy policy and terms, and remove all `[BRACKETED]` placeholders.
- Start with 3–5 families you trust and ask them what's confusing.

---

## How privacy works

- Each family signs in with their own email. The database's row-level security rules (in `schema.sql`) only let an account read or change its own rows, even if someone tampered with the website.
- The website only ever holds the public "anon" key. The secret key stays in Supabase.
- No analytics, ads or trackers are included. Keep it that way, or update the privacy policy first.
- The service worker caches only the app's own files, never anyone's log entries.

## Known limits in this first version

- **Saving needs an internet connection.** Steady shows a message if a save fails, but it doesn't queue entries offline yet.
- **Voice:** speech-to-text comes from the browser or phone. It works in Chrome, Edge and Safari, including on iPhone. It may not work inside the home-screen app on some iPhones; opening Steady in Safari works. On Chrome, speech goes through Google's speech service, which the privacy policy discloses.
- **Voice goes into Notes only.** Automatically filling in the form from speech is planned for a later version, after the privacy policy covers it.
- One email per family account. Shared family access (two parents on one log) is a good next feature.

## Costs

| Item | Cost |
|---|---|
| Domain | about $10–20/year |
| Cloudflare Pages hosting | $0 |
| Resend email | $0 up to 3,000 emails/month |
| Supabase | $0 to start, $25/month once families rely on it |
| Lawyer review | get quotes |

---

## Versions and releases

Steady uses version numbers like **0.5.0**:
- The **middle** number goes up when you add a feature (0.5.0 → 0.6.0).
- The **last** number goes up for a fix (0.6.0 → 0.6.1).
- It starts with **0** while Steady is a prototype. Go to 1.0.0 when you open it to the public for real.

### Each time you release
1. Add a new entry at the top of `CHANGELOG.md` (version, date, what changed in plain words).
2. Update the version in **three** places:
   - `public/app.js` → `const VERSION = "0.6.0";`
   - `public/sw.js` → `const CACHE = "steady-shell-v0.6.0";` (this makes phones pick up the new version)
   - `public/releases.html` → add the new entry at the top (Claude can regenerate it from the changelog)
3. Save it in git: `git add -A && git commit -m "Release 0.6.0" && git tag v0.6.0`
4. Upload `public/` to Cloudflare Pages as a new deployment.
