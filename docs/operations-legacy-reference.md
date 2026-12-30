> Historical reference only: the production visitor workflow now uses event-based passes and reception clearance. See production-workflows.md for current rules.
# Threshold private workspace

Visitor reception app hosted as an owner-private Site, protected by ChatGPT sign-in. The existing audience is preserved.

## Current features

- Room and personnel lookup; registration, host response, admission and departure.
- National ID, passport and other document capture, with documented exceptions.
- Full document numbers encrypted with AES-256-GCM. API snapshots and CSV exports contain only masks. Full-ID access requires a reason and creates a separate server-side event.
- Optional document expiry; mandatory visitor pass expiry, default eight hours and maximum 24 hours from registration. Expired open visits remain on the register and block admission. Extensions require a reason.
- On-foot, car, motorcycle and other-vehicle arrivals; plates required for vehicles.
- Africa’s Talking integration, secure settings, sandbox/live modes, automatic notifications for new arrivals, explicit manual sends, status/error tracking and controlled retries.
- Unknown send results are never retried automatically; accepted messages cannot be resent. At most three explicit attempts with a one-minute cooldown. Sample visits and expired/closed visits cannot send notifications.

## SMS setup

Open **SMS activity → SMS settings** in the private app. Enter the Africa’s Talking environment, application username, API key, and sender ID. Sandbox uses username `sandbox`; a live sender ID must already be approved. Switching environments requires the matching key. Host phones can use Kenyan 07/01 numbers or international format; the provider receives normalized E.164 numbers.

API keys are encrypted before D1 storage and never returned to the browser. Saving settings does not send any historical messages. New arrivals auto-send only when configured, enabled, and the host has a valid number. Manual sends show a confirmation, including whether live charges apply.

No real credentials are included in source or tests. The production `DATA_ENCRYPTION_KEY` is a secret configured through hosting tools. Do not replace it without a data re-encryption plan: existing identity numbers and provider keys need the original key to decrypt.

## Delivery results

Immediate provider code 101 is shown as **Accepted**, never Delivered. A private Sites access gate prevents Africa’s Talking from reaching an unauthenticated delivery callback at this site. Automatic handset delivery receipts need a separately deployed public callback service; that service is not part of this release. Check the provider dashboard for final delivery results. No API key or site bypass token is placed in callback URLs.

SMS text contains visitor name, room, host and visit reference. It excludes document number, vehicle plate and visit purpose. No ID image, biometric check or government database verification is implemented.

## Data and compatibility

Existing records remain readable and do not acquire invented IDs or document expiry dates. New registrations use a dedicated server endpoint; directory and visit-status edits preserve existing encrypted identity and original destination. Visit creation and outbox insertion are one D1 transaction. Server-generated admission/departure times replace client timestamps.

`workspace` retains the original snapshot format. Additive schema migrations create encrypted SMS configuration, an SMS outbox, and separate security events. Full-ID access logs cannot be overwritten through the workspace endpoint. Operational history remains a basic activity record, not a tamper-proof audit system. The current site audience is owner-only; automated retention remains future work; staff roles are described below.

## Development

Node 24, no third-party dependencies.

```
npm run build
npm test
npm run dev -- --port 4173 --host 127.0.0.1
```

The local adapter uses ignored `.local/preview.sqlite` and a local-only key. Tests use in-memory SQLite and stub all provider sends. The build embeds the UI and modular server helpers into one Worker module.

## Reception usability update

- Registration is a three-step form: Visitor, Identification, Destination & pass. Each step validates before continuing. Back navigation and failed saves preserve the current in-memory form; ID numbers are not saved into browser storage. Closing the form clears its entered values.
- A per-form request reference makes a retry after an uncertain registration response reuse the saved visit and SMS record, rather than creating duplicates.
- The visitor table offers quick checkout and pass preview for admitted visitors. `POST /api/visits/:id/checkout` records departure on the server and is safe to repeat without adding another departure event.
- The reception register refreshes every 30 seconds while visible. Open forms, active searches, and printing pause refresh. Responses older than the current revision cannot replace newer client data. Expiry re-renders on refresh; expiry never checks someone out.
- `GET /api/visits/:id/pass` returns an explicit print-safe set of fields. Only admitted visitors with an unexpired pass can print a valid badge. The browser rechecks validity immediately before printing. Identification numbers, phone contacts, vehicle plates, and visit purposes never appear on the badge.
- Passes use the browser print dialog, which also offers Save as PDF where supported. A printed pass is a physical reference, not an access-control token or a government identity document.
- Settings is now a main navigation item. SMS activity and provider configuration are under Settings; existing `#sms` links remain supported. Integrations do not need to be configured for the reception workflows.

