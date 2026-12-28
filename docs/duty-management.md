# Duty management and PDF reporting

## Chief Security

Sign in using the verified Chief Security account. In **Security team**, invite
officers with the correct role and ensure their accounts are active. In
**Assignments**, set each officer's permitted location. For Security Officers,
also register the guard profile and active security company/contract for that
location. If the guards are employed directly, register the institution and its
applicable coverage dates.

Open **Duty management → Schedule duty**. Select the officer, their location,
gate (Security Officers only), shift type and start/end in EAT. The system
validates location, officer status, guard coverage and overlapping assignments.
The existing gate roster remains authoritative; Chief can schedule or cancel
upcoming assignments and end open attendance with an audit reason.

The duty dashboard shows active duty, late arrivals, missing check-ins, overdue
checkouts, reports awaiting review, pending handovers, open incidents, and
operational attention items. Filter by role, date range and status. Open
**Shift reports** to review a submitted report and record acknowledgement remarks.
Incidents can be reviewed and updated in the same workspace.

## Security Officer, Reception Officer and Weighbridge Supervisor

1. Sign in to the individual's verified account and open **My duty**. Assignment
   and handover notifications appear in the application; an open workspace checks
   for updates every 30 seconds. No email/SMS notification is sent by this feature.
2. Acknowledge the assignment.
3. Select **Report for duty** within 30 minutes before the shift begins, or
   during it. The actual time is recorded by the server; reporting over 15
   minutes after the scheduled start is flagged as late.
4. Perform the role's existing tasks: gate screening / movements, reception
   approvals and admissions, or weighbridge receiving and cargo clearance.
5. Report incidents as needed, including outside a shift in an emergency.
6. Hand over pending work to a rostered incoming officer at the same station.
   The incoming officer acknowledges the handover after reporting for duty.
7. Select **Leave duty**, then **Submit shift report** with work completed,
   exceptions and outstanding items. Actual attendance and available
   role-specific recorded activity are included automatically; Chief receives
   the report for review.

Officers see their own assignments, reports, incidents, and relevant handovers.
The server enforces role and location permissions. Chief can see all duty records.
Activity totals count recorded actions during the actual attendance interval,
not manually entered totals.

## Activating station requirements

Gate duty rules remain active. For reception and weighbridge, the separate
**Duty requirements** switches are initially off, preserving existing access
while schedules are set up. After the relevant accounts are active and the
locations/shifts are configured, Chief can enable each requirement. When
enabled, corresponding station operations require checked-in duty at that
location. Chief oversight remains available; incident reporting remains
available for emergencies.

Existing data and sessions are preserved. Duty data is additive in the
existing persistent operational store; no separate database, secret, or
schema migration is required. Demo testing does not create real shifts or
change real staff accounts. Existing gate duties are included in the roster.

## Reports

Use **Export PDF / CSV** on duty rosters, individual and consolidated shift
reports, handovers, incidents, visitor reports, security desk registers,
goods, fleet, movement reports and operational summaries. Downloads use
the page's selected records and relevant filters. PDF files are landscape,
paginated, contain selectable text and repeat identifiers on wide tables.
CSV remains available for spreadsheet analysis. Only records already
authorized to the signed-in account are used in the export. Common Latin
accents and punctuation are supported; other characters are represented by
their Unicode codepoint labels in PDFs rather than silently removed.

Test in an isolated development demo before changing the live Render service.

## Station labels and workspace presentation

The internal location key `main` is now displayed as **Facility**, not
“Main reception”. It contains the three independent gates and the separate
reception and weighbridge functions. The migration renames only the old
generated location label; gate IDs, officer assignments, existing visitor
records, and historical audit text are unchanged.

On-duty Security Officers see their actual gate in the workspace header,
and visitor/vehicle gate fields default to that gate. Without active gate
duty, the UI asks the officer to choose rather than silently selecting
Gate A; operational authorization is still checked by the server.
The Chief sees all gates. Gate lists omit the redundant default facility
suffix while retaining other facility names to distinguish separate sites.

All pages use a common workspace theme, grouped role-filtered navigation,
clear role and station labels, compact status indicators and tables, and
responsive forms. Printable passes and downloadable PDF/CSV reports remain
available. No staff accounts or permissions are changed by the redesign.

## Reusable shifts and roster planning

1. **Assignments → Security companies**: register either an external contracted
   provider (real start and end dates) or an in-house security department
   (coverage start, optional end). Earlier company records remain contracted.
   **Guards** links each active gate officer's own login to the provider,
   staff number and location. Chief Security is not a gate guard.
2. **Duty management → Shift templates**: define approved start/end times and
   role, e.g. Gate Day, Gate Night, Reception Day or Weighbridge Night. Times
   are EAT, and an end earlier than the start ends the following day.
   Templates are reusable; no template or duty is automatically created.
   Editing a template does not modify previously published assignments.
3. **Plan roster**: select a template, officer, permitted location, gate (for
   Security Officers), first/last date (maximum 31 days), and working weekdays.
   Optionally record the other weekdays as rest days. Review the preview
   before publishing. Every date must pass role, location, contract, rest-day
   and overlap checks; a failed date leaves the entire batch unchanged.
   Repeat for other officers/templates or stations. A single manual
   assignment can still be scheduled.
4. **Rest days**: record a specific day separately, or use the bulk roster.
   Rest days exclude new shift starts on that EAT calendar date; overnight
   shifts can finish on the rest morning. They are not a calculation of
   statutory rest breaks or payroll. Chief can remove a rest record with a
   reason; the earlier record is retained for audit.
5. Use **Assign replacement** on an unreported, unfinished assignment.
   Choose a different active officer with the same role, location and required
   coverage. The original assignment becomes cancelled with a reason;
   the new officer receives a separate assignment for the original scheduled
   period (or the remaining period if already underway). The original
   record and replacement link are kept. Pending unified handovers are
   redirected and the original recipient preserved in Chief's audit.
   Resolve any pending legacy gate handover first. For a checked-in
   officer, use End duty with a reason, then schedule separate relief.
6. **Duty roster** and **Attendance** support Today, This week, This month,
   and custom date filters; the attendance summary reports assignments,
   reported/late/completed/missed/cancelled duties, open attendance and
   elapsed completed hours. Both attendance and rest records export to
   PDF or CSV. Clock-in and clock-out still use actual server-recorded times
   under each officer's account, not a GPS or biometric presence check.

The additive fields share the existing operational store and revision check,
with no new database, migration, or environment variable. Existing contracts,
shifts, reports, and accounts remain in place. The server serializes duty
writes with other operational writes. Live providers, roster templates and
assigned personnel must be configured using actual institution details.
