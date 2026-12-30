# Production security workflows

The demo deployment remains isolated and requires no real account credentials.
Production uses its existing PostgreSQL database and persistent encryption key.

## Activation
Deploy the reviewed development changes to the production branch, check /healthz,
then set SECURITY_WORKFLOWS_ENABLED=true on the **real** Render service.
The public /api/auth/demo-accounts configuration must show realAccounts=true,
securityWorkflows=true, enabled=false and an empty demo account list. Keep
SELF_REGISTRATION_ENABLED=false. Do not change the database URL or encryption key.

The existing bootstrap administrator is Chief Security; that account must verify
email and complete two-step verification before accessing the workspace. If explicitly configured with CHIEF_EMAIL_OTP_ENABLED=true, the verified bootstrap Chief without authenticator enrollment receives a five-minute email code via Resend after password verification. This method is less resistant to mailbox compromise than an authenticator; existing authenticator accounts cannot fall back to email. The Chief can enroll a stronger authenticator later through My sessions. Chief creates
individual Security Officer, Reception Officer and Weighbridge Supervisor invitations
from Security team. Staff choose their own passwords through private one-use links.
No additional administrators can be invited in this mode. Existing legacy roles
do not get operational access; Chief may reassign them explicitly.

## Initial configuration
- Chief: add actual rooms and destination personnel (directory), security company
  contract, officer guard profiles and location assignments, gates and active shifts.
- Officer: check into assigned duty before registering arrivals or departures.
- Reception: receive gate handover, confirm destination, admit. Gate checks out.
- Weighbridge: receives trucks independently, records weigh-in/out, delivery,
  suspension and clearance; Chief authorizes suspension release.
- Ride-hailing: gate records personal/institutional ride, checks confirmation,
  allows actual entry or outside-gate pickup, then closes the movement.
- Retained vehicles: log location and condition; approve collector and verify their
  identity before release.
- Recurring visitors: Chief grants time-bounded access; each entry is a new record
  and still requires the appropriate destination handover.
- No demo names or credentials are seeded in real mode.

Smoke-test with approved test users on a separate test database before real
operational use. Do not disable the feature after real movements have started
without reconciling open holds and movements; it hides the operational registers.

### Visitor destinations without a directory entry

The Personnel & Rooms directory is recommended, not required for ordinary
gate-to-reception visitor registration. At the destination step, choose a
directory host and room or select **Enter destination manually**. For manual
entry, the department, room, office, or receiving point is required; the
person's name can be left blank if unknown. The actual selected gate establishes
the visit's location and the server still checks the officer's duty, location
access, identity, pass expiry, and restrictions. Reception must receive and
approve the handover before admission. Manual entries do not create personnel
records or queue SMS messages. Existing directory-based visits retain their
normal SMS behavior. Authorized recurring visitors still must use their approved
directory destination; dedicated movement workflows remain separate.

### Identification document validity at registration

The gate officer selects the actual document inspected. The same rules apply to the lead visitor, accompanying adults, ride-hailing and truck drivers, recurring profiles and authorized vehicle collectors. National ID and other documents have an optional expiry if printed; passport and driving licence require an actual, unexpired date; birth certificate and approved identification exception have no expiry input. The date is checked on the server against the Nairobi calendar date. Children's existing name, age and guardian workflow does not collect document numbers. The visitor pass expiry remains separate. Existing records remain unchanged; existing recurring profiles retain their registered document type for identity matching. Older watchlist restrictions recorded as Other document also match newly classified birth certificates and driving licences with the same document number, and vice versa, so officers may need to resolve a conservative match.