The automated tests cover server checkout, registration retry safety, pass privacy/expiry, and refresh behavior. Browser print rendering should be checked with the intended printer/paper settings.

## Company vehicles and tracking

Company vehicles have a separate durable register with unique normalized plates, departments, authorized drivers, operating condition, optional odometer readings and a confirmed initial gate position. Search by plate without re-registering a visitor. Company plates cannot open visitor records.

Departures require a vehicle recorded inside and available, an active authorized driver, destination, purpose, authorizing person and expected return within 30 days. A driver or vehicle cannot have two open trips. Returns record the actual driver and server time; odometers cannot go backwards. Out-of-authorization returning drivers require a note. Vehicles initially outside or unknown can record arrival without inventing a prior trip. Historical trips preserve departure names and plates. Trip CSV export, overdue filters and gate history are available. Revision checks prevent concurrent gates overwriting changes; departure and return retries are idempotent.

GPS device/provider integration is pending provider details. Open trips support manual location reports and optional phone sharing. Sharing is off by default and requires an explicit travelling-in-vehicle consent checkbox, Start and browser location permission. It stops on hiding/closing/leaving the page and must be restarted. Browsers may limit updates; the phone does not prove vehicle location. Only accounts already authorized for this private workspace can use the sharing page; this update does not grant driver access.

Coordinates, accuracy and report notes are encrypted at rest with the existing data key. Reports retain source, capture time, receipt time and submitting identity. Phone updates are at most once per 30 seconds. Recent phone updates are distinguished from last reported positions and manual reports. Trip trails show up to 120 reported points; connecting lines do not establish the actual road route. Location never closes a trip or changes gate position. External maps open only after an explicit coordinate-sharing link is clicked. No hardware GPS connection, background tracking, geofence alerts or fleet SMS alerts are enabled. Overdue alerts appear in the register while the app refreshes.

## Staff login, registration and roles

The app now requires a staff session in addition to the existing ChatGPT gate on Sites. On Render, the standalone Node adapter supplies a deployment scope and the same staff login/permission checks apply; request headers cannot substitute for a staff session. Registration requests collect name, email, phone, department and job title. Every request starts pending with no workspace access. Only an administrator assigns a role and activates it. Hosts must be linked to active personnel before approval. Account suspension and role changes revoke all sessions; an administrator cannot remove their own access.

Expand **Demo accounts & permissions** on the sign-in page and select an account. All seven use `Threshold@Demo2026!`:

| Email | Role | Access |
| --- | --- | --- |
| admin@minib.example | Administrator | All workflows, staff access, directory and SMS configuration |
| supervisor@minib.example | Security supervisor | Reception, fleet, exceptions, pass extensions, full-ID access and security events |
| security@minib.example | Security officer | Visitor registration, gate movements, recorded host responses and SMS sends |
| reception@minib.example | Reception officer | Visitor registration, gate movements, recorded host responses and SMS sends |
| host@minib.example | Host / employee | Only visitors addressed to Jane Mwangi (personnel p1); approve/decline requests |
| fleet@minib.example | Fleet officer | Vehicles, drivers, movements and reported locations; no visitor records |
| management@minib.example | Management | Read-only visitor/fleet reporting; no identification numbers or visitor phones |

Full-ID viewing and identification exceptions require an administrator or security supervisor. Full-ID viewing requires a reason and creates a separate security event. Personnel/room edits and SMS credential configuration require an administrator. Server checks apply to direct API requests independently of visible menus. Mutations stamp the authenticated staff email; clients cannot rewrite gate times or audit attribution.

Passwords use individually salted PBKDF2-SHA256 at 100,000 iterations. Sessions expire after eight hours; only random-token hashes are stored. Cookies are HttpOnly and SameSite=Strict, with Secure on HTTPS. Five failed login attempts throttle the email for 15 minutes. Logout revokes the current session and clears the visible workspace.

**Password recovery:** the user submits a request; an administrator verifies the account owner and issues a reset link under Staff access. Links expire after 30 minutes, work once and revoke all sessions on use. Email delivery is not integrated; the UI never claims an email was sent. Share links only through an approved channel. MFA and email ownership verification are not implemented.

