# WebVote — MVP

Upvote, downvote, and comment on any URL — or on a specific link, image, or
paragraph inside it. Votes and comments are shared across everyone running
the extension (once you're in Supabase mode — see below).

## Setup — local testing (0 minutes, no backend needed)

The extension defaults to **local mode**: votes and comments are stored in
`chrome.storage.local` on your machine only, using the exact same data shape
as the Supabase tables. No Supabase project required to try it out.

1. Go to `chrome://extensions`, enable **Developer mode** (top right)
2. Click **Load unpacked**, select this `webvote` folder
3. A guide tab opens automatically on first install — reopen it any time from
   the extension popup ("How to use it")
4. Visit any webpage — the floating pill briefly appears bottom-right, then
   fades. Move your cursor into that corner (or scroll to the bottom of the
   page) to bring it back, or turn on **Keep controls visible** in the
   extension popup to stop it auto-hiding.
5. Hover any link/paragraph/image/heading and hold still for ~3s to see the
   vote/comment badge, or press and hold (long-press, ~500ms) anything for
   the full comment panel

Since it's `chrome.storage.local`, data persists across tabs and page reloads
on this browser, but won't sync to any other device or user — which is exactly
what you want for testing the UI/UX loop before wiring up real sharing.

To wipe local test data: click the WebVote icon → **Open Settings** →
**Clear local data**.

## Setup — shared/multi-user mode (Supabase)

Switch to this once you want votes/comments visible across different people.

1. **Create a Supabase project** at supabase.com (free tier is fine).
2. Open **SQL Editor** in your Supabase dashboard, paste the contents of
   `supabase/schema.sql`, and run it. This creates the `votes`, `comments`,
   and `comment_votes` tables (the last one powers per-comment up/downvoting).
3. In Supabase, go to **Settings → API** and copy:
   - Project URL
   - `anon` public key
4. Click the WebVote icon in your toolbar → **Open Settings**
5. Select **Supabase (shared across everyone)**, paste in your Supabase URL
   and anon key, click **Save**.

You can flip back and forth between Local and Supabase mode at any time from
Settings — they're independent data stores, so switching doesn't lose or
merge either dataset.

## What works right now

- **Page-level voting/comments** via the floating corner pill, which
  auto-hides and reappears when your cursor is near the bottom-right corner
  or you scroll to the bottom of the page. Toggle **Keep controls visible**
  in the popup to pin it permanently.
- **Hover-to-vote/comment** on links, images, paragraphs, list items, and
  headings — hold still on one for ~3s and a small badge appears with
  upvote/downvote and comment controls, no clicking needed to reveal it
- **Long-press (~500ms) anything** to jump straight into a full comment
  panel for that element — works even on things the hover badge doesn't cover
- **Reddit-style comment voting** — every comment and reply has its own
  upvote/downvote arrows and score, independent of the page/element vote
- **Threaded replies** — click Reply under any comment, it nests visually
- **Minimal activity panel** (the list icon in the pill) — a simple feed of
  everything voted or commented on across the current page, sorted by
  recency, click any entry to scroll to it and reopen its thread
- **In-extension guide** — opens automatically on first install; reopen it
  any time from the popup ("How to use it")
- Votes/comments are cached in the background worker for 60s per URL to avoid
  hammering Supabase on repeat page loads

## Known limitations (by design, for MVP speed)

- **Identity is a random per-install UUID, not real auth.** There's no
  Google/OAuth login yet. This means someone could spoof another device's ID
  if they really wanted to. Fine for a prototype among friends; not fine once
  this has real users — swap `getDeviceId()` in `background.js` for Supabase
  Auth (Google OAuth via `chrome.identity`) before you ship this publicly.
- **No un-vote / vote removal UI.** Clicking a vote button again just re-casts
  the same vote (idempotent) rather than clearing it. Easy fast-follow: add a
  `DELETE` call when the user clicks their already-active vote.
- **Element selectors are a simple CSS-path + nth-of-type fallback**, not the
  more robust text-quote-anchoring that tools like Hypothes.is use. On pages
  with heavy dynamic re-rendering (React SPAs that fully remount), a selector
  can go stale. Good enough for most static/blog/article content; worth
  revisiting if you see selection votes not "finding" their spot on reload.
- **No moderation or rate limiting yet.** RLS policies allow anyone with the
  anon key (which ships inside your extension, so it's effectively public) to
  read/write anything. Before any real launch: add a Postgres function or
  Supabase Edge Function that rate-limits writes per `user_id`, and a
  report/hide mechanism for comments.
- **No un-authenticated protection against your own anon key being scraped.**
  Since the anon key lives in the extension bundle, treat your Supabase
  tables as effectively public-write. Don't put anything in this schema you
  wouldn't want write-spammed.

## Fast-follows, roughly in priority order

1. Real auth (Google OAuth via `chrome.identity`) — fixes identity + lets RLS
   actually restrict writes to `auth.uid()`
2. Un-vote support
3. Threaded replies UI (schema already supports it via `parent_id`)
4. Rate limiting + report/hide for comments
5. Text-quote anchoring for more robust element-level selectors
