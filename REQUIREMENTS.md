# CampuSlot Requirements and Traceability

## 1. Overview and objectives

CampuSlot is a Node.js/Express and EJS campus room and laboratory reservation application backed by MySQL. It lets visitors find campus facilities, registered users request and track reservations, and authorized staff manage facilities, schedules, and related records.

Objectives:

1. Make campus room and laboratory information discoverable.
2. Validate and record reservation requests and prevent overlapping active bookings.
3. Give users access only to their own account-related records and authorized administrators/staff access to operational tools.
4. Keep reservation, facility, maintenance, and communication records in the configured MySQL database.

The implementation in `server.js`, `chatbot.js`, `views/`, and `database/schema.sql` is the source of truth. A listed route or view is evidence of implementation, not proof that a production database flow has been exercised.

## 2. Scope and limitations

### In scope

- Student/faculty registration, login, profiles, password changes, and role checks.
- Public building/room browsing and facility search.
- Reservation requests, conflict checks, user history/cancellation, and staff approval/rejection.
- Facility and maintenance administration.
- Free reservations with no room/laboratory rates, invoices, or payment workflows.
- Notifications, announcements, feedback, and issue reports.
- Rule-based CampuSlot assistant backed by application data.

### Limitations

- MySQL must be configured and reachable. Database-backed acceptance tests have not all been run.
- Reservations are free; there is no payment gateway or payment evidence workflow.
- Role assignments, seeded facilities, maintenance rules, and campus policies must be confirmed by the institution.
- Registration email verification is implemented but requires valid SMTP configuration; live email delivery must be verified with the chosen provider.
- Production-grade persistent session storage is not claimed by this requirements document.
- Actual three-member GitHub activity, peer review, classroom showcase, critique, and defense require people and are not code features.

## 3. Stakeholders and roles

| Stakeholder / role | Needs and permitted use |
| --- | --- |
| Visitor | Browse active buildings/facilities and search availability; must sign in to reserve. |
| Student | Register/login, view own reservations/notifications, submit reservation requests, feedback, and eligible issue reports. |
| Faculty | Registered user capabilities; the database may store faculty role and department details. |
| Staff | Access operational administrator pages explicitly permitted to `staff`, including facility, reservation, maintenance, and communication work. |
| Administrator | Staff capabilities plus administrator-only user administration and system-settings pages. |
| Campus management | Use persisted facility and operational reports to inform decisions; access is through authorized staff/admin accounts. |
| Project team / reviewer | Maintain requirements, test behavior, review changes, and present genuine contribution evidence. |

Public self-registration permits only `student` or `faculty`; it must not allow a caller to create `staff` or `admin` privileges.

## 4. Functional requirements

| ID | Requirement | Implemented behavior / evidence |
| --- | --- | --- |
| FR-01 | The system shall allow eligible users to register with validated required fields and a securely hashed password. | `POST /register.php`; `users`; registration view and bcrypt hash in `server.js`. |
| FR-02 | The system shall authenticate active users and provide logout. | `POST /login.php`, `POST /admin/login.php`, `GET /auth/google`, `GET /auth/google/callback`, `POST /logout.php`; bcrypt/passwordless Google flow, verified Google email, state/PKCE checks, and session handling. |
| FR-03 | The system shall restrict protected routes and administrative operations by account role. | `role([...])` middleware; admin route definitions; administrator-only user/settings routes. |
| FR-04 | The system shall display active campus buildings and associated rooms/laboratories. | `GET /buildings.php`, `/building.php`, `/room.php`; EJS facility pages; `buildings`, `rooms`. |
| FR-05 | Visitors and users shall be able to search facilities using supported facility, date/time, building, type, and capacity filters. | `GET /search.php`; parameterized room/building/availability queries; search view. |
| FR-06 | The system shall allow signed-in users to request a free facility reservation. | `GET/POST /reserve.php`; `reservations`; reservation form with no rate or payment step. |
| FR-07 | A reservation request shall be rejected if date, time, operating hours, capacity, facility status, maintenance interval, or overlapping active reservation rules fail. | Server-side checks in `POST /reserve.php`; overlap query treats `pending` and `approved` as conflicts. |
| FR-08 | The system shall record reservation details/status and show each user only their reservation records. | `GET /reservations.php`, `/reservation.php`; `reservations` joined to `users`/`rooms`; ownership predicates. |
| FR-09 | A user shall be able to cancel only their own eligible reservation. | `POST /reservations.php`; update constrained by `user_id` and allowed status. |
| FR-10 | Authorized staff/admin shall review and update reservation status. | `GET/POST /admin/reservations.php`; role guard and status action validation. |
| FR-11 | Authorized staff/admin shall manage buildings and rooms/laboratories. | `GET/POST /admin/buildings.php`, `/admin/rooms.php`; facility tables and image handling. |
| FR-12 | Authorized staff/admin shall record facility maintenance and prevent reservation during an overlapping active interval; visitors shall see room-specific notices for upcoming maintenance. | `GET/POST /admin/maintenance.php`; `maintenance`; interval checks in reservation/search logic; upcoming date/time notices on building, room-detail, and availability pages. |
| FR-13 | Room and laboratory reservations shall be free, with no invoices or payment workflows. | No facility rate fields, invoice/payment routes, or billing navigation; reservation submissions proceed directly to the user's reservation list. |
| FR-14 | The system shall support notifications, announcements, feedback, and eligible issue reports. | User notification/feedback/issue routes and admin communications routes; related tables in schema. |
| FR-15 | The system shall persist application records in MySQL and retain valid relationships between entities. | `database/schema.sql`, foreign keys, parameterized mysql2 operations in `server.js`. |
| FR-16 | The system shall provide a rule-based assistant for common facility/reservation questions where enabled. | `POST /api/chatbot` mounted from `chatbot.js`; uses application pool and reservation helpers. |
| FR-17 | Users shall be able to switch between light and dark display themes; the system preference is used by default and an explicit choice is retained in the browser. | Shared theme toggle in public, user, and admin headers; `public/assets/js/theme.js` and `public/assets/css/theme.css`. |

