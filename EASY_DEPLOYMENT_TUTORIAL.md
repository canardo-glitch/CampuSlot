# CampuSlot: GitHub, Aiven, and Render Setup

This guide is for the current **CampuSlot room and laboratory reservation app** in this repository. It uses Node.js, Express, EJS, and MySQL. It does **not** use Firebase Authentication or Firebase Hosting.

## What each service does

| Service | Purpose |
|---|---|
| GitHub | Stores this application's source code. |
| Aiven | Can host the MySQL database. |
| Render | Can run the Node.js web service and deploy code from GitHub. |

Creating a new Aiven database does not copy data from another database. Do not connect a test deployment to production data or modify a shared database without the project owner's approval.

## Before you start

- Access to the GitHub repository and the intended Render service.
- The project owner's approval before creating or changing a deployment or database.
- A MySQL database with its connection details. Keep its hostname, port, username, password, and certificates private.
- A computer with Git and Node.js 20.13.0 or later for local development.

Never put credentials, `.env`, database exports, or private CA certificates in Git, chat, screenshots, or this guide.

## 1. Get the code

The current repository is `joenegrillo/CampuSlot`. Clone it only if you have repository access:

```powershell
git clone https://github.com/joenegrillo/CampuSlot.git
Set-Location CampuSlot
npm ci
```

If Git reports an access error, ask the repository owner to invite your GitHub account. Do not make a private repository public to work around access.

## 2. Prepare MySQL

For an existing live site, ask the owner which database it uses. Do not create a replacement and assume it contains the existing users, buildings, rooms, or reservations.

For a separate test database:

1. Create a MySQL service with your approved provider and wait until it is running.
2. Record the host, port, database name, user, and password in a password manager.
3. Download the provider's CA certificate if its TLS instructions require one.
4. Create the target database, then import [`database/schema.sql`](./database/schema.sql).
5. Apply the migrations in order when setting up the facilities represented by those migrations:
   - [`database/migrations/20261020_cea_ii_laboratories.sql`](./database/migrations/20261020_cea_ii_laboratories.sql)
   - [`database/migrations/20261020_remaining_drive_laboratories.sql`](./database/migrations/20261020_remaining_drive_laboratories.sql)
   - [`database/migrations/20261020_merge_citd_into_cea_ii.sql`](./database/migrations/20261020_merge_citd_into_cea_ii.sql)

A new schema is empty: it does not create user accounts, reservations, or facility inventory beyond what the listed migrations add. Do not rerun migrations against a shared database without checking with its owner.

## 3. Optional local run

Local development requires an authorized MySQL database. Registration also requires an SMTP provider to deliver email-verification codes.

1. Copy the example environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Set either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS` in `.env`. The URL must use the `mysql://` or `mariadb://` scheme and takes precedence if both forms are present. For a database that requires a provider CA certificate, set `DB_SSL_CA` to the certificate's local path.
3. Generate a local session secret:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Put the result in `SESSION_SECRET` in `.env`. Do not share or commit it.
4. Set the SMTP variables listed in `.env.example` if you need to complete password-based registration. Google sign-in is optional and uses `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`; it is not Firebase Authentication.
5. Run the tests and start the app:

   ```powershell
   npm.cmd test
   npm.cmd start
   ```

6. Open <http://localhost:3000>. Press **Ctrl+C** in the terminal to stop the server.

## 4. Configure a Render web service

Do this only with the project owner's approval and access to the correct Render service.

1. Connect the GitHub account that has access to `joenegrillo/CampuSlot`.
2. Create or select a **Web Service** for that repository.
3. Configure:
   - Runtime: **Node**
   - Branch: `main` (or the branch approved by the owner)
   - Root directory: blank
   - Build command: `npm ci`
   - Start command: `npm start`
4. Add the environment variables in the next section before deploying.
5. If using a provider CA certificate, upload it as a Render secret file. The example path below is `/etc/secrets/ca.pem`; set `DB_SSL_CA` to the exact path Render shows.
6. Deploy and wait for Render to report **Live**. If startup fails, inspect the first database-related error in the Render logs without sharing credentials or full secret values.

## 5. Render environment variables

Set these privately in the Render service's **Environment** page. Use the values from the intended MySQL service; do not use `localhost` for a separately hosted database. You can set `DATABASE_URL` instead of the five individual `DB_*` fields; when both are set, `DATABASE_URL` takes precedence. Render supplies `PORT`, and the app binds to `0.0.0.0` (with a fallback port of `10000` if `PORT` is absent).

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | A new random secret of at least 32 characters. Keep it private and stable across restarts. |
| `DATABASE_URL` | Optional alternative to the `DB_*` fields: full MySQL connection URL from the provider, such as a `mysql://` URL. Keep it private. |
| `DB_HOST` | MySQL hostname from the provider; required only when `DATABASE_URL` is unset. |
| `DB_PORT` | MySQL port from the provider; used with individual `DB_*` settings. |
| `DB_NAME` | Existing database name created for CampuSlot. |
| `DB_USER` | MySQL username. |
| `DB_PASS` | MySQL password. |
| `DB_SSL_CA` | Optional path to the provider CA secret file, such as `/etc/secrets/ca.pem`. When configured, the app verifies the TLS certificate. |
| `APP_ORIGIN` | The deployed site's exact public origin, such as `https://your-service.onrender.com` (no trailing slash). |
| `TRUST_PROXY` | `1`, so secure session cookies work behind Render's proxy. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP provider settings. Required for password-based email verification. |

Render supplies `PORT` for the web process. Do not set it to the MySQL port.

Optional:

- Google sign-in needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`. The callback must be registered with Google and use the exact deployed URL ending in `/auth/google/callback`.
- To create an initial administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` temporarily. The password must be 12–72 bytes and the email must not already be in use. Remove both variables after the account is provisioned; startup does not reset an existing account's password.

No Firebase project, Firebase service-account file, or Firebase Hosting deployment is used by this application.

## 6. Deploy a code change

Before publishing a change:

1. Run `npm.cmd test`.
2. Review `git status` and stage only the intended files.
3. Use the project owner's approved branch and review process. Do not push directly to `main` unless authorized.
4. Wait for the Render deployment to finish, then check the public site and Render logs.

If Render is configured for automatic deploys from GitHub, pushing the approved branch triggers deployment. Do not run `firebase deploy`.

## Troubleshooting

| Problem | Check |
|---|---|
| `DB_HOST must be configured in production` | Set `DB_HOST` in Render's Environment settings and redeploy. |
| Cannot connect to MySQL | Verify the Aiven service is running and confirm `DATABASE_URL` or the individual `DB_*` settings, database name, credentials, and provider access rules. |
| TLS certificate verification fails | Confirm the CA secret file is attached and `DB_SSL_CA` exactly matches its path. Do not disable certificate verification. |
| Access denied or unknown database | Confirm the credentials and database name. The app does not create a database after an access-denied error. |
| Registration email does not arrive | Configure the SMTP variables; password-based registration requires email delivery. |
| No buildings or rooms appear | Check that the selected database has the expected schema, migrations, and approved data. A schema import alone may be empty. |
| Google sign-in fails | Check the OAuth client settings and exact callback URL. Google sign-in is optional and does not grant administrator access. |
| Uploaded images disappear after a restart | Render's local filesystem may be ephemeral. Use an approved persistent storage solution before relying on local uploads in production. |

Never delete or recreate a database to troubleshoot a connection. Do not share `.env`, passwords, session secrets, database exports, or private certificate files.
