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

The project's managers (`projects.manage`) read the registrations and open or
close them, at `projects/<id>/career-fair`. Nobody else has a role yet. The
tables hold the public's personal data, so Row Level Security is on with no
policies, and only the `career_fair_*` functions touch them. The registering
functions are granted to the service role alone.

## Not built yet

- Confirmation messages, exporting the lists, and correcting or removing a
  registration.
- A rate limit on the forms, beyond the hidden field for bots.
- Everything after registration (booths, check-in, and so on).

## Things easy to break

- The CHECKs in `0079` accept only the normalised shapes. Change
  `validate.ts` and the database together.
- A later migration that changes `project_components_component_key_check` must
  start from `0079`'s list.