## 5. Non-functional requirements

| ID | Requirement | Acceptance / verification |
| --- | --- | --- |
| NFR-01 Security | Passwords are stored as bcrypt hashes; privileged access is checked server-side; state-changing requests are protected by origin/token verification. | Review auth and role middleware; `npm test`; verify unauthorized route response and valid CSRF submissions against a running app. |
| NFR-02 Privacy | Real environment credentials are not served as public assets or committed. | Confirm `.env*` are ignored and credentials are not exposed. |
| NFR-03 Data integrity | Reservation/maintenance conflicts are checked and writes use parameterized database operations. | On a disposable test database, submit overlapping and non-overlapping intervals; assert only valid requests persist. |
| NFR-04 Validation | Server rejects invalid, incomplete, out-of-range, or disallowed input with an appropriate response. | Test invalid registration, room/time/capacity, role, upload signature, and admin status requests. |
| NFR-05 Reliability | Expected database failures do not reveal stack traces, passwords, or private data to the requester. | Exercise failure paths using a disposable test environment; inspect logs for safe diagnostics. |
| NFR-06 Maintainability | Routes, EJS templates, schema, configuration, tests, and documentation are clearly organized. | Compile all EJS templates and run `npm test`; review requirement links and PRs. |
| NFR-07 Usability | Navigation, forms, status feedback, and display-theme controls are understandable to campus users. | Complete usability walkthrough on desktop/mobile with a student and staff account; verify light/dark contrast and retained theme choice. |
| NFR-08 Compatibility | Core pages operate in current supported desktop/mobile browsers. | Manual browser matrix; no cross-browser automation currently exists. |
| NFR-09 Session safety | Session cookies are HTTP-only, SameSite=Lax, secure in production, and time-limited; inactive accounts lose authenticated identity. | Unit test active/inactive account behavior; check `Set-Cookie` on an HTTPS production-like deployment. |

## 6. Business rules and reservation constraints

1. Only `student` and `faculty` may be selected through public registration.
2. A user must have an active authenticated account to submit a reservation.
3. Reservation dates must be valid ISO calendar dates and not precede the application’s Manila-local current date.
4. Start and end times must be valid, the end must be later than the start, and the interval must fall within the room’s configured operating hours.
5. Requested attendee count must be a positive integer and not exceed room capacity.
6. A facility must be eligible for reservation; an overlapping scheduled or ongoing maintenance interval blocks the requested slot.
7. Reservations in `pending` or `approved` status conflict when they overlap on the same room and date. Non-overlapping intervals are allowed.
8. Users may cancel only their own eligible reservation; administrative transitions require `admin` or `staff`.
9. Room and laboratory reservations are free and do not require payment.
10. Inactive accounts cannot continue using an existing authenticated session after the next authenticated request is checked.

The codebase contains both date/interval checks and stored maintenance statuses. Confirm campus policy for maintenance completion and room-status changes before production deployment.

## 7. Use cases

### UC-01 — Find a facility

