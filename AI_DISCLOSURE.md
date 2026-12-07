# AI Assistance Disclosure

## Scope of assistance

Copilot in VS Code assisted with reviewing this CampuSlot project against the supplied midterm rubric and with implementation and documentation work in this repository. Assistance included:

- Reviewing application routes, session and role checks, upload handling, project configuration, and rubric documentation.
- Identifying and helping correct facility-image content validation and inactive-account session handling.
- Adding room-row transaction locking and in-transaction conflict rechecks for reservation and maintenance writes.
- Adding automated tests for request-origin/CSRF middleware, image signatures, and active-session behavior.
- Reviewing the dependency audit and replacing the vulnerable development file-watcher dependency with Node's built-in watcher.
- Drafting requirements traceability, security verification, collaboration, showcase, and critique documentation.

## Human decisions and responsibilities

The project owner selected the MIT License and requested local Git initialization. The team must confirm it has authority to grant that license, replace the copyright-holder placeholder in `LICENSE` with the agreed owner, and review all AI-assisted changes before distribution.

AI assistance did not create GitHub activity, teammate contributions, code reviews, classroom demonstrations, or critique results. Those items require authentic human action and evidence. The team is responsible for checking requirements, validating the code, and explaining its operation.

## Verification performed

The 18 passing unit tests, zero-vulnerability `npm audit`, JavaScript syntax checks, 42 compiled EJS templates, and HTTP smoke checks are recorded in `README.md` and `docs/SECURITY_CHECKLIST.md`. Passing helper tests and smoke checks do not establish that all database-backed user and administrator flows work. Human review of the AI-assisted changes is still required. Any additional AI assistance or human changes should be disclosed accurately by the team.
