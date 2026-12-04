# CLAUDE.md

## Purpose

**Loopme** tracks **working hours per weekday**. It has three parts:

1. **Frontend (this Angular app)**: shows the hours worked on each weekday and lets the user edit them.
2. **Firebase backend**: stores all data in Firestore. Development uses the local emulators (fake demo project `demo-billing`); production is the real project **`billing-4e274`** (alias `prod` in `.firebaserc`), served at **https://billing.loopme.dk** (Firebase Hosting custom domain; DNS at one.com). `authDomain` is that domain too, so it must stay in Auth "Authorized domains" and its `/__/auth/handler` in the OAuth client's redirect URIs.
3. **OS hooks**: small scripts/hooks on the user's machine that report when they *think* a workday started and stopped (e.g. login/unlock, logout/lock/suspend). These are best-effort guesses, so the UI is where they get corrected.

## Domain model

- **Project**: something hours can be booked against. Every time entry is booked on at most one project. Projects are listed in **your order** (`order`, rearranged with the arrows on the Projects page; `sortProjects()`), which the Projects page and the pickers follow; projects not placed yet come after, by name. Colors picked by position go by name, so rearranging doesn't change them.
- **Task**: an optional subdivision of a project. A time entry may or may not reference a task.
- **Hourly rate** (DKK, optional) on projects and tasks: a task's own rate wins, otherwise the project's (`model/rates.ts`). Amounts count whole minutes, like the durations shown. Prices show **only in the month view**; time without a rate is reported, not priced.
- **Time entry**: all time on **one day** for one project + task combination. Document id is `{date}_{projectId}_{taskId}` (empty segments for null), see `timeEntryId()`.
  - Holds a list of **periods** (start/end), because the same project/task is often worked on several times a day.
  - Each period has a `type`: `work` or `break`. Breaks are recorded but don't count toward worked hours.
  - Each period has a `source`: `hook` (from the OS hooks) or `manual` (entered in the UI). All periods can be edited or deleted in the UI.
  - A new hook period is its own period (own start/stop), but goes into the entry of the **same project + task as the most recent work period of the same day** (breaks skipped), since you're most likely continuing that work. **A new day starts unassigned**: the day's first period, or one after an unassigned period, lands in the day's **unassigned** entry (`projectId: null`), and the commit matching below assigns it. Reassign in the week view.
  - **Assigning from GitHub commits** (`model/commits.ts`): a commit claims the time since the previous commit (the first one from the start of the day). Time after the day's last commit stays unassigned until the **next commit claims it, even on a later day** (Tuesday's first commit says what Monday afternoon was), looking at most `COMMIT_LOOKAHEAD_DAYS` (3) days ahead; after that it's left to you. Commits less than 15 minutes apart form a group; a group touching several projects, or a repo without a rule, is inconclusive and that time stays unassigned. Unassigned periods are split where the project changes (the first piece keeps the id). Only unassigned, finished work periods are touched. What it assigns is marked `assignedBy: 'commits'` on the period; moving a period yourself drops the mark. **Overwrite** (a toggle next to each day's **Sync** button in the week view; callable only, never nightly) first puts the day's assigned hook periods and commit-assigned periods back to unassigned, joining pieces that touch, and matches the whole day again. That includes hook periods you moved yourself (older days can't tell those from the hook's carry-over guesses); only periods you typed in by hand are kept. After a Sync, a toast says what happened or why nothing did (`syncToast`). What couldn't be decided shows in the overview's **Needs a project** card and on the week view's unassigned rows, with the reason (`whyUnassigned`); the week view's **Commits panel** per day shows every stretch and the commits behind it. The UI side of this is `src/app/data/commit-insight.ts`, from the commits saved in `commitDays`.
  - A running period has `end: null` until a stop is reported.
  - **Day edges are padded by 5 minutes** (`functions/src/day-edges.ts`), since the hook notices the start of a day late and its end early: the day's first hook period starts 5 minutes before its start event, and after midnight the nightly `padDayEnds` function gives the day's last period 5 more minutes. Never across midnight, and only hook periods (a day ending in a break or a manual period is left alone).

The **shared model** lives in `model/` and is imported as `@loopme/model` by both the web app and Cloud Functions (path in `tsconfig.json` and `functions/tsconfig.json`). It holds the types, collection names (`COLLECTIONS`), `timeEntryId()`, durations and time-zone date helpers. Plain TypeScript only, with no Angular or Firebase imports. The Firestore converters stay per side because the web and admin SDKs differ: `src/app/data/converters.ts` and `functions/src/firestore.ts`.