- **Actor:** Visitor or signed-in user.
- **Preconditions:** Application and database are available; facility records exist.
- **Main flow:** Open `/search.php`; choose date/time and optional criteria; submit search; inspect matching building/room details.
- **Alternatives:** No matches are displayed as an empty result; invalid query criteria are normalized or rejected according to the search route.
- **Expected outcome:** Matching active facility records are displayed, with availability/maintenance information for the queried slot.

### UC-02 — Register and sign in

- **Actor:** Student or faculty user.
- **Preconditions:** Email is not already registered; form fields are available.
- **Main flow:** Open `/register.php`; enter required details and allowed role; submit; password is hashed and account stored; sign in at `/login.php`.
- **Alternatives:** Invalid fields, disallowed role, duplicate email, short password, or mismatched confirmation produce a safe error; inactive accounts cannot sign in.
- **Expected outcome:** An active user session is created without exposing the stored password hash.

### UC-03 — Request a reservation

- **Actor:** Authenticated student/faculty.
- **Preconditions:** User is active; room is reservable; requested date/time is within operating constraints.
- **Main flow:** Open `/reserve.php?room_id=...`; enter purpose, date/time, and attendee count; submit; server validates the facility, maintenance, capacity, and overlap; request is persisted as pending and the user is notified. No invoice or payment is created.
- **Alternatives:** Invalid input or a conflict is rejected with feedback; request is not inserted.
- **Expected outcome:** Exactly one valid reservation is persisted and visible in the user's reservation history.

### UC-04 — Review a reservation

- **Actor:** Authorized staff or administrator.
- **Preconditions:** Active user has an allowed role; a reservation exists.
- **Main flow:** Open `/admin/reservations.php`; inspect request; approve/reject/cancel or complete when allowed; system persists status and associated notice.
- **Alternatives:** Unauthenticated user is redirected to admin login; unauthorized role is denied; stale/invalid transition is rejected.
- **Expected outcome:** Database and user-facing status reflect the permitted transition.

### UC-05 — Schedule maintenance

- **Actor:** Authorized staff or administrator.
- **Preconditions:** Active role is authorized; facility exists; interval is valid.
- **Main flow:** Open `/admin/maintenance.php`; select room and interval; submit; server validates interval overlap; record is stored and relevant facility availability reflects the interval.
- **Alternatives:** Invalid or overlapping maintenance is rejected without adding the conflicting record.
- **Expected outcome:** Maintenance record is persisted and blocks reservation only for its applicable interval.

## 8. Data requirements

Core entities are defined in `database/schema.sql`:

- `users`: name, email, password hash, role, department/contact, active status.
- `buildings`: name/code/location/description/status.
- `rooms`: building relationship, name/number/type/floor/capacity, operating hours, status and image path.
- `reservations`: user and room relationships, date/time, purpose, attendee count, status, and timestamps.
- `maintenance`: room, interval, priority, reason, and lifecycle status.
- `notifications`, `announcements`: user-facing operational communications.
- `feedback`, `issue_reports`: user feedback and reservation/facility issues.
- `activity_logs`: security/operation audit events.

Foreign keys and uniqueness rules in the SQL schema enforce key relationships. Real data must be protected and test scenarios should use synthetic records.

## 9. Security, privacy, and access control

- Authenticate users on the server and authorize each protected route by role and record ownership.
- Recheck an authenticated account's active status before application routes process a request.
- Hash passwords with bcrypt; never store plain-text passwords.
- Use parameterized SQL for request-derived database values.
- Validate state-changing requests with CSRF token and/or same-origin checks.
- Validate uploaded facility image bytes against the claimed MIME and use generated safe filenames; reject mismatches.
- Mark public responses with `X-Content-Type-Options: nosniff`.
- Use HTTP-only, SameSite cookies, secure cookies in production, an explicit production `SESSION_SECRET`, and an HTTPS-aware proxy configuration.
- Remove inactive users' identity from a session when checked; test account deactivation against existing sessions.
- Keep `.env`, database dumps containing real users, logs, and generated test output out of Git.
- Do not use default credentials or publish a real bootstrap password.

These controls reduce known risks but do not certify the application as production secure. See `docs/SECURITY_CHECKLIST.md` for evidence and unexecuted checks.

## 10. Traceability matrix

