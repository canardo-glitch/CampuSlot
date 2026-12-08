# CampuSlot: GitHub, Railway MySQL, and Render Setup

This guide is for the current **CampuSlot room and laboratory reservation app** in this repository. It uses Node.js, Express, EJS, and MySQL. It does **not** use Firebase Authentication or Firebase Hosting.

## What each service does

| Service | Purpose |
|---|---|
| GitHub | Stores this application's source code. |
| Railway | Hosts the MySQL database. |
| Render | Can run the Node.js web service and deploy code from GitHub. |

Creating a new Railway database does not copy data from another database. Do not connect a test deployment to production data or modify a shared database without the project owner's approval.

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

## 2. Prepare Railway MySQL

For an existing live site, ask the owner which database it uses. Do not create a replacement and assume it contains the existing users, buildings, rooms, or reservations.

For a separate test database:

1. Create a MySQL service in Railway and wait until it is running.
2. If the CampuSlot app runs on Render, open the Railway MySQL service's **Settings → Networking** and enable a **TCP Proxy/Public Access**. Railway databases are private by default; Render cannot use Railway's private-network hostname.
3. Use Railway's `MYSQL_PUBLIC_URL` connection URL for clients outside Railway, including Render. Do not use the internal `MYSQL_URL` or internal hostname from Render. Keep the public URL private; Railway notes that TCP Proxy traffic may incur network-egress charges.
4. Confirm the database name in Railway's MySQL variables and that it matches the database at the end of `MYSQL_PUBLIC_URL`. The app initializes the base schema automatically if that database is empty or contains only `sessions`. To import manually instead, connect to that exact database and run [`database/schema.sql`](./database/schema.sql) after selecting it; the SQL file no longer switches to a hard-coded database name.
5. Apply the migrations in order when setting up the facilities represented by those migrations:
   - [`database/migrations/20261020_cea_ii_laboratories.sql`](./database/migrations/20261020_cea_ii_laboratories.sql)
   - [`database/migrations/20261020_remaining_drive_laboratories.sql`](./database/migrations/20261020_remaining_drive_laboratories.sql)
   - [`database/migrations/20261020_merge_citd_into_cea_ii.sql`](./database/migrations/20261020_merge_citd_into_cea_ii.sql)

A new schema is empty: it does not create user accounts or reservations, and any facility seed records are only those in the base schema and listed migrations. Do not rerun migrations against a shared database without checking with its owner.

See Railway's [MySQL guide](https://docs.railway.com/databases/mysql) and [TCP Proxy guide](https://docs.railway.com/networking/tcp-proxy) for the current dashboard steps.

## 3. Optional local run

Local development requires an authorized MySQL database. Registration also requires an SMTP provider to deliver email-verification codes.

1. Copy the example environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Set either `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS` in `.env`. The URL must use the `mysql://` or `mariadb://` scheme and takes precedence if both forms are present. If connecting to Railway from your computer, use its `MYSQL_PUBLIC_URL`, not the private internal URL.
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
5. If your MySQL provider requires a CA certificate, upload it as a Render secret file. The example path below is `/etc/secrets/ca.pem`; set `DB_SSL_CA` to the exact path Render shows.
6. Deploy and wait for Render to report **Live**. If startup fails, inspect the first database-related error in the Render logs without sharing credentials or full secret values.

## 5. Render environment variables

Set these privately in the Render service's **Environment** page. Copy Railway's `MYSQL_PUBLIC_URL` into Render's `DATABASE_URL`; do not use Railway's private `MYSQL_URL` or `localhost`. You can set `DATABASE_URL` instead of the five individual `DB_*` fields; when both are set, `DATABASE_URL` takes precedence. Render supplies `PORT`, and the app binds to `0.0.0.0` (with a fallback port of `10000` if `PORT` is absent).

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | A new random secret of at least 32 characters. Keep it private and stable across restarts. |
| `DATABASE_URL` | Railway's `MYSQL_PUBLIC_URL` connection string (`mysql://...`) from the Railway MySQL service's variables. Keep it private. |
| `DB_HOST` | Public TCP Proxy hostname from Railway; required only when `DATABASE_URL` is unset. |
| `DB_PORT` | Public TCP Proxy port from Railway; used with individual `DB_*` settings (not necessarily `3306`). |
| `DB_NAME` | Existing database name created for CampuSlot. |
| `DB_USER` | MySQL username. |
| `DB_PASS` | MySQL password. |
| `DB_SSL_CA` | Optional path to a provider CA secret file, such as `/etc/secrets/ca.pem`, if your MySQL provider requires it. When configured, the app verifies the TLS certificate. |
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
| `DB_HOST or DATABASE_URL must be configured in production` | Set `DATABASE_URL` or `DB_HOST` in Render's Environment settings and redeploy. |
| Cannot connect to MySQL from Render | Verify the Railway MySQL service is running, TCP Proxy/Public Access is enabled, and `DATABASE_URL` uses `MYSQL_PUBLIC_URL` (not private `MYSQL_URL`). |
| `Failed to open the referenced table 'users'` | Confirm `DATABASE_URL` targets the intended Railway database. The app now initializes an empty database or one containing only `sessions`; for a partial database, import `database/schema.sql` into the database selected by the URL. |
| TLS certificate verification fails | Confirm the CA secret file is attached and `DB_SSL_CA` exactly matches its path. Do not disable certificate verification. |
| Access denied or unknown database | Confirm the credentials and database name. The app does not create a database after an access-denied error. |
| Registration email does not arrive | Configure the SMTP variables; password-based registration requires email delivery. |
| No buildings or rooms appear | Check that the selected database has the expected schema, migrations, and approved data. A schema import alone may be empty. |
| Google sign-in fails | Check the OAuth client settings and exact callback URL. Google sign-in is optional and does not grant administrator access. |
| Uploaded images disappear after a restart | Render's local filesystem may be ephemeral. Use an approved persistent storage solution before relying on local uploads in production. |

Never delete or recreate a database to troubleshoot a connection. Do not share `.env`, passwords, session secrets, database exports, or private certificate files.
