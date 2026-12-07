# CampuSlot Security Verification Checklist

Status meanings: **PASS** = directly inspected or automated check passed; **FAIL / FIXED** = confirmed finding corrected but still needs regression verification; **NOT RUN** = no evidence yet; **MANUAL** = requires a configured user/database or deployment.

## Passed / checked

- [x] Facility image MIME is checked against file-signature detection; generated filenames use the detected image extension. Unit tests cover JPEG, PNG, GIF, WebP, HTML rejection, and MIME mismatch.
- [x] Response middleware sends `X-Content-Type-Options: nosniff`.
- [x] Existing authenticated sessions are stripped of `user_id` when the account is inactive or missing. Helper tests cover active, inactive, missing, and anonymous cases.
- [x] Session cookie configuration includes `HttpOnly`, `SameSite=Lax`, an eight-hour max age, and `Secure` in production.
- [x] Production requires `SESSION_SECRET`; a development-only random secret is not a deployment secret.
- [x] Express sessions are stored in the configured MySQL database with expiration checks and cleanup; the application ensures the session table exists before accepting requests.
- [x] Existing request-forgery middleware tests cover safe methods, wrong origin, invalid token, valid token, configured public origin, and invalid origin configuration.
- [x] Passwords use bcrypt hashing/comparison in registration/login source.
- [x] Admin pages use role middleware; private application files are excluded by `.gitignore`.
- [x] `.env`, `.env.*` (except `.env.example`), `node_modules/`, `private/`, logs, and coverage are ignored. The repository currently has no commits, so no files are tracked yet and no prior commit history can be audited.
- [x] `npm audit` initially found a high-severity Multer advisory and a high-severity Nodemon/Chokidar/Braces development dependency chain. Multer was updated within its declared compatible range; Nodemon was removed in favor of Node's built-in watcher. The final audit result is zero reported vulnerabilities.
- [x] Every request with an existing session ID rechecks that the corresponding account is still active before routes run.
- [x] Reservation and maintenance writes lock the corresponding room row and recheck overlapping active records inside the transaction to reduce simultaneous booking races.

## Automated tests run

- [x] `npm test` — 36 tests passed, including session persistence, expiration, touch, and destroy behavior.
- [x] `node --check` passed for `server.js` and `mysql-session-store.js`; `git diff --check` passed.
- [x] All 42 EJS templates compiled.
- [x] Live smoke checks against the restarted application: `/`, `/buildings.php`, `/search.php`, and `/login.php` returned HTTP 200; anonymous `/admin/index.php` redirected to `/admin/login.php`; anonymous tokenless POST returned HTTP 403; a same-origin login form with its valid CSRF token returned to the login page after synthetic invalid credentials. Billing/payment routes have since been removed and were not part of this smoke check.
- [x] Application startup completed with the configured MySQL database; public building/search queries and the synthetic invalid-login query returned without server failure.
- [x] Read-only MySQL concurrency check: two transactions requested `FOR UPDATE` on the same existing room row; the second waited until the first committed. No rows were inserted or updated. This verifies the lock mechanism, not the full concurrent reservation route.

## Not run / manual verification required

- [ ] Test login, account deactivation, and authorization against a disposable MySQL database with real HTTP sessions.
- [ ] Submit simultaneous overlapping reservation requests and a simultaneous maintenance/reservation pair through the HTTP routes against MySQL to verify complete request validation and conflict rechecks under the configured isolation level. The row-lock mechanism alone is not an end-to-end route test.
- [ ] Verify each student/faculty/staff/admin route and record-ownership boundary via direct requests.
- [ ] Exercise facility image upload via HTTP multipart, including oversized and maliciously labeled files, and inspect the actual response headers.
- [ ] Verify deployment uses HTTPS, a strong unique and consistent `SESSION_SECRET` across instances, the correct `APP_ORIGIN` and trusted proxy count, and least-privilege database credentials that permit the required session table operations.
- [ ] Review the entire application for business-logic and privacy defects beyond the fixes recorded for this task.
- [ ] Rotate any credential that may have been committed previously. There are no commits in this local repository to inspect; an external or older repository history was not available for review.
- [ ] Run the audit again after any future dependency changes.

## Deployment cautions

- Session records are stored in MySQL, so the configured application database must remain available and each app instance must use the same database and `SESSION_SECRET`.
- Remove bootstrap administrator credentials from the deployment environment after account creation and rotate them if exposed.
- The image signature check identifies supported file formats but is not a complete image decoder/re-encoder. For untrusted public production uploads, consider decoding and re-encoding with a maintained image-processing library, after reviewing the dependency and adding tests.
- A passing unit suite does not establish that the application is completely secure or production-ready.
