# Twofold

A to-do list for the phone that keeps **Work** and **Personal** apart. Tasks live in a Todoist account, so every place that shows them stays in step:

- **This web app** – add it to the iPhone Home Screen from Safari (Share → Add to Home Screen).
- **A page inside the Claude app** – the same interface, reading Todoist through Claude's Todoist connector.
- **Two Claude Home Screen widgets** – today's Work tasks and today's Personal tasks, with a tick on each.

## How it maps to Todoist

| Here | In Todoist |
| --- | --- |
| Work, Personal | two projects with those names (created on first run if missing) |
| Sub-lists | sections inside each project |
| Priority High / Medium / Low | priority 1 / 2 / 3 |
| Repeat | a recurring due date ("every Monday") |
| Notes | the task’s description |

Reminders come from the Todoist app's own notifications; a web app on iPhone cannot send them.

## Files

- `index.html`, `manifest.webmanifest`, `sw.js`, `icons/` – the installable web app
- `app.js`, `styles.css` – the interface, shared by every version
- `core.js` – date helpers and the mapping to Todoist's task format
- `store-rest.js` – talks to Todoist's web API (the token is typed in on the device and kept only there)
- `store-mock.js`, `dev.html` – sample tasks, for trying the app without an account
- `tests/` – browser checks: `node tests/ui.js` and `node tests/rest.js` (need Playwright)

No build step: these are plain files, served as they are.
