# Architecture note
**Shape:** one Express process serves a JSON API and static frontend. SQLite with three tables: `users`, `docs`, `shares(doc_id,user_id,role)`. Content is stored as sanitised HTML, which preserves formatting with no conversion layer.

**Access logic** lives in one function (`roleOf`) → `owner | editor | viewer | null`; small middleware (`load`, `canEdit`, `ownerOnly`) enforce it on every route, so the UI hiding buttons is never the only protection.

**What I prioritised:** (1) correct, tested sharing/permissions, (2) a usable editor with reliable autosave, (3) upload that feeds the main workflow (import → editable doc), (4) security basics (sanitize-html against stored XSS since docs are shared, signed session cookie, size limits).

**Deliberate cuts:** real auth (seeded users + signed cookie instead), real-time collaboration/CRDT (last-write-wins), heavy editor framework (contenteditable keeps the build step-free and the code readable; the trade-off is deprecated `execCommand`), file attachments, version history, search.

**Why SQLite:** zero-service setup for reviewers, relational model fits sharing, trivial to swap for Postgres.