Demo accounts are intentional shared test identities. Use sample data while `DEMO_MODE=true` (the default). To prepare for real staff: register and approve a real administrator, then set `DEMO_MODE=false`. That hides the demo chooser and prevents all demo accounts and their existing sessions from authenticating; it does not reset or erase their records. The fixtures seed missing accounts only and never overwrite existing passwords or access changes. Mini/B Operations still has a separate staff database and sessions.

## Render setup

Use Node 24, build `npm run build`, start `npm start`, health path `/healthz`, and the Free instance for the prototype. The included `render.yaml` uses those settings. The former `npm run dev -- --host 0.0.0.0 --port $PORT` command also starts the authenticated adapter now, but `npm start` avoids rebuilding at startup.

Add `DATA_ENCRYPTION_KEY` as a fixed 64-character hexadecimal secret in Render. Generate it once on your computer with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep the same key across restarts. Do not commit it. If moving an existing database, retain its original key rather than generating another; this release does not migrate the hosted Sites database to Render. `RENDER_EXTERNAL_URL` supplies the trusted HTTPS origin; set `APP_ORIGIN` for a custom domain. The service binds to `0.0.0.0` and `$PORT`. Render/production startup fails if the key is missing rather than silently generating one. Local development retains its existing local key and database.

`DATABASE_PATH` defaults to `.local/preview.sqlite`. Free Render files can be replaced on restart/deployment, resetting accounts and records. Durable records require a paid persistent disk (or a future external database adapter); no paid resources are provisioned. Use a single process/instance for the SQLite adapter. Existing Sites data, encryption and audience are retained on Sites.

## Relationship to Mini/B Operations

