# CampuSlot — Room & Laboratory Reservation System

## 1. Project Overview

CampuSlot is a web-based campus room and laboratory reservation system developed using Node.js, Express.js, EJS, and MySQL. It allows users to search for campus rooms and laboratories, submit reservation requests, and monitor their reservations. Authorized administrators and staff can manage campus facilities and reservation-related activities.

## Project documents

- [Easy deployment tutorial](./EASY_DEPLOYMENT_TUTORIAL.md)
- [Requirements and traceability](./REQUIREMENTS.md)
- [Security verification checklist](./docs/SECURITY_CHECKLIST.md)
- [Three-member GitHub workflow](./docs/GITHUB_WORKFLOW.md)
- [Showcase and defense guide](./docs/SHOWCASE_AND_DEFENSE.md)
- [Critique template](./docs/CRITIQUE_TEMPLATE.md)
- [AI assistance disclosure](./AI_DISCLOSURE.md)

## 2. Users and Stakeholders

### 2.1 Students and Other Registered Users
- Register and log in to the system.
- Browse buildings, rooms, and laboratories.
- Search for available facilities.
- Submit and monitor reservation requests.
- Reserve rooms and laboratories without a usage charge.
- Receive notifications and submit feedback or issue reports where supported.
- Switch between light and dark display themes; the preference is retained in the browser.

### 2.2 Administrators
- Manage user accounts and access permissions.
- Manage buildings, rooms, and laboratories.
- Review and manage reservation requests.
- Manage maintenance schedules.
- Manage reservations, announcements, and operational reports.
- Monitor feedback and reported issues.

### 2.3 Authorized Staff
- Access administrative functions permitted by their assigned role.
- Assist with reservations, facility management, and other authorized operational tasks.

### 2.4 Campus Management
- Use system records and reports to support facility management and reservation decisions.

## 3. Functional Requirements

FR-01: The system shall allow users to register and log in.

FR-02: The system shall restrict administrative pages according to user roles.

FR-03: The system shall display registered campus buildings, rooms, and laboratories.

FR-04: The system shall allow users to search for rooms and laboratories using available search criteria.

FR-05: The system shall allow signed-in users to submit reservation requests.

FR-06: The system shall record reservation details and statuses.

FR-07: The system shall allow users to view their reservation history and current reservation status.

FR-08: The system shall allow authorized personnel to review and manage reservations.

FR-09: The system shall allow authorized personnel to manage room and laboratory information.

FR-10: The system shall support maintenance records for campus facilities.

FR-11: Room and laboratory reservations shall be free; the system shall not create facility rates, invoices, or payments.

FR-12: The system shall support notifications, user feedback, and issue reports where implemented.

FR-13: The system shall store application records in a MySQL database.

FR-14: The system shall validate user-submitted information before processing and storing it.

FR-15: The system shall support light and dark display themes and retain the user's selected theme in the browser.

## 4. Non-Functional Requirements

NFR-01 — Security: Passwords must be stored securely, and access must be restricted according to user roles.

NFR-02 — Data Integrity: Reservation and facility records must remain consistent when users submit requests or authorized personnel update records.

NFR-03 — Usability: Pages, forms, and navigation must be understandable to campus users.

NFR-04 — Reliability: The application should handle expected user operations without unhandled errors.

NFR-05 — Maintainability: Source code should be organized into understandable routes, views, database operations, and supporting files.

NFR-06 — Compatibility: The web interface should be usable in supported modern web browsers.

NFR-07 — Validation: Invalid or incomplete input must be rejected with appropriate feedback.

NFR-08 — Privacy: Sensitive information and credentials must not be unnecessarily exposed.

## 5. Main Use Cases

### Use Case 1: Search for a Room or Laboratory
Actor: Registered user or visitor.

Precondition: The system is running and facility records are available.

Main flow:
1. The user opens the building or search page.
2. The user enters search criteria or selects a building.
3. The system retrieves matching facility records.
4. The system displays the matching results.

Expected result: The user can identify a suitable facility.

### Use Case 2: Submit a Reservation
Actor: Registered user.

