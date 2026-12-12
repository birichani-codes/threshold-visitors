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

`workspace` retains the original snapshot format. Additive schema migrations create encrypted SMS configuration, an SMS outbox, and separate security events. Full-ID access logs cannot be overwritten through the workspace endpoint. Operational history remains a basic activity record, not a tamper-proof audit system. The current site audience is owner-only; separate staff roles and automated retention are future work.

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

## Relationship to Mini/B Operations

Threshold is the visitor reception and company vehicle application for the same organization as [Mini/B Operations](https://github.com/birichani-codes/minib-operations). Mini/B Operations covers department work, security cases and management reporting. This repository remains a separate application.

Future alignment can reuse the organization branding, department names, client/site terminology, staff access model and management report conventions. Neither application currently shares staff accounts, sessions or a live database with the other. Linking those records requires an explicit integration; matching names alone does not synchronize data.

This export includes source, sample fixtures and tests. It excludes live records, stored identification, location history, SMS provider credentials, encryption keys and session data.
