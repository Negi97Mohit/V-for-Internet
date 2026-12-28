# WebVote

> A lightweight Chrome extension for voting, commenting, and discussing any web page or individual element.

![WebVote placeholder logo](https://placehold.co/120x120/png?text=WV)

WebVote adds a small discussion layer to the web. Users can upvote or downvote a page, comment on a specific piece of content, reply to other comments, and review everything that has been interacted with on the current page.

## Features

- **Page voting** — upvote or downvote the current page from the floating control.
- **Element-level voting** — interact with links, images, paragraphs, headings, list items, and other supported content.
- **Hover interaction** — hold the pointer over supported content for about **2 seconds** to reveal its controls.
- **Long-press comments** — press and hold an element for about **500 ms** to open its discussion panel.
- **Threaded comments** — reply to comments and keep conversations visually nested.
- **Per-comment voting** — every comment and reply can have its own upvote/downvote score.
- **Activity panel** — open a compact right-side activity view to see what has been voted on or commented on across the current page.
- **Local-first testing** — use Chrome storage locally without configuring a backend.
- **Supabase mode** — optionally share votes and comments across users.

## Getting started

### Local mode

WebVote works out of the box in local mode. Votes and comments are stored in `chrome.storage.local` on the current browser profile.

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the repository folder.
6. Open any webpage and use the floating WebVote controls.

The extension does not require Supabase for local UI testing.

### Supabase shared mode

To share votes and comments between users:

1. Create a Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor.
3. Copy your Supabase **Project URL** and **anon public key**.
4. Open the WebVote extension popup.
5. Open **Settings** and select **Supabase (shared across everyone)**.
6. Enter the URL and anon key and save.

Local and Supabase data stores are independent, so switching modes does not merge the two datasets.

## How it works

WebVote is a Manifest V3 Chrome extension built around a content script, a background service worker, and a small settings/popup UI.

```text
Web page
   │
   ▼
Content script
   ├── hover / long-press detection
   ├── floating vote controls
   ├── comment threads
   └── activity panel
   │
   ▼
Background worker
   │
   ├── Local Chrome Storage
   │
   └── Supabase
```

Element interactions are associated with a CSS selector and a short content snippet so the extension can reconnect activity with the relevant part of a page.

## Project structure

```text
.
├── background.js          # Background/service-worker logic and storage access
├── config.js              # Extension configuration
├── content/
│   ├── content.js         # Page interaction and WebVote UI
│   └── content.css        # WebVote styling and animations
├── guide/
│   └── guide.html         # In-extension usage guide
├── lib/
│   └── normalize.js       # Shared normalization helpers
├── options/
│   ├── options.html       # Settings page
│   └── options.js
├── popup/
│   ├── popup.html         # Browser action popup
│   └── popup.js
├── supabase/
│   └── schema.sql         # Shared-mode database schema
└── manifest.json           # Chrome extension manifest
```

## Interaction details

### Floating controls

The corner pill can auto-hide. Move the pointer toward the bottom-right corner or scroll to the bottom of a page to reveal it again. **Keep controls visible** can be enabled from the extension settings.

### Hover controls

Supported page elements reveal a small vote/comment badge after approximately **2 seconds** of continuous hover.

### Comment composer

The comment composer uses a bordered input for clear separation from the surrounding panel. Posting and replying use a compact paper-plane action instead of a text-heavy button.

### Activity panel

The Activity control opens a small right-side panel. It uses a smooth curtain-style reveal from the top down, followed by a subtle loading sweep while page activity is retrieved.

## Current limitations

WebVote is still an MVP. In particular:

- Identity is currently based on a per-install UUID rather than full authentication.
- There is no un-vote/remove-vote UI yet.
- Element selectors are CSS-path based and can become stale on pages that heavily re-render their DOM.
- There is no full moderation or rate-limiting layer yet.
- Before a public launch, Supabase writes should be protected with proper authentication, authorization, and abuse controls.

## Development

This is a plain Chrome extension and does not require a frontend build step.

After changing source files:

1. Go to `chrome://extensions`.
2. Find WebVote.
3. Click **Reload**.
4. Refresh the webpage being tested.

When testing interaction timing, remember that Chrome content scripts are injected into newly loaded pages, so an existing tab may need a refresh after reloading the extension.

## License

No license has been specified yet. Add a license file before distributing the project publicly if you want to define reuse and contribution terms.