Precondition: The user is signed in and the selected facility satisfies the system's reservation rules.

Main flow:
1. The user selects a room or laboratory.
2. The user enters the required reservation details.
3. The system validates the submitted information.
4. The system checks applicable availability and reservation rules.
5. The system records the request and displays its status.

Expected result: The reservation request is recorded if validation succeeds.

### Use Case 3: Manage a Reservation
Actor: Authorized administrator or staff member.

Precondition: The staff member is signed in and has permission to manage reservations.

Main flow:
1. The staff member opens the reservation management page.
2. The system displays relevant reservation records.
3. The staff member reviews a request.
4. The staff member performs an authorized status update.
5. The system saves the update and displays the resulting status.

Expected result: The reservation record reflects the authorized update.

### Use Case 4: Manage Facility Maintenance
Actor: Authorized administrator or staff member.

Precondition: The user has permission to manage maintenance records.

Main flow:
1. The staff member opens the maintenance page.
2. The staff member selects the relevant room or laboratory.
3. The staff member enters the maintenance information.
4. The system validates and stores the information.
5. The facility's displayed status reflects the applicable maintenance rules.

Expected result: Maintenance information is recorded and reflected in the facility information.

## 6. System Constraints

- The application uses Node.js and Express.js for server-side processing.
- EJS is used to render web pages.
- MySQL stores application data.
- The application requires a working database connection.
- Administrative functions require appropriate authorization.
- The system depends on its configured runtime environment and database schema.

## Database migrations: CEA-II and CAS facilities

After the base schema has been initialized in the configured database, apply these migrations in order using MySQL Workbench or the MySQL command-line client:

1. `database/migrations/20261020_cea_ii_laboratories.sql`
2. `database/migrations/20261020_remaining_drive_laboratories.sql`
3. `database/migrations/20261020_merge_citd_into_cea_ii.sql`

The migrations are idempotent. They add seven LSB facilities and three confidently identified CITD facilities to CEA-II, with the CITD facilities on the 1st Floor as confirmed by the user. The remaining facilities migration puts the six pictured CAS laboratories on the existing College of Arts & Science building's 2nd and 3rd floors, moves any existing CAS Academic Building 3 laboratory records there, removes the now-empty duplicate building, and deletes CAS laboratory entries without pictures on those two floors. The CITD source folder itself has no floor subfolder. `IMG_5316.HEIC` and `lathe2` are intentionally left unmatched: the former has no readable facility label, and the latter cannot be confirmed as a separate facility from the `lathe` image. The merge migration moves existing CITD records into CEA-II, inactivates the now-empty CITD building record, and safely removes the unreferenced tentative `lathe2` facility without deleting linked records. Curated building codes are excluded from startup seeding so generic placeholders do not alter the source-derived layouts.

## 7. Verification Plan

The team shall verify the following:

1. Registration and login work correctly.
2. Users cannot access restricted administrative functions.
3. Search results correspond to stored facility records.
4. Valid reservation requests are recorded correctly.
5. Reservation conflicts and invalid requests are handled appropriately.
6. Authorized reservation updates are saved correctly.
7. Maintenance information is stored and displayed correctly.
8. Invalid input is rejected.
9. Database errors are handled without exposing sensitive information.
10. Each implemented feature matches its documented requirement.

Actual test results and any unresolved issues shall be documented after testing.

Run `npm test` for the CSRF/origin, facility-image signature, and active-session helper tests. Template compilation and database-backed acceptance flows are tracked separately in `REQUIREMENTS.md` and `docs/SECURITY_CHECKLIST.md`; a passing unit suite alone does not verify every application workflow.

### Verification snapshot — 2026-10-20