Collections: `projects`, `tasks`, `timeEntries`, `repoRules` (owner read/write), `devices`, `hookEvents`, `commitDays` (owner read-only, written by functions), `deviceTokens` and `dayEnds` (functions only).

## OS hooks and Cloud Functions

- `hooks/loopme-hook` (bash) runs as a systemd user service (`loopme-hook watch`) and reports `start`/`stop` events:
  - login/logout: the service starting/stopping with the desktop session
  - lock/unlock: polls `omarchy-shell lock isLocked` every 10s (Omarchy's lock screen has no hook)
  - sleep/resume: systemd-logind `PrepareForSleep`
- Events are queued in `~/.local/state/loopme/queue.jsonl` and sent when online. Each has an `eventId`, so resends are safe.
- `hooks/install.sh` installs or uninstalls the script, config (`~/.config/loopme/`, token file mode 600) and the service. Get a token in the app under Settings > Devices.
- Functions (`functions/`, region `europe-west1`):
  - `reportEvent`: HTTP, auth via `Authorization: Bearer <device token>`. Only SHA-256 hashes of tokens are stored.
  - `createDevice` / `revokeDevice`: callable, owner only.
  - `padDayEnds`: scheduled daily at 00:05 Europe/Copenhagen. Pads the last period of yesterday (and the day before, if missed) in the time zone of the latest hook event, and records each handled day in `dayEnds/{date}` so it's padded once. The emulator doesn't run scheduled functions (no Pub/Sub emulator); the logic is unit-tested in `day-edges.ts`.
  - `assignFromCommitsNightly`: scheduled daily at 00:30 (after `padDayEnds`), for the last 4 days: each day is retried until it has seen the commits of the 3 days after it (so Friday can wait for Monday). `assignFromCommits`: callable, owner only, for one day (`{ date, tz }`): the week view's and overview's **Sync**. Both fetch your commits (`functions/src/github.ts`: your push events give repo + head, then the commits you authored from each head, timed by author date), save them in `commitDays/{date}` and assign that day's unassigned time.
  - GitHub access: the secret **`GITHUB_TOKEN`**, a classic personal access token with `repo` scope. Set it with `firebase functions:secrets:set GITHUB_TOKEN --project prod`. For the emulator put `GITHUB_TOKEN=…` in `functions/.secret.local` (gitignored).
  - The event logic is pure and unit-tested in `functions/src/events.ts`.
- Functions are bundled with esbuild (so `@loopme/model` is inlined) and type-checked with `tsc`. Pass options like region per function (`functions/src/options.ts`), not via `setGlobalOptions`: with ES modules that runs too late.

## Auth

- Google sign-in only, and only **one allowed account**: `allowedEmail` in `src/app/firebase/firebase.config.ts`, duplicated in `firestore.rules` and `OWNER_EMAIL` in `functions/.env` (keep all three in sync). The email must be verified.
- `AuthService` (`src/app/auth/`) exposes `user` / `allowed` signals. `authGuard` protects everything under the `Shell` layout, and `loginGuard` keeps the allowed user off `/login`.
- In the emulator, "Sign in with Google" opens a fake account picker: add an account with the allowed email there.

## Core UI expectations

- A weekday view (Mon–Fri) showing hours worked per day, broken down by project/task.
- Editing start/stop times and the project/task assignment of an entry.
- A month view: worked hours per project, task and ISO week, with project and month totals, and what they're worth at the hourly rates.
- Managing projects and their (optional) tasks.

## Tech stack

- Angular 22 (standalone components), TypeScript 6
- Tailwind CSS 4 (via PostCSS) + **SCSS** for all styles
  - `src/tailwind.css` is the one plain-CSS file: Tailwind 4 doesn't support Sass, so its `@import`, `@source` and `@theme` tokens (light values) live there.
  - `src/styles.scss` holds everything else: the `dark-tokens` mixin, base styles, icons. Component styles are `.scss` too.
  - Fonts (Roboto, Roboto Mono) and Material Symbols are self-hosted npm packages loaded via `angular.json` `styles`.
- Firebase JS SDK, exposed through injection tokens in `src/app/firebase/`:
  - `firebase.providers.ts` (startup, root): only the app and **Auth** (`FIREBASE_APP`, `FIREBASE_AUTH`), since the guards need Auth right away.
  - `firebase-data.providers.ts` (lazy): **Firestore and Functions** (`FIRESTORE`, `FIREBASE_FUNCTIONS`), provided on the lazy shell route (`shell/shell.routes.ts`) with the services that use them (`ProjectsService`, `TimeEntriesService`, `DevicesService`). That keeps ~580 kB of SDK out of the initial bundle.
  - Firestore uses a **persistent local cache** (IndexedDB, shared by tabs), so reloads and revisits only fetch what changed. Signing out deletes it (`clearLocalData`) and reloads the page.
  - **Projects, tasks and repo rules are read once per session** through `LiveCatalog` (`src/app/data/live-catalog.ts`, provided on the shell route). Pages inject it instead of calling `liveProjects()` etc., so navigating doesn't re-read them. Time entries and commit days stay per page (their date ranges differ).
  - **Never import `firebase/firestore` or `firebase/functions` (or `firebase-data.providers.ts`) from startup code** (app.config, root services, guards, login): it pulls them back into `main`. Services that need Firestore are `@Injectable()` and listed in the shell route's providers, not `providedIn: 'root'`.
- Vitest for unit tests (`npm test`)
- Prettier: see `.prettierrc` (140 char width, single quotes, `arrowParens: avoid`)
- UI look and UX rules: the `ui-design` skill in `.claude/skills/` (Firebase-console style, Loopme teal accent, light + dark)

## Translations (ngx-translate)

- **Every user-facing string goes through ngx-translate**: `{{ 'settings.title' | translate }}` in templates, translation keys (not text) in services and error signals. Includes aria-labels, titles and validation messages.
- Files: `public/i18n/en.json` and `public/i18n/da.json`, nested keys grouped by feature. **Add every key to both files.** `tools/i18n.spec.ts` (run by `npm run functions:test`) fails if the files differ or a key used in `src/app` is missing.
- `LanguageService` (`src/app/i18n/`): `en` or `da`, stored per device in `localStorage` (`loopme.lang`), defaulting to the browser language. It's loaded before the first render. Pick it in Settings > Appearance.
- Dates follow the language: pass `LanguageService.locale()` to the helpers in `src/app/ui/format.ts` (`Thu 5 Nov` / `tors. 5. nov.`). Times (`08:02`) and durations (`7:30`) are the same in both.
- Plurals: separate `_one` / `_other` keys, chosen in the template.
- Component tests: `provideTestTranslations()` + `useEnglish()` from `src/app/testing/translations.ts` load the real English file.

## Code conventions

- **Arrow functions only.** No `function` declarations and no method shorthand in object literals: `const toIsoDate = (d: Date) => …`, `{ fromFirestore: (snap) => … }`. Class methods are arrow-function properties too: `readonly save = () => …`.
  - Exception: Angular **lifecycle hooks** (`ngOnInit`, `ngOnChanges`, `ngOnDestroy`, `ngAfterViewInit`, …) must be real methods. Angular finds them on the prototype, so an arrow property would silently never run.
- **True privates.** Use `#field` / `#method = () => …` for anything private, never the `private` keyword.
  - Exception: members used in a **template** can't be `#private` (templates can't see them). Make those `protected`.
  - Exception: Angular's signal queries and inputs/outputs (`viewChild()`, `contentChild()`, `input()`, `output()`, `model()`) can't be `#private` either (NG1053). Make queries `protected`; inputs/outputs are public.
