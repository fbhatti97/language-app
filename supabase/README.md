# Supabase setup (optional cloud sync)

Lingo works fully offline with no account. These steps turn on **optional** sign-in so progress
syncs between devices (e.g. Mac + phone). Everything here fits in the Supabase free tier.

## 1. Create a project

1. Sign in at <https://supabase.com/dashboard> → **New project** (any name, e.g. `lingo`; pick a region near you;
   save the database password somewhere, though the app never needs it).
2. Wait until the project is ready.

## 2. Create the table + security policies

**SQL Editor → New query**, paste all of [`schema.sql`](schema.sql), and click **Run**.

It creates `public.user_progress` (one row per user, the whole progress blob as `jsonb`), turns on
Row Level Security, adds select/insert/update policies limited to `auth.uid() = user_id`, and adds a
trigger that keeps `updated_at` current. It's idempotent, so running it again is safe.

## 3. Auth → URL configuration

**Authentication → URL Configuration**:

- **Site URL**: `https://fbhatti97.github.io/language-app/`
- **Redirect URLs** (add each):
  - `https://fbhatti97.github.io/language-app/`
  - `http://localhost:4173/` (`npm run preview`)
  - `http://localhost:5173/` (`npm run dev`)

The app always sends its own root URL (origin + path, no `#/…` route) as the redirect target, and
uses the PKCE flow, so the callback arrives as `?code=…` in the query string and never conflicts with
the hash router.

**Email (magic link)** is enabled by default (**Authentication → Sign In / Providers → Email**). The
built-in email sender is rate-limited (a few emails per hour), which is fine for personal use.

*Recommended for the installed iPhone app:* a magic link opens in Safari, not in the home-screen app
(they have separate storage), and PKCE links only work in the browser that requested them. To sign in
inside the installed app, use the **6-digit code** instead. Under **Authentication → Emails → Magic Link**,
add the code to the template, e.g.:

```html
<h2>Sign in to Lingo</h2>
<p><a href="{{ .ConfirmationURL }}">Sign in</a></p>
<p>Or enter this code in the app: <b>{{ .Token }}</b></p>
```

## 4. Google sign-in (optional)

The "Continue with Google" button only works once Google is enabled. Until then it shows an error and
magic link still works.

1. Google Cloud Console → APIs & Services → **Credentials** → Create **OAuth client ID** (type *Web application*).
   You may need to set up the OAuth consent screen first (External, add yourself as a test user).
2. **Authorized JavaScript origins**: `https://fbhatti97.github.io`
3. **Authorized redirect URIs**: `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (the exact URL is shown in Supabase under **Authentication → Sign In / Providers → Google**).
4. Paste the Google client ID and secret into Supabase (**Authentication → Sign In / Providers → Google**) and enable it.

## 5. Point the app at your project

**Project Settings → API** (or **Connect**): copy the **Project URL** and the **anon / public** key
(a legacy `eyJ…` anon JWT or a new `sb_publishable_…` key both work).

Put them in `public/config.json`:

```json
{ "supabaseUrl": "https://<your-project-ref>.supabase.co", "supabaseAnonKey": "<anon public key>" }
```

Commit and push; the Pages workflow redeploys. The app fetches `config.json` at runtime
(network-first in the service worker), so changing it needs no code changes.

> **Never** put the `service_role` key or an `sb_secret_…` key in `config.json`: it would be public
> and bypasses Row Level Security. `npm run build` (`scripts/verify-dist.mjs`) refuses to build if it finds one.
> The anon key is safe to publish: RLS limits every user to their own row.

To switch sync off again, set both values back to `""`. The app becomes local-only and hides all sign-in UI.
Local progress is never deleted by this.
