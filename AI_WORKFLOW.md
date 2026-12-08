# AI workflow note
> **Candidate: edit this to reflect what you actually did before submitting.** Draft below describes how this scaffold was produced.

- **Tools:** Claude (chat) generated the initial full-stack scaffold, tests and docs.
- **Where it sped things up:** boilerplate (routes, schema, upload parsing), the permission test matrix, first-draft docs.
- **What I changed/rejected:** *(fill in – e.g. tightened sanitisation allow-list, changed test-runner glob, decided on contenteditable over a heavy editor, cut real-time collab.)*
- **Verification:** automated tests cover owner/viewer/editor access, 401/403 paths, XSS stripping, markdown import and invalid upload. *(Add your manual checks: two browsers as Alice/Bob, refresh persistence, docx upload, mobile layout.)*
