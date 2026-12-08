# Ajaia Docs – lightweight collaborative document editor

Node 18+ · Express · SQLite (better-sqlite3) · vanilla JS frontend (no build step).

## Run locally
```bash
npm install
npm start            # http://localhost:3000
npm test             # automated tests (node:test)
```
Env vars (optional): `PORT`, `DB_FILE` (default `data.db`), `SESSION_SECRET`.

## Demo accounts (mocked login, no passwords)
`alice@example.com`, `bob@example.com`, `carol@example.com`

**Review the sharing flow:** log in as Alice → New document → type/format → Share with `bob@example.com` (edit or view) → Log out → log in as Bob → the doc appears under "Shared with me" with a badge; view-only docs are read-only.

## Features
- Create, rename (title field), edit, autosave (800 ms debounce), reopen, delete (owner only)
- Rich text: bold, italic, underline, Heading 1/2, bulleted and numbered lists
- Upload **.txt, .md, .docx** (max 2 MB) → becomes a new editable document (limits shown in UI)
- Sharing by email with **editor / viewer** roles, owner can change or revoke; "Owned" vs "Shared" badges
- SQLite persistence; HTML content is sanitised server-side on every save/import
- Validation + error messages (title length, file type/size, 401/403/404)

## Deploy (free)
Any Node host works (Render/Railway/Fly): build `npm install`, start `npm start`, set `SESSION_SECRET`. Mount a persistent disk and set `DB_FILE` to it; on free hosts without a disk the SQLite file resets on redeploy (users are re-seeded automatically).

## Known limits
Mocked auth; last-write-wins (no real-time collaboration); `document.execCommand` editor; docx import keeps basic structure only (no images/tables styling). Next 2–4 h: swap to Tiptap, version history, real auth, export to Markdown/PDF.