- `npm test`: 21 passed, 0 failed.
- `npm audit`: 0 reported vulnerabilities after updating Multer and replacing Nodemon with Node's built-in watcher.
- JavaScript syntax checks passed; all 42 EJS templates compiled.
- The app started against the configured MySQL database. Public pages returned HTTP 200; anonymous admin access redirected; tokenless POST was rejected with HTTP 403.
- A read-only MySQL concurrency check confirmed a second transaction waits for the same room-row lock; no records were changed. The full concurrent reservation/maintenance HTTP flows remain untested.
- The CEA-II migration was applied and safely reapplied; it produced seven LSB facilities (three on 1st Floor and four on 2nd Floor) without adding generic placeholders. The remaining Drive migration added six CAS Academic Building 3 facilities and three CITD facilities. CITD is represented on CEA-II's 1st Floor per user confirmation; all 16 confidently matched local image URLs returned HTTP 200 as JPEGs. `IMG_5316.HEIC` and `lathe2` remain unmatched.
- Browser checks confirmed the floor filter shows only the selected floor, View Details opens the corresponding facility, and Reserve this room routes an anonymous user to login; no reservation was submitted.
- Full registration, successful login, multi-role CRUD, overlapping concurrent bookings, and maintenance boundaries were not exercised end to end. See [the security checklist](./docs/SECURITY_CHECKLIST.md) and [requirements acceptance plan](./REQUIREMENTS.md).

## Rubric traceability

| Rubric area | Project evidence |
| --- | --- |
| Requirements and fitness | Functional requirements, non-functional requirements, stakeholders, use cases, and this verification plan above. |
| Application implementation | Express routes in `server.js`, EJS pages in `views/`, and the MySQL schema in `database/schema.sql`. |
| Access control and data handling | Password hashes, role checks, session cookie settings, CSRF/origin validation, and parameterized database queries. |
| GitHub collaboration | See `docs/GITHUB_WORKFLOW.md`, the pull request template, and issue templates. Team contributions must be represented by actual Git authors and review history. |
| Showcase, critique, and defense | See `docs/SHOWCASE_AND_DEFENSE.md` and `docs/CRITIQUE_TEMPLATE.md`. Demonstrations, critiques, and member defenses must actually be delivered; preparation material is not evidence of delivery. |

This documentation describes the project and preparation steps; it is not a substitute for actual team contribution history, a delivered showcase, or a documented critique.

## Administrator setup

Copy `.env.example` to `.env` and configure either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS`. `DATABASE_URL` accepts a `mysql://` or `mariadb://` URL and takes precedence when set. For Render with Railway MySQL, use Railway's public TCP Proxy URL, not its private `MYSQL_URL`. The app initializes the base schema only when the selected database is empty or contains only the `sessions` table; it will not seed a partially populated database. When importing `database/schema.sql` manually, select the intended database first—the script does not switch to a hard-coded database. Set `DB_SSL_CA` to the provider CA certificate path when TLS verification requires it. Production requires a database URL or host. The server listens on Render's `PORT` and defaults to port `10000` otherwise. In development, CampuSlot generates a temporary session secret if `SESSION_SECRET` is blank; set a stable secret if browser sessions should survive server restarts. Production startup fails when it is missing. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Sessions are stored in the configured MySQL database, and the application creates and cleans up its `sessions` table at startup.

To provision an administrator on first setup, set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. The password must be at least 12 bytes and no more than 72 bytes. Startup creates the account only if that email is unused; it does not reset or replace an existing account's password. Remove the bootstrap credentials after provisioning. For deployments behind a reverse proxy, set `APP_ORIGIN` to the public origin, for example `https://campuslot.example`, and set `TRUST_PROXY` to the number of trusted proxy hops (commonly `1`) so secure session cookies work over HTTPS.

To enable Google sign-in for CampuSlot, create an OAuth 2.0 Web application client in Google Cloud Console and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in `.env`. Register the exact callback URL (for example `https://campuslot.example/auth/google/callback`) as an authorized redirect URI. Use HTTPS outside localhost. Google sign-in is available on the regular user login page; first-time Google users are created as student accounts, and verified email addresses are used to match existing accounts. Google sign-in does not grant admin or staff access.

New password-based registrations require a six-digit email verification code before the account is created. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in `.env` using credentials from your SMTP provider. For Gmail, use an app password rather than your regular account password. Codes expire after 10 minutes and are limited to five attempts; resend requests are throttled and capped. Registration cannot complete until email delivery is configured.

## Collaboration and AI disclosure

