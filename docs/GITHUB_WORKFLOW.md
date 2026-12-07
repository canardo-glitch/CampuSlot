# Three-Member GitHub Workflow

This guide prepares CampuSlot for authentic collaboration. Replace the example member labels with the actual team members and assign work together. Do not share accounts or make commits under another person's identity.

## Before collaborating

1. The project owner creates or selects the team's GitHub repository and confirms the correct destination URL.
2. Add the other two members as collaborators. Do not publish the local `.env` or database exports containing user records.
3. Confirm that the team has authority to publish the project under the MIT License. Replace the copyright-holder placeholder in `LICENSE` with the agreed owner before publishing.
4. Each member configures their own Git name and email to identify their real authorship.
5. Add `.env` locally from `.env.example`; use separate development credentials, and never commit it.

## Suggested work split

| Member | Suggested ownership | Example branch |
| --- | --- | --- |
| Member 1 | Authentication, profiles, session behavior, access-control tests | `feature/account-access` |
| Member 2 | Facilities, search, reservation and maintenance workflows | `feature/reservations-maintenance` |
| Member 3 | Notifications, documentation, integration and demo preparation | `docs/rubric-showcase` |

These are suggestions, not a claim about anyone's actual work. Agree on ownership and allow members to contribute to other areas where appropriate.

## Change workflow

1. Update local `main` from the authorized team remote.
2. Create a focused branch such as `feature/reservation-conflict-check`, `fix/inactive-account-session`, or `docs/requirements-traceability`.
3. Link changes to a GitHub issue and requirement ID where applicable.
4. Make changes and run relevant tests. Record only results that were actually observed.
5. Commit under the real author's Git identity with a specific message, for example `fix: reject mismatched facility image uploads`.
6. Push the branch to the team remote and open a pull request using the repository template.
7. Ask a different team member to review the diff, requirement fit, permissions, and tests. The reviewer should leave genuine comments and request changes when needed.
8. The author resolves review comments and updates the PR. Merge only after the team's agreed checks and required approval pass.
9. Delete the merged feature branch and update local `main`.

## Protecting `main`

In GitHub repository settings, enable branch protection or a ruleset for `main`: require pull requests, at least one approval from another team member, dismissal of stale approvals after new commits, and passing required checks once CI exists. Block force pushes and branch deletion. Do not require approvals from the PR author or count self-approval.

The repository includes `.github/workflows/ci.yml` for pull requests and pushes to `main`. It runs tests, JavaScript syntax checks, EJS compilation, and a full dependency audit. After the first GitHub run, require its `CI / test` check in the branch protection ruleset.

## Evidence for the rubric

Use GitHub's actual commit authors, issues, PR timelines, review approvals, and merge history as evidence. The local repository currently has no commits or remote configured; no GitHub collaboration evidence is claimed. The owner must authorize and configure the team's repository before any push.
