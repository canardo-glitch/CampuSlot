# CampuSlot Showcase and Defense

> Preparation material only. The project team must perform the live presentation, critique, and defense. Do not mark any step complete or claim a result until it has actually happened.

## Project introduction

CampuSlot is a free campus room and laboratory reservation system. Students and faculty can browse facilities, search for a suitable time, submit and track reservation requests, and view related notices. Authorized staff and administrators can maintain facility records and process operations.

The problem addressed is the effort and uncertainty involved in locating a suitable campus space and coordinating its availability. CampuSlot brings facility information and reservation status into one web application.

### Intended users

- Visitors exploring public facility information.
- Students and faculty requesting campus spaces.
- Staff processing reservations and facility/maintenance work.
- Administrators managing users and broader operational settings.

## Demonstration preparation

- [ ] Start CampuSlot using the documented Node.js and MySQL configuration.
- [ ] Use a disposable database and synthetic accounts; do not demonstrate real personal data.
- [ ] Prepare a student account and an administrator/staff account with distinct credentials.
- [ ] Ensure facilities and rooms have realistic capacities and operating hours.
- [ ] Capture sanitized test output and GitHub contribution evidence.
- [ ] Confirm presenter responsibilities and timing.
- [ ] Confirm the team has tested every demonstrated route with the current code.

## Suggested 7–10 minute demonstration

| Step | Page/action | Expected result | Evidence to capture |
| --- | --- | --- | --- |
| 1. Introduce | Present this system, the target campus use case, and its roles. | The audience understands the problem and user groups. | One title/project overview slide. |
| 2. Browse facilities | Open `/buildings.php`, select a building, and open a room/laboratory. | Facility details, capacity, and status are shown. | Screenshot with synthetic facility data. |
| 3. Search availability | Open `/search.php`, choose a future date/time and a supported filter, and submit. | Results correspond to the requested criteria and show availability information. | Screenshot of criteria and results. |
| 4. Register / sign in | If appropriate for the time, register a synthetic student at `/register.php` and sign in at `/login.php`. | Account is created and login opens the user dashboard. Do not display passwords or stored hashes. | Screenshot with identifiers obscured. |
| 5. Submit reservation | Choose an available room, enter a valid future slot within its hours and capacity, and submit from `/reserve.php`. | A free reservation request is stored as pending and appears in the user's reservation history. | Reservation status/details using synthetic data. |
| 6. Show validation | Attempt a controlled overlapping slot or capacity violation in the disposable dataset. | The request is rejected with a clear message and no conflicting record is created. | Test result or sanitized database assertion. |
| 7. Review as staff/admin | Sign out; sign in as staff/admin; open `/admin/reservations.php`; process the request. | Authorized status change is saved; student cannot access admin action directly. | Before/after status plus role-denial test. |
| 8. Explain controls | Explain server-side validation, role guard, CSRF/origin protection, and password hashing. | Claims match code and test evidence; limitations are stated honestly. | Link to security checklist and tests. |

If time is limited, do not skip the conflict/permission evidence in favor of extra screens.

## Honest limitations to disclose

- The system needs a configured MySQL instance and the tested flows should use synthetic data.
- Automated tests currently exercise helpers and middleware; they are not a substitute for database-backed integration testing.
- Room and laboratory reservations are free; the application does not create invoices or collect payments.
- The current default Express in-memory session store is for local development; deployment requires a persistent session store.
- Facility image checks validate file signatures and MIME consistency but do not decode and re-encode all image data.
- Team GitHub history, teammate reviews, classroom critique, and defense are only evidence once the team actually performs them.

## Likely instructor questions

**How do you stop two users reserving the same room at the same time?**  
The reservation and maintenance writes lock the room row in a MySQL transaction, then recheck pending/approved reservation and maintenance overlaps before inserting. This serializes writes for the same room. Demonstrate the conflict rejection and, before claiming the concurrency guarantee, test simultaneous requests against the configured MySQL engine.

**How is access control enforced?**  
Protected operations use server-side authentication and role checks, and user-owned records are queried with the session user ID. Show a direct unauthorized request returning a redirect/403, not just hidden navigation.

**Are room and laboratory reservations charged?**  
No. Reservations are free; the application does not create room rates, invoices, or payments.

**How are passwords and forged requests handled?**  
Passwords are bcrypt-hashed; state-changing requests use the project's CSRF/origin verification. Show the relevant test output and clarify which routes have been integration-tested.

**What happens if a room is under maintenance?**  
Search and reservation logic checks scheduled/ongoing maintenance intervals. Show a tested interval boundary and explain how status and timezone rules behave in the deployed database.

**What did each member contribute?**  
Each member should describe only their own changes, relevant requirement IDs, tests run, and a design decision they can defend. Use commit and review history as genuine evidence.

## Individual defense prompts

Replace the generic member labels with real names and assign truthful ownership.

- **Member 1 — accounts/access:** Explain the role model, login/session lifecycle, and how inactive accounts are denied; demonstrate an access-control test.
- **Member 2 — facilities/reservations:** Explain the data relationships, booking overlap rule, capacity/operating-hour checks, and a rejected conflict case.
- **Member 3 — operations/quality:** Explain maintenance, notifications, test coverage, and a known limitation.
- **Every member:** Explain one authored PR, the peer feedback received, how it was resolved, and one issue they would improve next.

## Critique and defense

Use `docs/CRITIQUE_TEMPLATE.md` to compare CampuSlot to the other team's system. Fill it during or after a real demonstration. Cite observed screens, test results, and reproducible behavior. Leave unknowns blank or mark them “not observed”; do not infer another team's security or implementation from appearance alone.