Use a separate feature branch for each change, link commits and pull requests to requirement IDs or issues, and request a teammate review before merging. Record actual work through individual Git authorship and review history. Copilot assisted with the rubric-alignment changes in this revision; the team remains responsible for reviewing, testing, and explaining the resulting code. Disclose any additional AI assistance used for the project.

MIT was selected for this project, but the copyright-holder placeholder in `LICENSE` must be replaced with the agreed actual owner. Confirm that every contributor has authorized licensing their contribution under MIT before publishing.

This is the PHP system converted to Node.js/Express while preserving the original UI structure and **the original `assets/css/style.css` unchanged**.

## Run
1. Install Node.js 20.13.0 or later (`npm run dev` uses the built-in `node --watch` mode).
2. Copy `.env.example` to `.env` and configure the values described above.
3. Start XAMPP MySQL.
4. Create database `room_lab_reservation`, select it, and import `database/schema.sql`. The schema script uses the currently selected database.
5. Run `npm install`.
6. Run `npm test`.
7. Run `npm start` or `npm run dev`.
8. Open http://localhost:3000

The original PHP page names are kept as Express URLs (`/index.php`, `/login.php`, etc.) so the navigation remains familiar.

## Troubleshooting

- **Database connection fails:** Confirm MySQL is running and `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASS` in the local `.env` match your setup. Do not paste `.env` values into an issue or commit them.
- **Database or tables are missing:** Startup creates the base schema in a new empty database (or one containing only `sessions`). For a partially populated database, verify that `DATABASE_URL` points to the intended database and import `database/schema.sql` into that database with an administrator. Never drop or reset a database containing real data to troubleshoot startup.
- **Login or logout says request verification failed:** Reload the page and try again. If the application was restarted while `SESSION_SECRET` was blank in development, sign in again; set a stable secret to preserve browser sessions across restarts.
- **Administrator access is unavailable:** Provision a first administrator with `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` in `.env`; the configured address must be unused and the password must be 12–72 bytes. Existing administrator passwords are not overwritten. Remove the bootstrap variables after provisioning.
- **Production refuses to start:** Set a unique `SESSION_SECRET`. Behind a reverse proxy, configure `APP_ORIGIN` and the correct trusted proxy count in `TRUST_PROXY`; enable HTTPS.
- **Port 3000 is already in use:** Set another unused `PORT` in `.env` or stop the application already using that port.
- **Tests fail:** Run `npm test`; inspect the first failing test and Node.js version. The unit suite does not need MySQL, but manual/integration acceptance testing does.

## Design refresh (Evergreen + Marigold)
- `public/assets/css/spacezy.css` – new theme, navbars, landing page, admin shell (loads after `style.css`)
- `public/assets/css/chatbot.css`, `public/assets/js/chatbot.js`, `views/partials/chatbot.ejs` – chat widget
- `public/assets/js/spacezy.js` – motion and interactions (respects reduced-motion)
- `chatbot.js` – assistant backend, mounted in `server.js` at `POST /api/chatbot` (no new npm packages)
- New logo: `public/assets/images/logo-mark.svg` (+ `.png`, `favicon.svg`). The old `logo.png` is unused but kept.
- User part polish: `public/assets/css/spacezy-user.css`, `views/partials/user-footer.ejs`, redesigned dashboard / buildings / search / reserve / room views.
- Admin part polish: `public/assets/css/spacezy-admin.css`, redesigned admin dashboard (`views/admin/index.ejs`), banners/KPI cards/tables/status pills on every admin page.
- Admin navigation polish: sidebar quick-find (press /), live badges (pending reservations, open issues, unread notifications), topbar breadcrumb + bell + user menu, styled breadcrumbs/tabs/pagination/back links.
- Admin pages redesigned to one style: Maintenance, Feedback & Issues, Reports, Notifications, Announcements, Communications, and System Settings (banner + KPI cards + panels + filter bars + status pills).
- Final pass: Users and Report issue pages restyled to match.
- How It Works: four real CampuSlot screens (search, select room, reserve, confirm) in public/assets/images/how-it-works/ and views/partials/how-art.ejs.
