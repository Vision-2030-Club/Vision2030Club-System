# The Career Fair component (معرض التوظيف)

Part of the project handoff — start at [`HANDOFF.md`](../HANDOFF.md).

A project that runs a career fair attaches this component. Its first part is
**early registration**: one public page where a visitor chooses Companies or
Students and fills in that form. On the public pages it is called "The Career
Guidance Exhibition" in English (`careerFair.name`) and "معرض الإرشاد المهني" in Arabic, whatever the project is named.

**State:** club migration `0079`, written 2026-12-17 and **not yet applied**.
Until it is, the component cannot be attached and its public page says the
link is not valid.

## Setup, by a person

1. Apply club migration `0079` (`npm run db:push`, or paste it into the club
   project's SQL editor and add the `schema_migrations` row). It needs `0075`.
2. On the project's page (`?details=1`), attach **Career Fair**.
3. On its page, press **Open registration** and share the link or QR code.

## The forms

`/<locale>/career-fair/register/<project id>` shows the two choices. Each form
has its own address, `…/company` and `…/student`, so a link can go straight to
one of them. Every public page ends with the club's WhatsApp number and email
as links (`FairContact.tsx`, where they are changed).

| Form | Questions |
|---|---|
| Company | Organization name, contact person's name, their phone **or** email (one field), whether they are interested in sponsoring |
| Student | Name, university (a list, with Other), email, mobile |

The rules are in `src/lib/careerFair/validate.ts`. The form runs them to mark
the wrong fields, and the server action runs them again and decides:

- **People's names** are at least two words, letters only. A company's name
  may be one word.
- **Phones** are stored as E.164 (`+9665XXXXXXXX`). Saudi numbers are accepted
  however they are typed, Arabic digits included; a number from abroad needs
  its `+` or `00`. A student's Saudi number must be a mobile; a company may
  give a landline.
- **Emails** are stored in lower case. Besides the shape, the server asks DNS
  whether the domain exists (`emailDomain.ts`), which catches `gmail.con`. A
  lookup that fails or is slow lets the person through. Nothing proves the
  mailbox is theirs: no message is sent.
- The universities are the fair's own list, `src/lib/careerFair/universities.ts`,
  with their names in `careerFair.universities` in both catalogs. Adding one
  needs no migration; never rename or remove a key, registrations hold it.

Sending twice is one registration: a student's mobile and email are each
unique per fair, and a company is unique by name and contact. The person is
told they are already registered; what was stored first is kept.

## Who may do what

At `projects/<id>/career-fair`:

| Role | Who | May |
|---|---|---|
| `manager` | `projects.manage` over the project (its PMs, the Presidency, the Super Admin) | everything: open and close registration, Sync now |
| `hr` | every active member of the HR team, since `0080` | read everything: the counts, the link and QR code, both lists, the sheet's address |
| `member` | on the project (`app.is_on_project`), since `0080` | the counts, the link and QR code. No names or contact details, and not the sheet |

Only managers, the Presidency and HR see the registrations (the club's
decision, 2026-12-18). The database does not send a member the lists, so
nothing on the page hides them.

A member's project page opens straight into the Career Fair; "Project
details" leads back to the project's own page and its tasks.

The tables hold the public's personal data, so Row Level Security is on with
no policies, and only the `career_fair_*` functions touch them.
`career_fair_overview` answers by role (`app.career_fair_role`);
opening and closing stays `app.is_career_fair_manager`. The registering and
sheet functions are granted to the service role alone.

## The Google Sheet (0080)

One Google Sheet per project, **Students** and **Companies** tabs, a row per
registration (`src/lib/careerFair/sheet.ts`):

- Made in the Google account connected under **Admin → Google** — the IT
  team's — and remembered in `career_fair_settings.sheet_id` / `sheet_url`.
  The page names that account under the link.
- Made when a manager opens registration, or with the first registration, or
  by **Sync now**. A sheet deleted in Drive is made again.
- After each registration (`after()`, once the person has been answered) the
  app adds every row the sheet does not have yet, known by its Registration
  ID. Google being down never fails a registration, and a row it missed
  arrives with the next one. A row deleted by hand comes back the same way.
- **Sync now** rewrites both tabs from the database and clears anything typed
  in them by hand. Opening registration does not.
- One writer at a time: `career_fair_lock_sheet`, which lapses after five
  minutes. A registration waits two minutes for it, Sync now twenty seconds.
- Headers and universities are in English, like the club's other sheets.
- It holds the public's personal data, so link sharing is switched off on
  every rebuild: share it from the IT account with named people only.

## Setup for 0080, by a person

1. Apply club migration `0080` (it needs `0079`).
2. Make sure Admin → Google is connected with the IT team's account.
3. On the Career Fair page, press **Sync now** once: the sheet is made with
   every registration so far, and its link appears on the page.

## Not built yet

- Confirmation messages, and correcting or removing a registration.
- A rate limit on the forms, beyond the hidden field for bots.
- Everything after registration (booths, check-in, and so on).

## Things easy to break

- The CHECKs in `0079` accept only the normalised shapes. Change
  `validate.ts` and the database together.
- A later migration that changes `project_components_component_key_check` must
  start from `0079`'s list.
- A later migration that replaces `my_component_access()` must start from
  `0080`'s, or the Career Fair's HR and members lose their way in.
- Read the database and the sheet **inside** `withSheetLock`. Reading before
  it, then writing, wipes rows added in between.
- The sheet is written with the service role. `syncSheetAction` checks the
  caller is a manager itself; keep that check if the button moves.