| Requirement | Route / business logic | View / schema | Automated verification |
| --- | --- | --- | --- |
| FR-01 registration | `GET/POST /register.php` | `views/register.ejs`; `users` | No registration integration test; manual DB test pending. |
| FR-02 login/logout | `/login.php`, `/admin/login.php`, `/logout.php` | `views/login.ejs`; `users` | CSRF helper tests only; credential/session integration pending. |
| FR-03 roles | `role([...])`, `currentUser`, protected `/admin/*.php` | `views/admin/`; `users.role/status` | `tests/session-auth.test.js` checks active-session helper; route integration pending. |
| FR-04 facility browsing | `/buildings.php`, `/building.php`, `/room.php` | `views/buildings.ejs`, `building.ejs`, `room.ejs`; `buildings`, `rooms` | Manual database test pending. |
| FR-05 search | `/search.php` | `views/search.ejs`; `rooms`, `buildings`, `reservations`, `maintenance` | Manual database test pending. |
| FR-06–08 reservation creation/history | `/reserve.php`, `/reservations.php`, `/reservation.php` | `views/reserve.ejs`, `reservations.ejs`, `reservation.ejs`; `reservations` | No reservation integration tests; pending. |
| FR-09 self-cancel | `POST /reservations.php` ownership/status predicate | `views/reservations.ejs`; `reservations` | Manual multi-user ownership test pending. |
| FR-10 admin review | `/admin/reservations.php` | `views/admin/reservations.ejs`; `reservations`, `notifications` | Manual role/transition test pending. |
| FR-11 facility administration | `/admin/buildings.php`, `/admin/rooms.php` | `views/admin/buildings.ejs`, `rooms.ejs`; `buildings`, `rooms` | Image-signature unit test; DB CRUD test pending. |
| FR-12 maintenance | `/admin/maintenance.php` and reservation interval checks | `views/admin/maintenance.ejs`; `maintenance`, `rooms` | Manual boundary/expired-interval DB test pending. |
| FR-14 notices/feedback/issues | `/notifications.php`, `/feedback.php`, `/report-issue.php`; admin communications routes | user/admin EJS views; `notifications`, `announcements`, `feedback`, `issue_reports` | Manual owner/role/CRUD checks pending. |
| FR-15 persistence | MySQL initialization and parameterized queries in `server.js` | `database/schema.sql` | Server startup observed; migration/data integrity suite pending. |
| FR-16 assistant | `POST /api/chatbot` | `chatbot.js`; relevant facility/reservation tables | Chatbot scenario tests pending. |
| NFR-01/09 request/session controls | `csrf.js`, `session-auth.js`, session middleware | shared layout CSRF meta tag | `tests/csrf.test.js`, `tests/session-auth.test.js`. |
| Upload content validation | `receiveFacilityImage`, `image-upload.js` | room/building admin forms | `tests/image-upload.test.js`; full multipart route test pending. |

## 11. Verification plan and measurable acceptance criteria

Use a disposable test database with synthetic users and facilities. Never reset the configured database containing real data.

1. **Account:** Register a valid student/faculty; stored password must not equal plain text and must be bcrypt-verifiable. Reject duplicate email, invalid email, disallowed admin role, missing fields, short password, and mismatched confirmation. Deactivate an account with an existing session and verify the next authenticated request is denied.
2. **Authorization:** Anonymous protected request redirects to login. A student request to an admin operation returns 403 or admin-login redirect and makes no mutation. Staff cannot perform admin-only user/settings actions.
3. **Search:** For known fixtures, result filters return matching facility/type/capacity and slot availability; output does not disclose another user's private record.
4. **Reservation:** A valid request inserts one pending row. Invalid date, time range, capacity, facility status, operating hours, and maintenance overlap insert zero rows.
5. **Conflict:** Two simultaneous requests for the same room with overlapping intervals cannot both be accepted; reservation and maintenance writes lock the room row and recheck conflicts within a transaction. A non-overlapping interval remains eligible. Concurrency acceptance requires a live MySQL test.
6. **Ownership:** User A cannot read or cancel User B's reservation. Admin/staff can perform only permitted operations.
7. **Maintenance:** Overlap within the scheduled interval blocks the slot; an interval ending before a later request does not block that later slot. Verify timezone boundaries using the configured DB and Manila-local dates.
8. **Uploads:** Valid JPEG/PNG/GIF/WebP signatures with matching MIME are accepted; HTML, mismatched signatures/MIME, unsupported formats, and files over 10 MB are rejected; generated names do not preserve an untrusted extension.
9. **Request forgery:** Safe GET requests pass; wrong-origin or invalid-token POST requests receive 403; valid same-origin/token requests proceed.
10. **Build/reliability:** `npm test` passes; `node --check` succeeds for project JavaScript; every EJS file compiles; server starts and serves public pages without exposing stack traces.
11. **Privacy:** `.env`, `.env.*` except `.env.example`, `private/`, and generated logs are ignored.
12. **Presentation:** Demonstration steps in `docs/SHOWCASE_AND_DEFENSE.md` are performed by the team and supported with genuine screenshots/test output.