- **Forms**: always `<form novalidate>`. Signal forms add native `required` attributes, and without `novalidate` the browser blocks submit before Angular sees it, so our own error messages never show. Show "required" errors only after a save attempt; format errors once a field is left.
- Prefer `inject()` over constructor parameters, so services end up as `readonly #db = inject(FIRESTORE)`.
- **Don't repeat code or markup.** When the same template block appears twice in a component (e.g. the nav links in the rail and in the phone drawer), define it once as an `<ng-template>` and render it with `ngTemplateOutlet`, passing the differences as context (`context: { labelled: true }`). When it's needed in several components, make it a component in `src/app/ui/`. The same goes for TypeScript: shared logic goes in a helper (or `@loopme/model` when the functions need it too), not a copy.

## Environments

- `src/environments/environment.ts` = production (`billing-4e274`, no emulators). `environment.development.ts` = emulators, swapped in by `angular.json` `fileReplacements` for the `development` configuration (`ng serve`).
- After changing `angular.json`, restart `ng serve`: a running dev server doesn't pick it up, and would build with the production environment.
- `src/app/firebase/firebase.config.ts` derives everything (emulator connections, the hook's `reportEventUrl`) from the environment.
- **Analytics (GA4 via Firebase) only with consent**: `ConsentService` (`src/app/privacy/`) lazily imports `firebase/analytics` only after "Allow"; before that no Google script or cookie exists. Declining/withdrawing disables collection and deletes `_ga` cookies. The banner (`ConsentBanner`, in the root `App`) shows until a choice is made; Allow and decline have equal weight. Change it in Settings › Privacy. Only production has a `measurementId`, so development never sends anything. Bump `VERSION` in the service when what's collected changes, so everyone is asked again.

## Git, CI and deploy

- GitHub: `git@github.com:bregnvig/billing.git` (public). `main` is protected: changes go through a **branch + pull request**.
- **CI** (`.github/workflows/ci.yml`) runs on every pull request to `main`: production build, web unit tests, functions build and the Node-side tests (functions, model, translations). It must pass before merging.
- **PWA**: the Angular service worker (`@angular/service-worker`, `ngsw-config.json`, `provideServiceWorker` in `app.config.ts`, production builds only) caches the app, including `index.html` and the translations at the same version as the code, so it starts instantly and offline. Firestore, Auth and Analytics are cross-origin and pass straight through; `/__/**` (Firebase Auth's sign-in handler) is excluded from its navigation handling. After a deploy the cached version runs first: `VersionService` (`src/app/version/`) listens to `SwUpdate` (`VERSION_READY`, `unrecoverable`) and also checks when the tab becomes visible, comes back online and every 10 minutes; `ReloadBanner` (root `App`) then offers Reload. `firebase.json` serves `index.html`, `/`, the routes and the `ngsw` files `no-cache`; only hashed files (`main-`, `chunk-`, `polyfills-`, `styles-`, `media/`) are `immutable`. Keep `@angular/service-worker` on the same version as `@angular/core`.
- **Deploy** (`.github/workflows/deploy.yml`) runs on every push to `main` (and manually): CI first, then `firebase deploy --project prod` (Hosting, Firestore rules, Functions).
- The deploy needs the repository secret `FIREBASE_SERVICE_ACCOUNT`: a JSON key for a Google Cloud service account in `billing-4e274` with the roles Firebase Admin, Cloud Functions Admin, Cloud Run Admin, Artifact Registry Administrator, Cloud Scheduler Admin (for the scheduled functions), Secret Manager Admin (for `GITHUB_TOKEN`) and Service Account User. The `GITHUB_TOKEN` secret must exist in `billing-4e274` before a deploy, or it fails. Set it with `gh secret set FIREBASE_SERVICE_ACCOUNT < key.json`, then delete the local key file. Without it, the deploy job is skipped with a warning.

## Commands

- **Tools come from mise** (`mise.toml`): Node 24 (as in CI), npm 11.20.0 (as `packageManager`) and Java 21 (Temurin, for the emulators). First time: `mise trust && mise install`, then `npm ci && npm ci --prefix functions`. `node_modules/.bin` is on the PATH, so `firebase` is the project's own firebase-tools. Keep Node in `mise.toml` and the workflows' `node-version` in sync.
- `npm run emulators`: build the functions and start the Firebase emulators (UI at http://127.0.0.1:4100, Firestore 8180, Auth 9199, Functions 5101). Data is saved to `.firebase-data/` on exit. The ports are non-default because the F2020 project's emulator uses the defaults.
- `npm run kill-ports`: force-kills whatever listens on this project's emulator ports (same approach as F2020, via `kill-port`). It's `kill -9`, so the emulator does **not** export data; prefer Ctrl+C and use this only when the emulator won't die.
- `npm start`: dev server (`ng serve`) at http://localhost:4500. Expects the emulators to be running
- `npm run build`: production build (real project)
- `npm run deploy:prod`: production build + `firebase deploy --project prod` (Hosting, Firestore rules, Functions). Needs `firebase login` and the Blaze plan for Functions
- `npm test`: run the web app's unit tests
- `npm run functions:test`: unit tests for the functions and the shared model
- `npm run functions:watch`: rebuild the functions on change (the emulator picks them up)
- `npm run test:e2e`: end-to-end test of functions, rules and the hook script. It starts its own emulators on separate ports (`firebase.e2e.json`), so it can run next to `npm run emulators`
