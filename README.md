# Threshold — visitor management and security operations

Threshold manages visitors, gates A/B/C, vehicles, accompanying adults/children, duty shifts, security incidents, goods, watchlists, temporary cover, fleet and operational summaries. This update replaces the production demo login with individual verified staff accounts. The Chief Security account is configured as **birichani.solomon@gmail.com**. There is no shared initial password.

## Demo / presentation setup

Run a self-contained demo with:

```sh
npm ci
npm run build
DEPLOYMENT_PROFILE=demo npm start
```

On Windows PowerShell, use `$env:DEPLOYMENT_PROFILE = "demo"; npm start`.
Open the local address printed by the server (default http://127.0.0.1:5173).
The isolated demo has exactly four login roles:

- **Chief Security** — James Mwangi (chief@minib.example): highest authority,
  registers officers in Staff access, creates guard profiles, assigns locations
  and shifts, manages permissions, reviews watchlist, incidents and reports.
- **Security Officer** — David Otieno (security@minib.example): screens and
  registers visitors at the assigned gate, sends handovers and checks visitors out.
- **Reception Officer** — Grace Wanjiku (reception@minib.example): receives gate
  handovers, contacts the intended person, records instructions, admits approved
  visitors and prints passes. Reception cannot register arrivals or check out.
- **Weighbridge Supervisor** — Samuel Kiptoo (weighbridge@minib.example): receives
  trucks directly from the gate, records weighing and cargo handling, issues
  clearance, and can suspend a truck. Chief Security alone releases suspensions.

Select a role to fill its shared demo login. Public staff self-registration is
disabled; Chief Security creates accounts with an initial password. No separate
administrator, supervisor, management, host or fleet role is exposed in the
isolated demo; the personnel directory remains a destination/contact list and
vehicle movements are handled by Security. Real-account permissions are unchanged.

The full visitor journey is **Gate registration → Awaiting reception → Received →
Confirmed/Approved → Admitted → Departure at the gate**. Waiting/declined
instructions do not permit admission. Every handover records its gate, sender,
receiver and timestamps, and the reception queue refreshes every 30 seconds.
Chief Security can supervise the entire workflow. David and James start at
GATE A on an eight-hour demo shift; schedule replacement shifts at A, B or C as
needed. Newly registered security officers need a guard profile and checked-in
shift before registering visitors.


### Security movement registers (isolated demo)

Gate security starts each record. Choose the appropriate register from the dashboard
or navigation rather than sending every arrival to reception.

| Register | Process |
| --- | --- |
| Ride-hailing | Register driver, occupants, provider, passenger/recipient, booking category, destination, purpose and gate access. Verify booking at gate/reception, authorize outside-only or inside movement, then record the result and physical departure. Institutional trips additionally record travel/finance authorization, payment responsibility, estimated/actual fare and receipt reference. |
| Weighbridge | Register truck, trailer, driver and named occupants, delivery/dispatch documentation, declared quantity and receiver. Supervisor receives directly (no reception record), weighs in, inspects, starts and confirms cargo handling, weighs out, clears, then gate records exit. Rejected deliveries can proceed to weigh-out without handling. Gross/tare/net are calculated only from loaded/empty readings; otherwise record the weight difference, not a false net cargo weight. Chief reviews quantity discrepancies. |
| Retained vehicles | Create custody record for parked private/contracted car or truck, including the original visit / ride / truck when known. Gate registers collector and verified authorization reference; Chief authorizes or revokes collection; gate re-inspects the exact authorized person's document and records vehicle exit and condition. Retained truck/ride records close together at collection. A suspended truck must first be released by Chief. Broken-down retained trucks can receive an explicit, audited Chief recovery exception to weighing. Company-owned vehicles continue to use the separate fleet register. |
| Recurring visitors | Chief creates a reusable identity-verified profile, category, approved purpose, allowed location, receiving station and expiry. Gate registers each new visit/ride/truck via the profile; document, purpose and destination must match, and a new movement is recorded. Suspended, expired or future profiles do not authorize entry. Reception visits still need handover/admission. |

Movement reports are available to Chief Security with date and registration-gate
filters, current statuses, ride costs, provider and movement breakdowns, and PDF / CSV
export. Evening/overnight counts use 18:00–06:00 EAT for demonstration only.
The existing visitor summary remains distinct from the movement report (occupants
and vehicles can overlap across linked records). Photo evidence is optional and
encrypted; full document numbers are never included in movement snapshots or CSV.
A recurring profile stores only a keyed identity fingerprint and masked ID.

These registers are manual records, **not** live Uber bookings, payments, GPS feeds,
connected scales or external owner-verification services. Weight readings, the
transport authority and collection authorization are confirmed by logged-in staff.
Use only fictional demonstration information; the isolated store resets on restart.


For a hosted demo, use a **separate Render service** connected to the
`development` branch for review, Node 24, build `npm ci --omit=dev && npm run build`,
start `npm start` and health check `/healthz`. Explicitly set
`DEPLOYMENT_PROFILE=demo`. Do not attach the live database, a disk containing real
records, or email provider credentials. The service rejects these settings in
demo mode. HTTPS is still required on Render.

- Demo storage is isolated in memory and resets on every server restart.
- Use sample information only, never real visitor identity documents or photos.
- SMS notifications are preview only; provider settings and actual sending are
  blocked. Account recovery is an internal demonstration, with no email sent.
- Known shared demo credentials are intentionally **not** suitable for real data.
  Restrict distribution of a hosted demo link while presenting.
- The Summary page includes this-month-to-date and previous-month presets,
  a calculated operational briefing, CSV and downloadable PDF exports. Current
  workload counters describe the time of generation, not historical month-end.
  The briefing is rule-based and makes no external AI call.

Do not switch a live service to demo mode. The default profile is real, and
production still requires a durable database, encryption key, verified account
setup and HTTPS. Changing the active branch or Render profile is a separate
deployment decision.

## Unified duty management

See [Duty management and PDF reporting](docs/duty-management.md) for the
Chief Security control panel, officer attendance, handovers, reports, and
implementation safeguards.

## Production setup

The code is prepared; live activation requires your database and email-service credentials. Nothing here provisions a paid database, buys a domain, configures a sender or sends a real message automatically.

1. Back up existing records and retain the **same `DATA_ENCRYPTION_KEY`**. Changing that key without a migration makes encrypted visitor IDs, photos and authenticator secrets unreadable.
2. Choose persistent storage: an existing PostgreSQL database (`DATABASE_URL`, recommended), or an attached persistent disk (`PERSISTENT_SQLITE=true`, `DATABASE_PATH=/var/data/threshold.sqlite`). A free Render service can connect to an external persistent database, but it must not keep real accounts in its ephemeral filesystem. The Node server refuses production startup with ephemeral SQLite. Database/disk providers may charge; none are created automatically.
3. Configure a [Resend](https://resend.com) account and verified sending address/domain. Set `RESEND_API_KEY` and `AUTH_EMAIL_FROM`, such as `Threshold <accounts@your-domain.example>`. `birichani.solomon@gmail.com` is the administrator's **recipient/login** address, not an SMTP password or necessarily the sender. Resend test senders may deliver only to your own verified recipient; staff invitations require an appropriate verified sender and provider access.
4. Set `DEPLOYMENT_PROFILE=real`, `BOOTSTRAP_ADMIN_EMAIL=birichani.solomon@gmail.com`, `AUTH_MODE=real`, `DEMO_MODE=false`, `SELF_REGISTRATION_ENABLED=false`, the persistent database settings, and the existing `DATA_ENCRYPTION_KEY` in Render Environment. Render's `RENDER_EXTERNAL_URL` supplies the origin; use `APP_ORIGIN=https://your-domain` for a custom domain. A production origin must use HTTPS.
5. Build with `npm ci --omit=dev && npm run build`, start with `npm start`, Node 24.x, health `/healthz`. Existing Render services should update their build command when adding the PostgreSQL dependency. `render.yaml` contains placeholders, not credentials.
6. Open Threshold → **First administrator setup**. Request the email for the configured address. Open the private setup link and choose a password (14–128 characters). The link expires after 30 minutes and works once.
7. Sign in. Set up an authenticator app using the private key displayed in your five-minute setup session. Enter the six-digit code and save the eight one-time recovery codes. Only then does an administrator session gain workspace access. Authenticator setup is manual; no secret is sent to an external QR-code service.
8. Add real rooms/personnel as needed, then use **Staff accounts → Invite staff**. Invitations go directly to each person's email and expire after 24 hours. Invitees choose their own passwords; administrators never receive their password or reset link. Active host accounts must be linked to active personnel.

New real-mode databases start with an empty visitor/personnel register. Existing operational records are preserved, including legacy sample-labelled records; no visitor, personnel or fleet data is silently erased. Demo users are suspended and blocked from real sessions, and the migration revokes old sessions/reset links. Historical demo references are documentation/testing fixtures and are not production logins. Hosted Node deployments default to real mode even if an old environment still says DEMO_MODE=true; only the explicit isolated demo profile enables a hosted demo.

## Permissions

| Account | Access |
|---|---|
| Super Administrator | First verified administrator; manages staff and may appoint other administrators. Must use MFA. |
| Administrator | Operational administration and ordinary staff management; cannot appoint/manage other administrators or the Super Administrator. Must use MFA. |
| Security supervisor | Existing supervisor, duty, incident, gate and location-scoped controls. |
| Security officer | Existing assigned guard/shift and gate actions; removed-from-duty and contract/shift checks remain enforced. |
| Reception officer | Existing reception/arrival/departure work permitted by role and location. |
| Host / employee | Only the linked host's authorized visitor information and responses. |
| Fleet officer | Existing fleet permissions. |
| Auditor / Management | Existing read-only management role with its current sensitive-data restrictions. |

Staff cannot choose or approve their own role. Suspension, role/location changes and password resets revoke relevant sessions as documented in the existing operational controls. Temporary cover remains an attributed, expiring grant to another person's own account; no password sharing is required. It does not grant a temporary user permanent administrator authority or let them re-delegate privileges.

Default onboarding is invitation-only. If you deliberately set `SELF_REGISTRATION_ENABLED=true`, applicants can request access, but must verify their email and receive administrator approval. Public registration always creates a pending Host account; submitted administrator flags/roles cannot grant privileges. Configure the host/personnel link or assign the proper operational role before activation.

## Account recovery and sessions

**Forgot password** requests a 30-minute single-use email link. The response avoids disclosing account eligibility. Provider failures are recorded; an accepted request is not proof of inbox delivery. Completing a password reset signs out old sessions and invalidates other account links, but **does not remove MFA**. Administrators can request a recovery email for staff; no bearer reset URL is returned to the administrator.

Administrators require a second verification step. The configured bootstrap Chief without an enrolled authenticator can use password plus five-minute, single-use email OTP when CHIEF_EMAIL_OTP_ENABLED=true is explicitly set. OTPs are HMAC-protected, rate-limited and sent exclusively to the verified Chief email via Resend. This is less resistant to mailbox compromise than an authenticator; an already-enrolled authenticator cannot be bypassed by email. Other administrators require an authenticator. Other staff can enable one through **My sessions → Enable two-factor authentication**, after confirming their password. Enrollment revokes old sessions. Codes use the standard six-digit, 30-second TOTP format with a one-step time window and replay protection. Challenges expire in five minutes and stop after five failed attempts. Authenticator secrets are encrypted using the existing encryption key; recovery codes are hashed and work once. Save recovery codes privately. Replace them through **My sessions → Replace recovery codes**, using your password and a fresh authenticator/recovery code; replacement invalidates every old code. If all MFA credentials are lost, there is deliberately no public email-only MFA bypass. An operator must follow a verified administrative recovery procedure with the server/database owner.

**My sessions** lists your active sessions and lets you sign out other devices. Session cookies are HttpOnly, SameSite=Strict, Secure on HTTPS and expire after eight hours. Every real request checks current account status, verification and MFA requirements. Pre-authentication challenges cannot read operational records. Account changes and recovery/security events enter the existing system audit log without tokens, passwords or MFA secrets.

Real passwords use salted PBKDF2-SHA256 with 600,000 iterations; previously stored real password hashes are upgraded after a successful verified login. Legacy demo-mode fixtures remain solely for local regression coverage. Signup, login, email and verification attempts are throttled. Auth tokens are stored as hashes, scoped to purpose/user and expire. Link completion uses a transactional claim so simultaneous attempts cannot redeem the same link twice. Expired authentication state is cleaned on subsequent requests.

## Persistent storage and migration

PostgreSQL is accessed through the established `pg` library. Parameterized queries and dedicated transactional connections preserve existing conditional writes; the adapter handles existing SQLite-style placeholders and arrival JSON guards. PostgreSQL migrations preserve gate IDs and apply once under a migration lock. TLS certificate verification is on by default. Use `PGSSL_CA` for a private CA. Only if your provider's **trusted internal** connection requires plaintext may you explicitly set `PGSSL_MODE=disable`; do not disable TLS for an internet database. SQLite/D1 migration compatibility is retained for existing installations.

To import an existing SQLite backup into a **new, empty** PostgreSQL database:

- Stop writes on the old deployment and make an offline backup, including the encryption key in your separate secure secret store.
- Make the backup available to the maintenance process, set `DATABASE_URL` and the same `DATA_ENCRYPTION_KEY`, and set `MIGRATION_SOURCE_STOPPED=true`.
- Run `npm run storage:import -- /absolute/path/backup.sqlite`.
- The importer refuses nonempty targets and copies records in a transaction. It preserves password hashes and encrypted operational data, suspends demo accounts, creates missing real-account verification metadata and deliberately omits old sessions/reset links/challenges. No email is sent by the import.
- Validate the imported records and complete email/account setup before switching traffic. Do not remove the original backup until you have verified the result. The app does not automatically copy an ephemeral Render database into PostgreSQL.

An attached persistent SQLite disk is an alternative, with one app instance and regular backups. `PERSISTENT_SQLITE=true` is an operator confirmation; the application cannot independently prove that an arbitrary path is a provider-mounted durable disk. The persistent path must be absolute and outside the project checkout.

## Development and validation

```sh
npm ci
npm run build
npm run validate
npm run check
npm test
npm run dev
```

Local real-mode preview can use `.local/preview.sqlite`, which is explicitly refused for production. Use DEPLOYMENT_PROFILE=demo for an isolated memory-only presentation. Legacy local AUTH_MODE=demo / DEMO_MODE=true also selects isolated demo unless DEPLOYMENT_PROFILE overrides it. Neither legacy flag enables a hosted demo by itself. No real email is sent by automated tests: provider responses are mocked. Test coverage includes previous visitor/gate/fleet workflows, real bootstrap, verification, invitations, MFA, recovery, suspension, role boundaries, session revocation, token replay, email failure, SQLite serialization and PostgreSQL-engine compatibility through the embedded PGlite development dependency. A live external PostgreSQL connection, live email delivery and real-device authenticator/browser setup still require deployment verification.

## Files

- `worker/real-auth.js`: verified accounts, email links, MFA, sessions and staff administration.
- `ui/features/real-auth.js`: private setup, invitations, recovery and account-security interface.
- `drizzle/0010_real_accounts.sql`: additive auth metadata, token/session tables and demo session retirement.
- `scripts/storage.mjs`: durable PostgreSQL / persistent SQLite adapter and migration handling.
- `scripts/import-sqlite.mjs`: explicit empty-target maintenance importer.
- `.env.example`: placeholder settings only. Keep all actual credentials out of GitHub.
- `docs/operations-legacy-reference.md`: earlier operational feature reference; the account/deployment instructions in this README supersede its historical demo notes.

SMS remains the existing separate Africa's Talking integration; this change adds account emails, not live SMS onboarding.
