# Kreston Pedabo Bridge

A secure web platform for Prepared-By-Client (PBC) information requests. The firm issues a structured request list per engagement, clients upload against each item from any device, and the engagement team reviews, queries and tracks completion in real time. It replaces Excel PBC trackers and email back-and-forth.

The product is **Kreston Pedabo Bridge** (short form **Bridge**); the firm remains Kreston Pedabo. The product name is branding (`app_settings.brand.portal_name` / `product_short`) and is editable in Settings → General.

**Status: Phase 1 complete, plus 1.1 and the 1.2 engagement workspace, and the internal Dashboard (below).** See [Roadmap](#roadmap) for Phases 2 and 3.

## The Dashboard (system of record)

One login, two modules. **Dashboard** (`/dashboard`) is internal: allocation, proposals, engagement creation, teams, staff and leave. **Bridge** (`/engagements`, also reachable as `/bridge`) is the client document workspace. Engagements are created in the Dashboard and flow to Bridge. Migration `20261227000015_dashboard_core.sql` carries the rules; the database enforces all of them.

- **Three gates.** Account type (clients never reach the Dashboard), unit (staff see only their units; Super admins see all), then role. Existing staff were placed in Audit, the only unit switched on. New staff join automatically while one unit is on; after that an admin tags each person under **Staff & leave**.
- **New permission: Dashboard planning** (Settings > Access; on for Admins). It covers allocation, proposals, teams, staff levels, approvals and locking, within the admin's own units. People whose level is Partner or Manager can read the planning pages.
- **Fees never reach clients.** Clients can read their own engagement row, so fees, fee status, file and QC status, end date and comments live in `engagement_plans`, which only the team, the EQCR reviewer and planning leads can read.
- **Field by field editing** (Settings > Dashboard). Defaults: partner, manager, EQCR and lock are admin only; team and status from the team lead up; dates, fee, fee status and file status by anyone on the engagement.
- **Engagement rules.** The name is locked. A client cannot have two engagements of the same type and period. Rename, partner or manager transfer and delete go to an admin for approval (an admin's own apply at once). Delete hides the engagement from everyone but keeps the record. A completed engagement can be locked, after which nothing in it can change.
- **EQCR** must be independent: the reviewer cannot be on the engagement team.
- **Periods.** The register opens on the current half-year. Unfinished work rolls into the current quarter by itself and is marked *Rolled over*; its financial year does not change.
- **Job allocation** (`/dashboard/jobs`, migration `20261228000016_job_allocation.sql`). Each engagement gets the unit's activity template (30 audit activities to start with, editable under Settings > Jobs & reviews). The team lead, manager, partner or an admin ticks activities into scope and sets the owner, hours and days, which must fall inside the engagement dates. The owner logs actual hours and marks the activity complete.
- **Reviews** run team lead, manager, EQCR, partner, starting one level above whoever did the work. Only the person holding the level can approve or return. Returned work goes back to the level that returned it. A level nobody holds is recorded as skipped with the reason.
- **The clock** (`run_job_timeline()`, called by `/api/cron/dispatch`). At the notify time on an activity's last day it moves unfinished work to review. After the review window it reminds the reviewer and warns the next level. It never approves anything. It also warns the team about client documents two days before they are due and the working day after. Alerts go out on weekdays in working hours. The Netlify schedule is now every 30 minutes.
- **Notifications by role** (Settings > Jobs & reviews, and per engagement under Settings in Bridge). A review due to you is always sent, in the app and by e-mail.
- **Calendar** (`/dashboard/calendar`): a **Month** view and a **Timeline** view of all your engagements, meetings and events, and the same items in the Outlook feed, now including your activities and reviews.
- **Comments** (`engagement_comments`). An icon beside the status in the register, in the planning panel and in Bridge. Rest on it to read the latest, click to read all and add one. Firm only.
- **Phones.** `<Table cards>` turns rows into cards below 640px: give each cell a `label` and mark the `title` and `corner` cells. Fields are 16px on touch screens so iPhones do not zoom. `app/manifest.ts` lets people add the portal to the home screen.
- **Icon buttons** carry their name on hover and for screen readers: give a button `aria-label` or `title` and `components/hover-labels.tsx` does the rest.
- **Speed.** Menu clicks show the page outline at once (`loading.tsx`), pages load on hover, and a page seen in the last 20 seconds opens from memory (`staleTimes`). One call, `session_context()`, replaces six lookups per page. To test with network delay run the browser tests with `GATEWAY_LATENCY_MS=60`.
- **Activity list.** Settings, Jobs has "Download Excel" and "Upload reviewed list". An upload replaces the unit's list; a file with any error changes nothing.
- **Client register.** With `CLIENT_DIRECTORY_MODE=rest` the hourly job also syncs clients once a day. Use `off` until the register is connected: sync buttons are hidden and clients are added by hand. `mock` loads sample companies and is for demos only.

**Appearance.** The UI ships a calm, data-dense corporate theme with a light and a dark mode. The theme switch (light / dark / system) is in the top bar and defaults to following the operating system; the choice is stored in a `theme` cookie (so the server and a before-paint inline script agree and there is no flash) and mirrored to `localStorage`. All colours are CSS tokens in `app/globals.css` (`:root` for light, `.dark` for dark), so both themes stay in sync.

**Request list.** Every request row (team and client) shows the date the request was made ("Requested 12 Oct", from `issued_at`, else `created_at`) next to the due date. The client portal list has a search / section-filter / sort bar and status tabs **Outstanding · Submitted · Queried · Complete · All** — Outstanding is `requested` only; queried items live under their own Queried tab.

| | |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (Radix) |
| Backend | Supabase: Postgres, Row Level Security, Auth (password, magic link, TOTP MFA), Storage, Realtime |
| Documents | Phase 1: private Supabase Storage bucket. Phase 2: SharePoint via Microsoft Graph (same interface) |
| Client master data | Client database REST API behind an adapter (mock included) |

---

## Bridge tools

- **Scan with camera.** Next to every client submission upload. It finds the page, straightens it, removes shadows and saves one PDF. All processing happens in the browser. It needs HTTPS and camera permission; choosing a photo works without either.
- **Reference links.** The link icon on a received file copies `/d/<id>` for a working paper. It opens only for signed-in people who may already see that file.
- **Annotations.** `/documents/<id>` shows a PDF or image with highlights, pen marks, notes and reference tags. Marks sit on a separate layer, so the stored file never changes. Clients cannot read them. "Revert to original" hides them and "Restore" brings them back.
- **Checklist library.** `/admin/checklist/library` holds request lists by unit and industry, typed in or uploaded from Excel (`code`, `title`, `description`, `folder`, `file_class`, `critical`, `priority`). The new engagement form proposes the list that matches the client's industry.
- **Roll forward.** While a list is a draft or awaiting approval, accepted documents from an earlier engagement of the same client and unit can be linked in and marked received. Files are not copied and confidential (locked) requests are never offered. If either engagement moves to another client, the link is removed and the request reopens.
- **Counts.** Waived requests no longer count as outstanding or overdue on any screen or in client reminders.

## Contents

1. [What's in Phase 1](#whats-in-phase-1) (and [1.1](#whats-in-phase-11), [1.2](#whats-in-phase-12-engagement-workspace))
2. [Architecture](#architecture)
3. [Local setup](#local-setup)
4. [Deployment](#deployment)
5. [Connecting the client database API](#connecting-the-client-database-api)
6. [Administrator guide](#administrator-guide)
7. [Engagement team guide](#engagement-team-guide)
8. [Security model](#security-model)
9. [Testing](#testing)
10. [Project structure](#project-structure)
11. [Roadmap](#roadmap)

---

## What's in Phase 1

- **Auth & roles.** Email and password, magic link, invitations and password reset. Optional TOTP MFA, which can be required per user or firm-wide. Idle session timeout. Three interfaces: Administrator, Engagement team (lead, manager, member) and Client.
- **Clients.** Synced from the client database through an adapter (the source of truth). The mock adapter ships with 8 sample Nigerian companies. Admins can add fallback **manual** clients (shown with a compact **"M"** tag); client names are case-insensitively unique, and a manual client is **merged in place** the moment it appears in a sync (matched by name), so no duplicates build up.
- **Master checklist.** 78 standard items across 14 categories, mapped to engagement types (Statutory Audit, Tax, Advisory, Due Diligence). Includes a critical flag, description, default folder and file classification (permanent / current). Users with the Manage checklist permission can create, edit and deactivate items. CSV and Excel import/export. **Versioned:** every edit creates a revision. Live engagements are untouched and show a "master updated, pull changes" notice.
- **Engagement creation wizard.** Search a client → details auto-fill → choose type and period (defaults from the client's year end) → pick the lead and team → the proposed request list comes from the master checklist → create as a draft.
- **Request list (team).** Items are grouped by folder. You can search and filter by status, folder, assignee, critical or overdue. Bulk actions: assign, due date, priority, move folder, N/A, accept. You can add custom items, standard items and folders, and rename or delete folders. Issuing the list to the client notifies them.
- **Item workflow.** Requested → Submitted → Under review → Accepted, Queried or N/A. Reopen is supported. A query requires a note, which the client sees. Critical items can't be N/A; only the lead can waive them, with a mandatory reason. Every re-upload after a query creates a new file version, and earlier versions stay viewable. Full status history.
- **Client uploads.** Drag and drop, multiple files, mobile friendly. Files go straight to storage through a single-use signed upload. Type and size are validated in the browser and again in the database. Files are hashed with SHA-256. The client can add an optional note and submit.
- **Comments on every item.** Threaded, with @mentions of team members and an "internal only" toggle. Clients can never see or create internal comments. This is enforced in the database.
- **Notifications.** In-app bell with live updates for issued lists, uploads, queries, acceptances, comments and mentions.
- **Dashboards.** The engagement dashboard shows critical % prominently, % provided, % submitted, completion by folder, critical items outstanding, overdue items, items awaiting review and queried items. The client gets a simplified progress view. The staff home dashboard shows my engagements and items awaiting my review. Updates arrive live through Supabase Realtime.
- **Audit trail.** Every insert, update and delete on engagements, items, files, comments, decisions, team, client access, folders, the master checklist, users, clients and settings is written by trigger with the actor, IP and user agent. The log is append-only.
- **Acceptance gate (database layer).** The rules are already enforced in Postgres: you can't reach fieldwork without all critical items accepted or waived plus a recorded Go decision. The Acceptance Review screen is Phase 2.

## What's in Phase 1.1

- **Super Admin and Admins.** Super Admins appoint and remove Admins. At least one active Super Admin must always remain. Admins handle day-to-day work: users, clients, the checklist and settings. Both use the admin portal.
- **Staff access.** Admins add staff by email. Staff finish sign-up by setting a password from the invitation, or sign in with an emailed link. Staff see only the engagements they're assigned to.
- **Client groups.** Clients can be grouped, e.g. Adebayo Group with three entities. Groups come from the client database (`groupName`) or are set by hand under **Admin > Clients**. One client contact can be given access to several entities in the group. The client portal shows a group summary card plus each entity separately.
- **Preparer → reviewer approval.** The team builds the list from the template, edits it and sets critical items. It then goes through two steps:
  - A team member clicks **Submit for approval**, and the list becomes **Awaiting approval**.
  - The lead or a manager clicks **Approve & release to client**, or **Return with comments**.

  Clients never see Draft or Awaiting approval lists. Leads and managers can also approve a draft directly.
- **Firm documents.** On any item, the team can upload files for the client, such as a sample Excel template. They appear under "From the engagement team". Only the firm can upload them, and the client is notified.
- **Sample schedules.** Paste a sample from Excel into any item: up to 15 columns, headers taken from the first row, up to 1,000 lines per paste. Each line has:
  - A status: Outstanding, Provided, Received, Queried or N/A.
  - Its own comment thread and its own uploads.

  The client uploads per line, and the line becomes **Provided**. The team confirms it as **Received**, or **Queries** it with a note the client sees. You can filter and sort by status, make bulk changes, and use **Copy for Excel**. The request list shows "Samples x/y received".

## What's in Phase 1.2: engagement workspace

- **Vertical engagement list.** **Engagements** lists your engagements as collapsible client folders (client name and count), each engagement shown as e.g. *FY2025 · Statutory audit* with its stage and progress. Firm users only see engagements they are on or created, unless their role may see every engagement (enforced by RLS); those users get an **All engagements** switch. Staff with nothing visible see "You haven't been added to an engagement yet."
- **Engagement workspace.** Inside an engagement the page has a clear **← All engagements** link back to the list (team and client portal). Tabs, in order: **Requests · Dashboard · Additional documents · Calendar · Team · Attachments · Settings** (Settings for partners, the team lead and managers).
- **Clients see engagements before release.** Client users granted on an engagement see its shell straight away: name, code, type, period, team and client-visible calendar entries, labelled **Being prepared**. Folders, requests, files, comments and sample schedules stay hidden until the list is approved and released. When an engagement is created, every client user (contact with a portal account) of that client is granted access by default; the wizard shows them ticked and you can untick any.
- **Planned dates.** Planned start, documents due and report due are set in the wizard and editable under Settings. They appear in the header and on the calendar.
- **Additional documents.** Engagement-level documents that don't belong to one request (engagement letter, timetable, board papers, management accounts). Both the team and the client (once released) can upload; both sides see everything. The side (*From the firm* / *From the client*) is derived from the uploader's role. Uploaders can delete their own documents; the lead and managers can delete any. Deletion is soft (kept for the record and visible to the team). The other side is notified.
- **Calendar.** Month view with previous/next/today and an **Upcoming** agenda. It combines engagement dates (planned start, documents due, report due, period end), request due dates (grouped per day; click to open the requests) and events the team adds: deadline, regulatory filing, meeting, milestone, client request or other, colour-coded with a legend. Each event can be hidden from the client. Clients get a read-only view of released requests' due dates and client-visible events (also while the engagement is being prepared).
- **Team.** Two sections: **Engagement team** (name, job title, role shown as Engagement partner / Team lead / Manager / Team member, email, phone; add, remove and change roles, with independent **Change partner / Change manager / Change team lead** controls) and **Client team** (contacts with access: position, email, phone and portal status; invite, revoke and restore).
- **Attachments.** One page with everything the client has uploaded: request submissions (every version, latest flagged), sample-line support and client additional documents. Search, filter by folder and type, select, then **Download selected** or **Download all as ZIP**. The ZIP is laid out `{Folder}/{Request code} {Title}/v{n} {file}` (sample support under `Samples/L{line} {file}`) plus `Additional documents/{file}` and a `manifest.csv`. Clients see the same page for everything the firm has shared with them. ZIPs are capped at 500 MB.
- **Client portal.** The same tabs per engagement: Requests, a detailed **Dashboard** (per-folder bars, a "where you're behind" call-out, critical items still needed, overdue items), Additional documents, a read-only Calendar, Team and Attachments. The home page lists engagements vertically, grouped by entity, under the group summary card. Engagements being prepared show a message and only the Team and Calendar tabs.
- **Sample schedules: 50 columns, Excel/CSV upload.** The sample schedule tab is available on every request in every folder. Schedules take up to 50 columns (was 15) and 1,000 lines per paste. Besides pasting, you can **Upload Excel/CSV** (first worksheet of an `.xlsx`, or a `.csv`). The **New request** dialog has an optional **Sample schedule** section, so a request and its samples are created in one step.
- **Admin > Clients.** Click a client to open its detail panel: users (with position and portal status), engagements, **Add contact** and **New engagement** (opens the wizard with the client pre-selected).

## What's in Phase 1.3: hierarchy, seniority locking, multi-time reminders, client dedupe

Migration `20261109000010_roles_locking_client_merge.sql` carries all of the below; the database is the security boundary (RLS / SECURITY DEFINER), never only the UI.

- **Team hierarchy with single-holder roles.** The order is **Engagement partner → Manager → Team lead → Members**. An engagement has at most **one** partner, **one** manager and **one** team lead, and any number of members (DB-enforced with partial unique indexes). The Team tab has independent controls to change the **partner**, **manager** and **team lead** (pick a firm user already on the team, or add-and-assign), plus add/remove members. A parameterised `set_engagement_role()` moves a person into a role and **demotes the previous holder to a plain member** — never auto-promoting them into another senior role (fixing the old behaviour where changing the lead pushed the former lead up to manager). The team lead is mandatory (`engagements.lead_id`), so it can only be re-assigned; partner and manager can be cleared (the holder drops back to member).
- **Final-acceptance toggle.** The engagement-settings switch now reads **"Only the partner, manager or team lead can accept items"**. When **on**, only partner/manager/lead may accept or mark N/A; when **off**, **any team member** can. (Column name `lead_only_acceptance` is kept to avoid churn; only its meaning and labels changed.)
- **Seniority-based request locking.** Ranks: **partner (4) > manager (3) > lead (2) > member (1)**. Only a partner, manager or team lead may **lock** (a plain member cannot). `request_items.locked_by` records who locked it. A locked request may be **unlocked, re-assigned or re-locked** only by the locker, **anyone ranked strictly above the locker**, or a super admin — so a partner's lock yields to partner/super only, a manager's to partner/super, a lead's to manager/partner/super. **Visibility** of a locked request (and all its children — files, comments, sample schedule/lines, history, notifications, dashboards, calendar, downloads, e-mails, realtime) is limited to its assignees (firm and/or client), the locker, anyone ranked strictly above the locker, and super admins; a locked request assigned to a client contact is visible to that contact only. This is the agreed **seniority-override** reading of the rule: a senior always overrides a junior's lock, but an equal-ranked colleague who is not the locker cannot. (Items locked before this migration, with no `locked_by`, behave as a member-level lock: seniors and assignees see them, plain members do not.) The item UI shows the Lock control only to partner/manager/lead, shows Unlock/reassign only to those permitted, and shows a **"Locked — visible to assignees and seniors"** indicator.
- **Reminders at several times a day.** `client_reminder_times` / `team_reminder_times` (`time[]`) replace the single time as the source of truth (the legacy single columns are kept for back-compat but no longer fire). The notification settings UI offers selectable time toggles (08:00, 10:00, 12:00, 14:00, 16:00, 18:00 — plus any saved custom time) so a day can fire at several times. `reminder_is_due()` fires when "now" matches **any** chosen time; the `reminder_log` de-dup gains the matched time, so a day sends once per time, never twice for the same time. Frequency (daily / weekdays / weekly + weekday) is unchanged; firm-wide defaults and per-engagement overrides still apply.
- **Change an engagement's client/entity.** The engagement **Settings > General** card shows the mapped Client/entity with a control to switch it. `change_engagement_client()` updates `client_id`, recomputes `storage_root` for **future** uploads (existing files keep their paths), writes an audit row, and guards against a non-existent client. **Any team member** may do it.
- **Clients: sync-first, no duplicates, merge on sync.** Client names are now **case-insensitively unique** (`unique (lower(name))`); the manual-create action returns a friendly *"A client called X already exists."* A manually-created client shows a compact **"M"** tag (tooltip "Manual") instead of the word that used to overflow; synced clients show nothing (or "Synced" in the detail panel). On **sync**, incoming records match existing clients by `external_id` and, failing that, by case-insensitive **name** — so a manual client that later appears in the client database is **updated in place** (its `external_id` is set and `source` flips to `api`, the "M" tag disappears) with **no duplicate** created.
- **Calmer, corporate badges.** All status/priority/stage chips are now slightly rectangular tags (≈3 px radius, 11 px medium, tinted background + 1 px border) with an accessible palette in light and dark. **Critical** stays red; **Important** is a muted **ochre** (never yellow); **Urgent** is a **burnt orange** that reads as more severe than Important and distinct from Critical; **Pre-execution** moved off yellow to a muted **steel** tag. Low/Normal stay quiet neutrals.

## Access, team roles, request assignment and stages

- **Role permissions (Settings > Access).** A Super admin decides, for Admins and for Staff, who may manage **Users & access**, **Clients**, the **Master checklist**, **see every engagement** and **create engagements**. By default Admins can manage the Master checklist, **see every engagement** and create engagements (not Users or Clients); Staff can only create engagements. Super admins always have everything; Settings is Super admin only. The sidebar and every admin page follow the matrix, and the database enforces it (`has_app_permission()`).
- **Engagement visibility.** A firm user sees an engagement when they are on its team, created it, or may see every engagement. Super admins and Admins see every engagement by default (Staff do not). Being able to see an engagement without being on its team is read-only. Admins no longer manage engagements automatically.
- **Team roles.** Hierarchy **partner → manager → team lead → members**: at most one partner, one manager and one team lead, plus any number of members. The wizard asks for them (with job titles); the creator is not added automatically. Partners have the lead's powers (approve and release, waive critical items, complete with open items). Partner, manager and team lead are each changed independently from the Team tab by a partner, the lead, a manager or a Super admin, through `set_engagement_role()`; **the previous holder becomes a plain member** (never auto-promoted). The team lead is mandatory, so it is re-assigned rather than cleared; partner and manager can be cleared.
- **Assigning requests.** Optional, several people allowed, from the engagement team and/or the client users with access (**Assign to** in the request dialog and the request panel). Assignees get an *Assigned to you* notification and an **Assigned to me** filter (team list and client portal); rows show the assignees' initials.
- **Locked requests (seniority-based).** **Lock this request** is available only to the partner, manager or team lead (ranks partner 4 > manager 3 > lead 2 > member 1); `locked_by` records who locked it. A locked request is visible to its assignees (firm and/or client), the locker, anyone ranked **strictly above** the locker, and Super admins; on the client side only to its client assignees. A locked request with no client assignee is invisible to every client user. This covers its files, comments, sample schedule, history, notifications, dashboards, the calendar, attachments/ZIP downloads, e-mails and realtime updates. Only the locker, a strict senior or a Super admin may **unlock, re-assign or re-lock** it. On unlocked requests any team member changes the firm-side assignees and any client user with access changes the client-side ones. (See Phase 1.3 above for the full seniority-override rule and the pre-migration fallback.)
- **Request fields.** *Guidance for the client* is now **Description**; **Expected file types** is gone (the firm-wide allowed types still apply); priority is Low · Normal · Important · Urgent; **File: Permanent file / Current file** shows as a small tag on the rows.
- **Stages** (migration `20261230000018_stages_comments_speed.sql`). Pre-engagement (created, nothing sent to the client; waiting for approval is part of it), Pre-execution (request list with the client), Execution, Completed, then Archived. Suspended is a flag set in the Dashboard and shows in place of the stage. An engagement moves to Execution **by itself** once every critical item is accepted or waived and the planned start date has arrived; with no start date the critical items alone decide. One moved back by hand stays back. Clients and the partner, manager and team lead get one reminder about missing critical items, 10 days before the start date (Settings > Engagements; 0 switches it off). Completing needs every item accepted, waived or N/A; otherwise only a partner or the team lead can complete, with a recorded reason. Stage names are editable in **Settings > Engagements** and used everywhere.
- **Engagement types and codes (Settings > Engagements).** Add, rename, set the code prefix and (de)activate types. The engagement code format uses tokens `{PREFIX} {YYYY} {YY} {SEQ4}` (also `{SEQ3}`, `{SEQ5}`, `{SEQ6}`, `{SEQ}`); the default `{PREFIX}-{YYYY}-{SEQ4}` gives `SA-2026-0001`. Existing codes never change.

## Checklist, bulk staff upload and e-mail notifications

- **Settings area (Super admin only).** **Admin > Settings** has its own sub-navigation: **General** (branding, uploads, MFA, integrations), **Access**, **Engagements**, **Checklist** and **Notifications**. Non-super-admins get a 404, and the database only accepts settings changes from a Super admin.
- **Categories and default folders.** Managed lists (`master_categories`, `master_folders`). Add, rename, reorder and deactivate them under **Settings > Checklist** or from **Master checklist > Categories & folders**; the item editor's pickers also offer **+ New category** and **+ New folder**. The default folders include both **01 Permanent File** (always relevant, carried year to year) and **Current File** (relevant to the current year) out of the box, alongside the section folders. Renaming a folder carries the new name to the master items that use it without creating revisions. Anyone with the *Manage checklist* permission can do this (enforced by RLS with `has_app_permission('manage_checklist')`).
- **File classification.** Every item can be a **Permanent file** (always relevant, carried year to year: CAC certificate, MEMART, board composition…) or a **Current file** (needed for the current year: trial balance, bank statements, revenue samples…). It is copied into engagement items when they are added from the master checklist and refreshed when master changes are pulled. Filter and column in the master list; editable in the editor, export and import (`file_class`).
- **Description** replaces "Guidance for the client" in the master editor, list and import/export (the old `guidance` header is still accepted on import). **Expected file types** are gone from the editor and list: uploads are checked only against the firm-wide allowed types and size limit in Settings.
- **Priorities** are Low, Normal, **Important** (was High) and Urgent. Imports accept "High" as Important.
- **New standard categories** (Statutory Audit, some also Due Diligence): Tests of journals (`JNL`, folder *15 Journals*), Accounting estimates (`EST`, *16 Estimates*), Going concern assessment (`GCA`, *17 Going Concern*) and IT environment (`ITE`, *18 IT Environment*), 21 items in all. `supabase/seed.sql` upserts them by code, so re-running it brings existing databases up to date.
- **Bulk staff upload.** **Users & access > Bulk upload**: download the Excel template, fill in Full name, Email, Job title, Role (Staff, or Admin / Super admin when you are a Super admin) and optional Phone, upload the .xlsx or .csv (max 200 rows). Every row is checked first: missing or invalid email, duplicates in the file, existing firm users, client accounts or contacts, roles you can't assign. Then invitations go out exactly like single invites, followed by a summary of who was invited and who was skipped and why. Requires the *Manage users* permission; each upload is audit-logged.
- **E-mail notifications and reminders.** In-app notifications work as before; the dispatcher (`/api/cron/dispatch`, hourly) also e-mails them:
  - **Instant e-mails**: new request list released, queries, documents uploaded or submitted, items assigned to you, comments and @mentions. Several notifications for the same person are grouped into one e-mail.
  - **Reminder digests**: for clients, the outstanding items (requested or queried) **they can see**. Locked items assigned to others never appear (`can_user_view_request_item`). For the team, the client submissions awaiting review on their engagements. Released engagements only. Deactivated users and revoked client access are skipped. Each digest is sent at most once per engagement, person, Lagos day **and chosen time** (`reminder_log`), so a day with several reminder times fires once per time.
  - **Per engagement** (engagement **Settings** tab, editable by a partner, the team lead or a manager): client instant e-mails on/off; client reminders off / daily / weekdays / weekly (day) at **one or more times of day** (selectable time toggles), optionally only when something is outstanding; team instant e-mails on/off; team review reminders off / daily / weekdays / weekly at one or more times. Each chosen time fires once per day (de-duped per time in `reminder_log`). Times are Africa/Lagos. New engagements copy the firm-wide defaults from **Settings > Notifications**, where a Super admin can also send a test e-mail and run the dispatcher on demand.
  - Branded HTML (logo, `#0F77AD` / `#43BBC7`) plus plain-text versions (`lib/email/templates.ts`).

## Branding and progress colours

Kreston Pedabo logo (`public/kreston-pedabo-logo.png`) and colours from the logo: blue `#189CD8` and teal `#43BBC7`. Buttons and links use a deeper shade of the blue, `#0F77AD`, so white text on them stays readable (4.9:1 contrast). All of this is set under **Admin > Settings** and can be changed without a code change.

Progress bars and percentage figures everywhere (dashboards, folder bars, group summary, engagement lists) follow one rule (`lib/progress.ts`): **red below 30%**, **blue 30–69%** (in progress), **green 70% and above**. The blue mid-tone uses the info colour (`--info-bar`) so it reads as "under way" rather than "at risk", and all tones meet contrast on the track and on white. The legend (`<ProgressLegend>`) shows the same three bands.

## Architecture

```
Browser ──► Next.js (Vercel)
  │           ├─ proxy.ts            session refresh, idle timeout, sign-in redirect
  │           ├─ Server Components   read data with the USER's session (RLS applies)
  │           ├─ Server Actions      invitations, uploads (signed targets), client sync, imports
  │           ├─ /api/files/[id]     permission-checked download (RLS read → stream from storage)
  │           ├─ /api/documents/[id] same, for additional documents
  │           └─ /api/engagements/[id]/attachments  RLS read of the rows → ZIP streamed from storage
  │
  ├──► Supabase PostgREST (anon key + user JWT) — reads, RPC workflow functions
  ├──► Supabase Storage — single-use signed upload URL only (no direct bucket access)
  └──► Supabase Realtime — live list/dashboard/notification refresh

Postgres
  ├─ RLS on every table (clients only see their engagements; never drafts, internal comments, history or audit)
  ├─ Workflow = SECURITY DEFINER functions (submit_item, review_item, waive_item, begin_upload, …)
  │   that re-check permissions; status columns are not writable by any API role
  ├─ Triggers: profiles from auth.users, status history, audit log, master revisions, notifications
  └─ Views (security_invoker): v_engagement_progress, v_folder_progress, v_master_updates
```

Key design choices:

- **The database is the security boundary.** The UI hides buttons for convenience only. Every permission is enforced by RLS or inside a workflow function, so a user calling the API directly gets the same answer as the UI.
- **Integration layers.** `lib/integrations/client-directory` (mock/REST) and `lib/storage` (Supabase now, SharePoint in Phase 2) are interfaces. Swapping implementations doesn't touch pages or the database.
- **Storage paths** follow `PBC/{Client}/{EngagementCode}/{Folder}/{ItemCode}_{FileName}_v{n}.{ext}`. Additional documents go to `PBC/{Client}/{EngagementCode}/_Additional documents/{FIRM|CLIENT}_{FileName}.{ext}`. They're computed in the database from sanitised names, so the same layout carries over to SharePoint.

The full data model is in [`docs/design-proposal.md`](docs/design-proposal.md) and [`supabase/migrations`](supabase/migrations).

## Local setup

Prerequisites: Node.js 22+, Docker, and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npm install
supabase start                 # starts Postgres, Auth, Storage, Realtime, Studio, Inbucket
supabase db reset              # applies supabase/migrations + supabase/seed.sql
cp .env.example .env.local     # paste the API URL, anon key and service_role key printed by `supabase status`
npm run seed:demo              # demo users, client and an engagement with activity
npm run dev                    # http://localhost:3000
```

Demo accounts (password `DemoPass#2026`):

| Email | Role |
|---|---|
| super@demo.kp.test | Super Admin |
| admin@demo.kp.test | Administrator |
| lead@demo.kp.test | Engagement lead (Olumide Adeyemi) |
| manager@demo.kp.test | Manager (Ngozi Eze) |
| senior@demo.kp.test | Team member (Bayo Ogunleye) |
| cfo@demo.client.test | Client: Adebayo Group (Foods Plc, Agro Processing, Distribution). Sees the FY(this year) Foods audit as "Being prepared" |
| fc@demo.client.test | Client: Adebayo Foods Plc |

Emails sent locally (invitations, magic links) appear in Inbucket at http://localhost:54324.

## Deployment

**1. Supabase project**

1. Create a project. Choose the region closest to Lagos that your data policy allows (e.g. `eu-west-2` London). Supabase stores metadata only in Phase 1 and files too until SharePoint goes live, so confirm this against NDPA 2023 and firm IT policy.
2. Link and push the schema:
   ```bash
   supabase link --project-ref YOUR_REF
   supabase db push                       # applies migrations
   psql "$DATABASE_URL" -f supabase/seed.sql   # reference data + master checklist
   ```
3. **Auth settings.** Disable public sign-ups (invite only). Set the Site URL to your production URL and add `https://YOUR_DOMAIN/**` to redirect URLs. Set the minimum password length to 10. Enable TOTP MFA.
4. **Email templates.** Paste the three files in `supabase/templates/` into Auth > Email Templates (Invite, Magic Link, Reset Password). They link to `/auth/confirm` with a token hash, which server-side auth needs.
5. **Sign-in e-mails.** Send them from the firm's Outlook mailbox with the Send Email hook: see [docs/microsoft-365-email.md](docs/microsoft-365-email.md). Until then Supabase sends a few per hour itself. Do not use `smtp.office365.com` with a password, because Microsoft is retiring it.
6. **Realtime.** The migration adds the tables to the `supabase_realtime` publication. Confirm it under Database > Replication.
7. **Storage.** The migration creates the private `pbc-files` bucket. Set the bucket's file size limit to match the portal setting.

**2. Next.js app (Vercel recommended; any Node 22 host works)**

1. Import the repository and set every variable from `.env.example` (production values).
2. Set `NEXT_PUBLIC_SITE_URL` to the production URL.
3. Deploy. The app is fully dynamic, so no build-time data is needed.
4. Create the first administrator. Invite yourself via the Supabase dashboard (Auth > Users > Invite), then run:
   ```sql
   update public.profiles set app_role = 'super_admin' where email = 'you@krestonpedabo.com';
   ```
   After that, add users from **Users & access** in the portal.

**3. Notification e-mails and the scheduler**

1. E-mail provider: use `EMAIL_PROVIDER=microsoft` for the firm's Outlook mailbox ([docs/microsoft-365-email.md](docs/microsoft-365-email.md)). Alternatives: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `EMAIL_FROM` (an address on a domain verified in Resend, e.g. `Kreston Pedabo Bridge <pbc@krestonpedabo.com>`). Optional `EMAIL_REPLY_TO`. With `EMAIL_PROVIDER=log` (development) messages are written to the server log, and also sent over plain SMTP to `SMTP_URL` if set (e.g. `smtp://localhost:54325`, the local Supabase Inbucket, so they show at http://localhost:54324).
2. Set `CRON_SECRET` (e.g. `openssl rand -hex 32`) in the app's environment. `POST /api/cron/dispatch` with `Authorization: Bearer $CRON_SECRET` sends pending instant e-mails and the reminders due now. It returns a JSON summary.
3. Schedule it hourly with **one** of:
   - **Netlify**: `netlify/functions/dispatch.mts` is a scheduled function (`@hourly`). It uses the site `URL` (or `SITE_URL`) and the same `CRON_SECRET`. It runs on published deploys only.
   - **GitHub Actions**: `.github/workflows/dispatch.yml` (hourly at :05, plus a manual *Run workflow*). Add repository secrets `SITE_URL` and `CRON_SECRET`.
   - **Plain server cron (e.g. a MochaHost VPS / cPanel)**: `scripts/dispatch-cron.sh`. Set `SITE_URL` and `CRON_SECRET` and add an hourly crontab line, e.g. `5 * * * * SITE_URL=https://pbc.example CRON_SECRET=… /path/to/kp-pbc-portal/scripts/dispatch-cron.sh >> ~/logs/pbc-dispatch.log 2>&1`. It exits non-zero on failure so cron can alert you. (The script header has the full example.)
   - Any other cron: `curl -X POST "$SITE_URL/api/cron/dispatch" -H "Authorization: Bearer $CRON_SECRET"`.
4. Check it under **Settings > Notifications**: provider, scheduler secret, **Send me a test e-mail** and **Run the dispatcher now**.

Notifications that existed before the upgrade are never e-mailed, and notifications older than 48 hours are skipped, so switching e-mail on does not flood anyone. Instant e-mails go out on the next run (at most an hour later with an hourly schedule). A more frequent schedule is safe because reminders are idempotent.

**Backups.** Enable Point-in-Time Recovery on the Supabase project for production. The audit log and file metadata live in Postgres.

## Connecting the client database API

1. Set `CLIENT_DIRECTORY_MODE=rest`, `CLIENT_API_BASE_URL` and `CLIENT_API_KEY`. Adjust `CLIENT_API_AUTH_HEADER` and `CLIENT_API_AUTH_SCHEME` if the API uses e.g. `x-api-key`.
2. The adapter reads a JSON array, or `{ data | items | results | clients: [...] }`, with optional `next` or `page/totalPages` pagination. It recognises common field names (`name`, `rcNumber`/`rc_number`, `tin`, `yearEnd`, `contacts[]` …). For anything else, map fields with `CLIENT_API_FIELD_MAP`, e.g. `{"externalId":"clientCode","rcNumber":"cac.rc"}`.
3. In **Admin > Clients**, click **Test connection**, then **Sync from client database**. The sync upserts by external ID and never deletes portal data.
4. If the API needs something the adapter doesn't cover (OAuth, SOAP), implement `ClientDirectory` in `lib/integrations/client-directory/` and register it in `index.ts`.

## Administrator guide

- **Users & access.** Invite firm users one at a time or with **Bulk upload** (Excel/CSV template, up to 200 rows, checked before sending), as Firm staff or Administrator (only a Super Admin can create or change Administrators). Toggle **MFA required** per user, or use **Settings > Require MFA for all firm users**. Deactivating a user blocks sign-in immediately. Client users are invited from an engagement, and you can deactivate them here.
- **Clients.** Sync from the client database. Expand a client to see its contacts and which ones have portal accounts. Use a **manual client** (compact **"M"** tag) only while waiting for the client database — names must be unique, and the next sync merges a manual client in place (by name) once the directory has it, clearing the tag. To re-map an engagement to a different client, use the engagement's **Settings > General** Client/entity control (any team member; audit-logged).
- **Master checklist.** Filter by category, engagement type or file class (permanent / current). **New item** / **Edit** opens the full editor; each save creates a revision. To change many items at once, **Export > Excel**, edit, then **Import**. Rows are matched by `code`, new codes are added, and nothing is deleted. Set `is_active = no` to retire an item. Critical items form the pre-engagement stage on new engagements. Columns: `code, category_code, title, description, default_folder, file_class, is_critical, default_priority, engagement_types, sort_order, is_active`.
- **Settings (Super admin only).** General: firm and portal name, logo, brand colours (applied everywhere, including the sign-in page), maximum upload size, allowed file types, firm-wide MFA and integration status. Executable and script types can't be allowed. Checklist: categories and default folders. Notifications: firm-wide defaults for new engagements, e-mail status, test e-mail, run the dispatcher now.
- **Audit.** Every change is in `public.audit_log`. A viewer screen is planned for Phase 3; until then, query it in Supabase Studio:
  ```sql
  select occurred_at, actor_role, action, entity_type, before, after
  from audit_log where engagement_id = '…' order by occurred_at desc;
  ```

## Engagement team guide

1. **New engagement.** Pick the client, type, period, the **team lead** (required), partners, managers and team members (you are not added automatically), default due date and the planned dates (planned start, documents due, report due). The client's portal users are ticked for access; untick anyone who shouldn't see it. Then untick master items that don't apply. The engagement is created as a **Draft**, and ticked client users see it as **Being prepared** (team and key dates only). Admins can start the wizard for a client from **Admin > Clients > (client) > New engagement**.
2. **Tailor the list.** The template is a starting point. Use **New folder** at the top to create a main section (e.g. *12 Employee Costs*). Then use **+ Add request** on any folder to add requests under it. Each request has a **Description**, a **Critical item** switch, a due date, a priority, a file class, optional assignees (**Assign to**, firm and client people) and **Lock this request** for confidential requests. **Add & add another** keeps the dialog open for the same folder. **From template** adds standard master-checklist items into their usual folders. Rename or delete folders from the folder's **⋯** menu (a folder must be empty to delete it). Select items to bulk-assign (adds a team member), set due dates or priority, or move them between folders. Open any item to edit its description or delete it (only items without files can be deleted; otherwise mark them N/A).
3. **Invite more client users** from the **Team** tab (Client team). New contacts get an invitation email. Existing client users get a sign-in link.
4. **Submit for approval.** The preparer submits the list. A partner, the team lead or a manager reviews it, then either **Returns it with comments** or **Approves & releases** it to the client. Only after release can the client see the list and upload. The stage then moves to **Pre-execution**. When every critical item is accepted or waived, a partner, the lead or a manager clicks **Move to Execution** in the header; **Mark as Completed** follows the completion rule above.
   - Optional: attach firm documents (templates, sample lists) to items, and paste sample schedules from Excel. Do this before release so the client sees them straight away.
5. **Review.** Submitted items appear under **Awaiting review** and in the assignee's dashboard. Available actions:
   - **Start review** or **Accept.** By default any team member can accept; when the engagement's **"Only the partner, manager or team lead can accept items"** setting is on, only the partner, manager or team lead may accept or mark N/A.
   - **Query.** Your note goes to the client, and their re-upload becomes the next version.
   - **Not applicable.** Available for non-critical items only.
   - **Waive.** Partner or team lead, for critical items, with a mandatory reason.
6. **Comments.** Use **Internal only** for team discussion. @mention colleagues to notify them.
7. **Sample schedules.** On any request, open **Sample schedule** and paste from Excel or **Upload Excel/CSV** (up to 50 columns). You can also add one while creating the request: expand **Sample schedule (optional)** in the New request dialog.
8. **Calendar.** Add filings, meetings and deadlines with **Add event**. Untick **Visible to client** for internal reminders. Click an event to edit or delete it.
9. **Additional documents & Attachments.** Share engagement-level documents under **Additional documents**. Under **Attachments**, download everything the client has sent (or a selection) as one ZIP with a manifest.

## Security model

| Control | Implementation |
|---|---|
| Tenant isolation | RLS: clients read only engagements they were explicitly granted. Before release they see the shell only (`has_engagement_client_access()`: engagement, team, client-visible events); `can_view_engagement()` / `is_engagement_client()` (released only) guards every child table: folders, items, files, comments, samples, documents |
| Least privilege | `anon` has no table access. `authenticated` gets deliberate column-level grants. Status, waiver and version columns are writable only by workflow functions |
| Firm visibility & permissions | `is_engagement_member()` = on the team, creator, `view_all_engagements` or Super admin; `is_engagement_team()` (on the team) to work on it; `can_manage_engagement()` = partner / lead / manager; `is_engagement_lead()` = partner / lead; `set_engagement_role()` enforces one partner/manager/lead and demotes the prior holder to member; `can_accept_items()` = any member, or partner/manager/lead when the engagement is set to restrict acceptance. Admin areas use `has_app_permission()`; settings, engagement types, templates, reminder rules and the audit log `is_super_admin()` |
| Locked requests (seniority) | `team_rank()` (partner 4 > manager 3 > lead 2 > member 1); `can_user_view_request_item(user, item)` / `can_view_request_item(item)` grant a locked item to its assignees, the locker (`locked_by`), strict seniors and super admins, applied in the RLS of items, files, comments, sample schedules and lines, history, assignees and notifications; `user_can_modify_locked_item()` / `set_request_item_lock()` / `set_request_item_assignees()` gate lock/unlock/reassign the same way; every item workflow function re-checks visibility and `notify()` never notifies someone who can't see the item |
| Change client | `change_engagement_client()` (any team member): updates `client_id`, recomputes `storage_root` for future uploads, writes an audit row, rejects an unknown client |
| Client uniqueness | `unique (lower(name))` on `clients`; manual create rejects a duplicate name; sync merges a manual client into the directory record by `external_id` then case-insensitive name |
| Internal data | Internal comments, status history, acceptance decisions, the audit log and the master checklist are invisible to clients (RLS) |
| Roles can't be self-assigned | `app_role` comes from `app_metadata` (service role only) and is changed only through admin server actions |
| Files | Private bucket, no storage policies. Uploads use single-use signed URLs issued after `begin_upload()` validates type, size and permission. Completion is confirmed server-side (object exists, size matches). Downloads pass through `/api/files/[id]` after an RLS check, and storage URLs are never exposed |
| MFA & sessions | TOTP enforcement per user or firm-wide (AAL2 required when a factor exists). Idle timeout in `proxy.ts`. Absolute session lifetime set in Supabase |
| Audit | Trigger-based and append-only (update/delete raise), with actor, role, before/after, IP and user agent |
| Headers | HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer and permissions policy (`next.config.ts`) |

## Testing

```bash
npm run typecheck        # TypeScript
npm run build            # production build
npm run db:test          # migrations + seed + 320 RLS/workflow assertions on a throwaway Postgres 16
```

`supabase/tests/rls_workflow_test.sql` acts as every role and checks, among other things:

- A client can't see drafts, other clients' data, internal comments, history or the audit log.
- Direct status updates are rejected.
- File type and size limits are enforced.
- Versioning works.
- Acceptance rules hold: any member accepts by default; only partner/manager/lead when acceptance is restricted; waiver rules hold.
- The critical gate (Pre-execution → Execution) and the completion rule (open items need a partner or the lead and a reason) hold.
- Admins see no engagement unless on the team, the creator, or granted *see every engagement*; viewers are read-only; the matrix only changes as Super admin; creators are not added to the team.
- Single-holder hierarchy: at most one partner/manager/lead; changing any of them demotes the previous holder to a **plain member** (not manager) and keeps `lead_id` in sync; a member cannot lock; a lead-locked item is hidden from an unassigned member but visible to a manager/partner and the assignee; a manager cannot unlock a partner's lock.
- Locked requests: client assignee vs other client user vs unassigned team member vs manager / partner / Super admin, including files, comments, history, notifications and progress counts; reassignment rules on locked and unlocked requests.
- Engagement types and code formats (prefix, year tokens, no-year sequence, invalid formats fall back, existing codes unchanged).
- Master checklist revisions don't touch live engagements.
- The audit log is immutable.
- A client sees an unreleased engagement's shell, team and client-visible events, but zero folders or items; a revoked client sees nothing.
- Clients can't create, change or delete calendar events; staff outside the team can't see or add them.
- Additional documents: both sides upload (clients only after release), the side is set by the database, the uploader or a manager deletes, outsiders see nothing.
- Sample schedules accept 50 columns and reject 51.
- Categories and default folders: an admin with *Manage checklist* adds, renames, reorders and deactivates; without it (or as plain staff) nothing changes; codes are fixed; clients can't read folders; settings are Super-admin only.
- File class is copied into engagement items (creation, *From template*, pull); priorities are Low/Normal/Important/Urgent; an `.xlsx` uploads to an item whose legacy expected types say `pdf`.
- Notification settings: defaults copied (malformed defaults never block creation); only the lead/managers edit; clients and outsiders can't read them; the e-mail queue and reminder selection are service-role only.
- E-mail queue: locked items the client can't see, people removed from the team, deactivated users, old notifications and "instant off" are skipped; failures are retried up to 5 times.
- Reminders: schedule rules (daily / weekdays / weekly / time of day), **multiple times per day fire once per time**, de-duped per time+day, released engagements only, revoked clients excluded, locked items never listed, "only when outstanding".
- Clients: a duplicate name (case-insensitive) is rejected; a manual client merges into the directory record on sync (M tag gone, no duplicate).

Before handover, the app was also exercised end-to-end in a browser against PostgREST and GoTrue with RLS: scripted Playwright flows covering admin, lead and mobile client journeys, including the engagement workspace (vertical list, every tab, calendar events, document upload, ZIP downloads, "Being prepared" for clients, a 30-column sample schedule created with a new request).

## Project structure

```
app/
  (internal)/            staff interface: dashboard, engagements, admin/*, account, notifications
  portal/                client interface
  login, auth/*, mfa     authentication
  api/files/[id]         permission-checked downloads
  api/documents/[id]     additional-document downloads
  api/engagements/[id]/attachments   ZIP of one side's uploads + manifest.csv
  api/admin/checklist    CSV/XLSX export
  api/cron/dispatch      notification e-mails + reminder digests (CRON_SECRET)
components/
  ui/                    shadcn/ui primitives
  engagement/            engagement list/pane, request list, dashboard, documents, calendar, team, attachments, settings, realtime refresh
  items/                 item detail sheet, uploader, comment thread, item form, sample schedule + Excel/CSV input
  portal/                client request list
lib/
  actions/               server actions (uploads, invitations, admin, checklist import)
  integrations/client-directory/   ClientDirectory interface + mock + REST adapter + sync
  storage/               StorageProvider interface + Supabase provider (+ SharePoint stub)
  supabase/              browser, server and admin clients
  email/                 providers (Microsoft 365, Resend, SMTP, log), sign-in e-mail hook, branded templates, dispatcher
supabase/
  migrations/            schema, RLS, workflow functions, audit, views
  seed.sql               engagement types, categories, master checklist
  templates/             auth email templates
  tests/                 local Postgres test harness
scripts/seed-demo.mts    demo users and engagement
netlify/functions/       hourly scheduled function calling /api/cron/dispatch
.github/workflows/       GitHub Actions alternative scheduler
docs/design-proposal.md  confirmed schema and assumptions
```

## Roadmap

**Phase 2**

- **SharePoint storage.** `SharePointStorageProvider` using Microsoft Graph: app-only auth, `Sites.Selected`, resumable upload sessions and automatic folder creation. The Azure app registration guide ships with it. The upload UI already supports Graph upload sessions.
- **Acceptance Review screen.** Critical %, outstanding items, and Go/No-Go with a required note. The database functions and rules already exist: `record_acceptance_decision`, `transition_engagement`.
- **E-mail via Microsoft Graph** as a second provider in `lib/email/provider.ts`, and editable templates (`email_templates`). (Resend e-mails, reminders and digests shipped; see above.)

**Phase 3**

- Firm-wide dashboard with filters (client, lead, type, status, days in pre-engagement).
- Excel and PDF export of the engagement request list and status.
- Audit log viewer.
- File versioning polish: side-by-side versions. (Bulk ZIP download shipped in 1.2.)