Threshold serves the same organization as [Mini/B Operations](https://github.com/birichani-codes/minib-operations), using Mini/B branding and a compatible staff role approach. Threshold handles visitors, hosts, identification and vehicle movements; Operations handles department work, security cases and management reports. They retain separate staff accounts, sessions and databases. Live directory synchronization and shared sign-in are not implemented.

### Visitor counts and purpose
New registrations require **Number of visitors** (a whole number from 1 to 1000, including the named visitor or group lead) and **Purpose of visit**: Official, Personal or Other. Other requires a description of up to 500 characters. The server saves canonical purpose fields and protects them and the original headcount from later workspace edits.

A group shares one host, purpose, admission, pass expiry and checkout. The identification record belongs to the named visitor; use separate registrations for individual identification or separate departures. Dashboard and occupancy totals sum people rather than visit records. Visit details, tables, printable passes and CSV exports display the count. Older records count as one named person each; their original purpose text is retained without assigning a category.

### Security duty, restrictions, deliveries and evidence

New navigation: **Security desk**, **Deliveries**, **Watchlist**, and **Administration** (administrators / supervisors). All seven existing demo logins remain available. A new additive migration `0008_security_operations.sql` retains reception, staff, fleet and encryption data. Existing records belong to Main reception until locations are assigned; existing records are not retroactively stamped with invented guards or shifts.

Setup order: sign in as administrator; add locations/gates and contracted security companies with contract dates; register/approve each guard's individual security or supervisor login under Staff access; add their guard profile and staff number; assign locations; schedule day/night/custom shifts; have guards check in. Overnight shifts include full dates, last at most 24 hours and cannot overlap for a guard. Reporting opens 30 minutes before a shift and late attendance is flagged after 15 minutes. The dashboard shows actual checked-in guards, employers, shifts, missing attendance and outstanding handovers. Alerts appear in-app while refreshed; no new SMS, push or email delivery is enabled.

Removing a guard from duty ends open attendance, removes future/current assignments and flags replacement cover. A supervisor can assign a replacement to an unfinished shift. Removal preserves the login and history; suspend the account in Staff access when all account access must end. Non-admin supervisors cannot change their own duty status. Guards must have an active profile, a current contractor contract and checked-in attendance before gate actions. Reception/admin accounts can operate without a guard profile; their own identity and any current on-duty team are recorded explicitly. Initial setup does not require an invented guard attendance record.

Handover snapshots capture waiting/inside visitors, open vehicle trips, unresolved incidents and unreleased deliveries. Notes may include keys, equipment and pending approvals. Only the named incoming guard can acknowledge, using their own account. Submitted snapshots and acknowledgement history remain preserved.

Administrators manage permanent staff roles and location assignments. Temporary operational cover lasts at most seven days, grants one selected operational role at one assigned location, and records grantor, replacement, period and reason. Only permanent administrators can grant acting supervisor authority; acting authority cannot be delegated onward. Revocation and expiry take effect on subsequent server requests. Acting staff use their own logins; no password sharing or silent impersonation is implemented. Administrator replacement uses the permanent Staff access role workflow. Location assignments revoke existing sessions. Assigned locations limit visits, rooms/personnel, fleet, photos and security operations; permanent administrators retain global administration.

Watchlist records support people and plates, Alert / Approval required / Blocked levels, effective/review-expiry dates, instructions, restricted evidence and reasoned revocation. Person document numbers are encrypted and matched using a keyed HMAC; a name-only record can only alert for verification. Active matches are checked during visitor registration/admission and company vehicle gate movements. Non-alert matches require a supervisor's explicit approval for **each** restriction plus an override reason. Successful matches and denied attempts are logged under Activity. These checks support staff gate decisions; they do not operate physical barriers or verify government databases.

Vehicle/plate/condition photos can be attached to company vehicles or visitor records; evidence photos also attach to incidents and deliveries. The browser resizes JPEG/PNG/WebP images and converts them to JPEG; the server checks the declared file signature, limits stored images to 400 KB each and 20 per record, encrypts payloads and restricts retrieval by location and role. Fleet accounts see company vehicle photos only. Images retain uploader, timestamp and caption; they are not publicly served. Prototype photos use encrypted database storage, not a separate object storage subscription.

Goods offloading starts with an admitted visitor/driver and records supplier, delivery note, receiving personnel and declared item quantities/units. The workflow is **Awaiting inspection → Inspected → Offloading → Received → Released**, with a rejection route before unloading. Supervisors inspect/authorize or reject, guards/reception record unloading and receipt, and supervisors authorize release. Inspection records load/seal condition; unloading records bay and times; receipt records actual quantities and an attested receiving person's name. Quantity shortages require a reason and supervisor resolution before release. Receiver name is a physical acknowledgement recorded by the logged-in officer, not an electronic signature. Unreleased consignments block linked driver checkout and company vehicle gate movements. Record-history transitions cannot be rewritten or skipped.

Incidents link to the visitor/vehicle, location, gate, duty record and severity. Supervisors investigate, close or refer using a Mini/B Operations case reference; CSV referral packets support transfer. **No automatic cross-app case creation or data synchronization is claimed.** Emergency visitor roll call totals people including groups, shows their last recorded destination, and exports CSV. Confirm against a physical headcount; it is not live positioning or a complete employee roll call. Shift, handover, incident, delivery and activity CSV exports are available. Audit attribution and operational state checks are enforced by the server, with optimistic revision checks; audit storage is not an external tamper-proof ledger.

Render commands remain `npm run build` and `npm start` with Node 24 and the existing persistent `DATA_ENCRYPTION_KEY`. Migration applies on startup. Free Render filesystem resets can still reset database contents and photos; no paid disk or other resource has been provisioned.

### Gate A / B / C and arrival uploads

Main reception starts with **GATE A**, **GATE B** and **GATE C**. Migration `0009_gate_stations.sql` renames the old default Main gate to GATE A using its original `main-gate` id and adds B/C without deleting custom gates or changing historical shift/visit references. Existing assignments stay linked; schedule guards at each of the new stations before guard operation there. Gates at other locations remain under administrator control.

People on foot, cars, motorbikes, bicycles and other motor vehicles are supported. Motorbikes require a number plate; bicycles and pedestrians do not. Legacy Motorcycle input is accepted as Motorbike for new records; older records remain unchanged. Gate and arrival-type filters are available in visitor history. Dashboard station totals count people including groups. Exports and details retain the registration, admission and actual departure gates separately. Staff can admit/check out a visitor at a different gate at the same location, subject to their duty assignment and existing permission checks. This does not infer a person's live location.

The registration form accepts an optional arrival photo of the person, vehicle, motorbike or bicycle, with an explicit notice acknowledgement. Do not upload identification-document scans through this field. JPEG/PNG/WebP photos are resized client-side and validated/encrypted on the server; visit, photo and SMS outbox save in one transaction. Invalid or unacknowledged photos create no partial visit. Retrying the same registration request does not duplicate the photo. The existing photo gallery supports further photos after registration. Gate roles, watchlist checks, privacy access and goods-release restrictions remain enforced.

Update a local installation by stopping the server, replacing the source folders and adding the new migration, keeping the existing `.local` folder and encryption key. Run `node scripts/build.mjs`, `npm test` (73 tests), then `npm start`. Open **http://127.0.0.1:5173**. Startup applies the additive migration automatically; do not delete the database or regenerate its key.


### Camera capture and reception summaries

Arrival registration and record photo galleries offer **Open camera**, a live preview, **Take photo**, retake and remove controls alongside image upload. Camera use starts only on an explicit click, requests video without audio, and stops all tracks after capture, when the dialog closes, on navigation or when the page is hidden. A late permission response is discarded after closure. Captured drafts stay in memory until submitted or discarded. Browser camera access needs HTTPS or the trusted local address http://127.0.0.1:5173 and permission; unsupported or denied access leaves file upload available. Confirm camera behavior on the intended phone or laptop before operational use; automated tests mock device APIs rather than a physical camera. Arrival photos still require the notice acknowledgement and use the same validation, encryption and access restrictions as uploads.

**Summary** is available to administrators, supervisors, security, reception and management within their assigned locations. Select an inclusive date range (at most 366 days), location and gate; press Update summary. Dates use East Africa time. Period activity includes people registered/admitted/departed, arrival types, company departures/returns, goods registration/offloading/release and incident reporting/closure. Gates are recorded independently for entry and exit. Current occupancy, guards on duty and pending deliveries/incidents/handovers are explicitly shown as current values, never historical closing balances. Historical records without a gate remain in a separate unrecorded bucket.

Export summary downloads CSV; Print / Save PDF uses the browser print dialog. Summaries include generation time and selected scope, with group totals counted as people. Click Update summary for a fresh snapshot. Summary data excludes identification numbers and visit names; the permitted duty roster lists on-duty guards. This release passes 73 automated tests, including role/location restrictions, date boundaries, camera cleanup and permission-denied upload fallback.


### Individual adults and children (latest update)

Every new arrival has an adult lead (18 or older), plus a named roster of accompanying people. This works for cars, motorbikes, bicycles, other vehicles and pedestrians. Add person in the Visitor step adds an Adult or Child row. The total is read-only and calculated from the named lead plus roster; the review and server verify the same count. Adults require their own inspected National ID, passport or other document. A supervisor/admin may record a reasoned identification exception. Each child's name and approximate age in completed years (0–17, including 0 for infants) are linked to the lead or another adult in this arrival. Child ID documents are not collected here. No birth date is required. The lead must be an adult; unaccompanied-child workflows are not implemented.

Companion IDs are encrypted with the existing key and masked in reception views; full retrieval requires admin/supervisor authority and a logged reason. Host/management snapshots omit companions' identification fields. Names, age categories and approximate child ages remain operational records. Registration/admission restriction checks cover companions as well as the lead and plate. Notification text contains the adult lead and group size, excluding child names and companions' IDs. Roster identity, guardian and original headcount fields cannot be rewritten through workspace updates.

At checkout select the actual departing people and gate. A child and their recorded accompanying adult must leave together. Other adults may leave individually. Each person's departure time, gate and acting staff are saved; the arrival remains Inside until everyone has left. No re-entry is inferred: create a new arrival. Existing unreleased-goods holds still block checkout of a linked arrival. Guardian reassignment after registration is not implemented. Printed passes enumerate only the remaining people; a departed lead is no longer the displayed pass holder.

Dashboard occupancy, gate departure counts, emergency roll call, handover counts, current-register CSV, and date/gate summaries account for partial departures. Summary adds adults/children registered and currently inside, keeping older records unclassified. Registration totals always retain the original group size. Historical period summaries count individual departure events on their actual dates and gates, rather than repeating the group at its final exit. Existing older groups remain intact and check out together; do not invent their missing names or ages.

Local update: back up the project; stop the server; copy ui, worker, scripts, tests, drizzle and README.md into the existing clone; keep .local, its database and key, .git and .gitignore. Run node scripts/build.mjs, npm test and npm start with Node 24. Open http://127.0.0.1:5173 and refresh. No new schema migration is required for the JSON roster fields; retain all existing migrations. 83 automated tests pass, including group privacy, age validation, restrictions, partial exits and cross-day summary counts. The browser preview was unavailable for this update, so verify the new form on the intended device before operational use.

