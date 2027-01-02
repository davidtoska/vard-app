# Changelog

What a new version of vard-app brings, and what it changes for an app that is there. How to move an app is in [docs/upgrading.md](docs/upgrading.md).

## 0.2.0 (2027-01-02)

An app can now be run for real: people sign in with a password, a service that is in use can be changed without losing a row, and the server, the backups and the check before others use it are generated. It builds on new versions of the four libraries, which have changelogs of their own.

### What means something else for an app from before

- **Rows sorted by an enum come in the order its values are declared,** and no longer in alphabetical order. `gen` names the views it holds for.
- **A handler that goes on after its command has ended gets an error.** An `await` is missing in it.
- A command is on the disk before it is answered.
- A caller whose `id` is no stored `User` gets `401 Unauthorized` everywhere.
- The screens leave out what the service would refuse the one who is signed in.
- Some specs that were mistakes no longer build. See the changelogs of vard-spec and vard-ui-format.
- `npm run db:reset` refuses a database that has been used in production, and `createApp` refuses the sign-in for development there.
- `gen` and `check` stop when the libraries of the app are not those of this version, and print what to install.

### New

- **Signing in:** accounts with a password, sessions, invitations, limits on attempts, a screen for managers, and `npm run user`. [Signing in](docs/signing-in.md).
- **Changing a service that is in use:** the server makes what cannot lose anything, after a backup, and a migration that a person approves decides the rest. `release`, `migration`, `db:migrate`, `db:try`. [Changing a service](docs/changing-a-service.md).
- **Running an app:** one server with a log without what people wrote, limits, safe headers, health and a graceful stop, backups that are put back, a `Dockerfile`, a CI, and `npm run production`, which says what is not ready. [Running an app for real](docs/production.md).
- **Approval:** `vard-review.json` keeps what no person has approved yet, over several changes, and `vard-app approve` shows it.
- **Components:** a library for screens and for pages written by hand: the frame of an application, tables with totals, filters, choices with search, dates, files, steps, dialogs, work on many rows, and a question before what is typed is lost. [The components](docs/components.md). The values at the top of `ui.css` are the fixed interface for the look.
- **What the formats can say now:** errors with a condition, totals, the day of the request, stored lists, options that a choice set starts with, and a screen to manage them.
- **For the one who writes an app:** `vard-app init` makes an app that runs in one command, drafts of handlers and tests follow the rules of their command, decimals and dates have functions of their own, jobs run at their times, and the guide in `AGENTS.md` says what many guess wrong.

## 0.1.2 and older

The first versions: a server and screens from a service and an interface, without signing in, migrations or a server for production. What was learned from them is in [docs/lessons.md](docs/lessons.md).
