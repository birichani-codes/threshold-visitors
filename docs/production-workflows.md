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
access, identity, and restrictions. Reception must receive and
approve the handover before admission. Manual entries do not create personnel
records or queue SMS messages. Existing directory-based visits retain their
normal SMS behavior. Authorized recurring visitors still must use their approved
directory destination; dedicated movement workflows remain separate.

### Identification document validity at registration

The gate officer selects the actual document inspected. The same rules apply to the lead visitor, accompanying adults, ride-hailing and truck drivers, recurring profiles and authorized vehicle collectors. National ID and other documents have an optional expiry if printed; passport and driving licence require an actual, unexpired date; birth certificate and approved identification exception have no expiry input. The date is checked on the server against the Nairobi calendar date. Children's existing name, age and guardian workflow does not collect document numbers. Visitor passes are event-based and do not have a fixed expiry. Existing records remain unchanged; existing recurring profiles retain their registered document type for identity matching. Older watchlist restrictions recorded as Other document also match newly classified birth certificates and driving licences with the same document number, and vice versa, so officers may need to resolve a conservative match.

### Event-based visitor pass and departure

1. Gate registration records the arrival and sends the handover to reception. No predicted departure time is collected.
2. Reception receives the handover, confirms the destination, and admits the visitor. The pass becomes valid.
3. When the meeting ends and visitors return to reception, reception uses **Clear departure** to confirm the people leaving. The server records the officer, station assignment (if enforced), clearance time and optional remarks. Select individual members if a group separates; children and their recorded guardians must leave together.
4. A gate officer uses **Gate checkout** to confirm physical departure of only the cleared people. Occupancy, valid passes for remaining members, and emergency roll call are updated only on physical checkout. Chief Security can perform either authorized action if covering a station.
5. All open visits lasting 8 hours or crossing an EAT calendar date are flagged for in-app review on the dashboard and Chief Security duty summary. The alert does not expire the pass, cancel the visit or imply that anyone departed. Open arrivals, including cleared visitors, remain in shift handover and emergency roll call (waiting arrivals listed separately). Visitor PDF/CSV reports show reception clearance history and elapsed visit duration.
6. Historical pass expiry dates remain stored for audit compatibility, but are ignored. Existing admitted visits may be cleared at reception without reconstructing a historical handover. Identity document expiry, recurring visitor authorization dates and restrictions are unchanged.

### Same-gate exit and printing

A visitor with a recorded registration gate must physically leave via that gate, including separate group departures. Reception clearance records and displays the required return gate; printed visitor passes show it. The server rejects a different exit gate even for Chief Security, and checks a gate officer's active duty at the original gate. Historical records without a recorded registration gate retain the authorized actual-gate selection; historical departure records are not rewritten. Ride-hailing, weighbridge and retained vehicle workflows remain separate.

Chief Security and Reception can print the current or filtered visitor register, a selected visitor record, and an admitted visitor pass. Print uses the computer's print dialog (paper or Save as PDF). Printed registers show gate, visit times, reception clearances and actual gate departures, while excluding identification numbers, phone contacts and private notes.
