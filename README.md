# Trade Journal

A personal trade journal. It is a plain website: open `index.html`, no build step needed.

## What it does
- Log trades: pair, buy/sell, entry and exit time, entry and exit price, lot size, stop loss, take profit, P&L in $.
- Review each trade: setup, session, did I follow my rules, market conditions, mistakes, emotion, rating, notes, chart link.
- Calendar: week view and month view. Each day shows green or red with its P&L. Tap a day to see its trades.
- Dashboard: net P&L, win rate, profit factor, average win and loss, expectancy, drawdown, winning days, rule-following, growth chart, daily P&L.
- Analytics: daily, weekly and monthly P&L; P&L by weekday and entry hour; tables by setup, session, market condition, mistakes, emotion, buy/sell, pair.
- Backup: export or import a `.json` file; export `.csv` for Excel.

## Where the data is kept
- **Sync off** (`config.js` empty, the default): trades stay in the browser (localStorage) on that device only.
- **Sync on**: trades are also kept in your own Supabase database, so phone and laptop show the same trades.
  Each device keeps a copy, so it still opens offline; changes are sent when the connection is back.
  Only the signed-in owner can read their rows (rules in `supabase/setup.sql`).
- No trades are ever in this repo. `imports/` (real trades) is in `.gitignore`. Export a backup now and then anyway.

## Turn on sync (one time)
1. Make a free account at supabase.com with your personal email, then **New project** (pick a region near you, e.g. Mumbai).
2. Project → **SQL Editor** → New query → paste all of `supabase/setup.sql` → **Run**. The last result should list 3 rules.
3. Project → **Project Settings → API**. Copy the **Project URL** and the **anon / publishable** key into `config.js`.
   - The anon key is meant to be public; the database rules protect your trades.
   - **Never** put the `service_role` / secret key in `config.js`, chat or anywhere in this repo. The app refuses to run sync if it sees one.
4. Project → **Authentication → URL Configuration**: Site URL = your GitHub Pages link; add `http://localhost:8765` under Redirect URLs.
5. Open the journal on the laptop where your trades are now (`http://localhost:8765`) → **Create account** → confirm the email → **Sign in**.
   Your trades upload on the first sync (sample trades never sync).
6. Supabase → **Authentication → Sign In / Providers** → turn off **Allow new users to sign up**, so nobody else can make an account in your project.
7. Phone: open the GitHub Pages link → Sign in with the same email → your trades appear.

Menu names are from Supabase's dashboard as described in its docs [not checked against your screen].

## Run locally
Double-click `index.html`, or for offline/app mode:
```
python -m http.server 8765
```
then open http://localhost:8765 (keep this port: the browser keeps trades per address).

## Tests
```
node --test tests/calc.test.js tests/sync.test.js
```

## Host on GitHub Pages
1. Create a new repo on your personal GitHub account and upload these files. `.gitignore` keeps out `imports/` and personal notes.
2. Repo → Settings → Pages → Source: "Deploy from a branch" → branch `main`, folder `/ (root)`.
3. Open the link GitHub shows (https://<user>.github.io/<repo>/) on your phone.
4. Phone: browser menu → "Add to Home screen". It then opens like an app and works offline.
