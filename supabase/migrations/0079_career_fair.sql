-- =============================================================================
-- 0079 — Career Fair (معرض التوظيف): a project component.
--
-- Its first part is early registration: one public page where a visitor says
-- whether they are a company or a student and fills in that form.
--
-- Tables:
--   career_fair_settings   one row per project: registration open or closed
--   career_fair_companies  company name, contact person, their phone OR email,
--                          whether they ask to sponsor
--   career_fair_students   name, university, email, mobile
--
-- Who may do what:
--   manager     whoever holds projects.manage over the project: reads the
--               registrations, opens and closes registration
--   the public  through this server only, with the service role
--
-- `my_component_access()` needs no change: its first branch already answers
-- 'manager' for any component, and nobody else has a role here yet.
--
-- Personal data of the public, so Row Level Security is on with NO policies
-- and no table grants: only the functions below read or write these tables.
-- The app normalises names, phones and emails (src/lib/careerFair/validate.ts);
-- the CHECKs below refuse anything that is not in the normalised shape.
-- Nothing is deleted. Safe to re-run. Needs 0075 (app.refuse).
-- =============================================================================

alter table project_components
  drop constraint if exists project_components_component_key_check;
alter table project_components
  add constraint project_components_component_key_check
  check (component_key in ('mock_interviews', 'outreach', 'quroosh', 'event_attendance', 'career_fair'));

create table if not exists career_fair_settings (
  project_id         uuid primary key references projects (id) on delete cascade,
  registration_open  boolean not null default false,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references members (id) on delete set null
);

create table if not exists career_fair_companies (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references projects (id) on delete cascade,
  company_name  text not null
                  constraint career_fair_companies_company_shape
                  check (company_name = btrim(company_name) and char_length(company_name) between 2 and 200),
  -- A person: at least two words, one space between them.
  contact_name  text not null
                  constraint career_fair_companies_contact_shape
                  check (char_length(contact_name) <= 200 and contact_name ~ '^\S+( \S+)+$'),
  -- International (E.164): + and the country code, digits only.
  phone         text
                  constraint career_fair_companies_phone_shape
                  check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  email         text
                  constraint career_fair_companies_email_shape
                  check (email is null or (char_length(email) <= 254 and email = lower(email)
                                           and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  sponsorship   boolean not null,
  locale        text not null default 'ar' check (locale in ('ar', 'en')),
  created_at    timestamptz not null default now(),
  -- The form asks for a phone or an email, whichever they prefer.
  constraint career_fair_companies_reachable check (num_nonnulls(phone, email) = 1)
);

-- Sending the form twice is one registration.
create unique index if not exists career_fair_companies_once
  on career_fair_companies (project_id, lower(company_name), coalesce(phone, email));

create table if not exists career_fair_students (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references projects (id) on delete cascade,
  name              text not null
                      constraint career_fair_students_name_shape
                      check (char_length(name) <= 200 and name ~ '^\S+( \S+)+$'),
  -- A key from UNIVERSITIES in the app, or 'other' with the name typed.
  university        text not null
                      constraint career_fair_students_university_shape check (university ~ '^[a-z]{2,20}$'),
  university_other  text
                      constraint career_fair_students_university_other_shape
                      check (university_other is null or char_length(university_other) between 2 and 200),
  email             text not null
                      constraint career_fair_students_email_shape
                      check (char_length(email) <= 254 and email = lower(email)
                             and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone             text not null
                      constraint career_fair_students_phone_shape check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  locale            text not null default 'ar' check (locale in ('ar', 'en')),
  created_at        timestamptz not null default now(),
  constraint career_fair_students_other_named check ((university = 'other') = (university_other is not null)),
  -- One registration per person: neither the mobile nor the email repeats.
  constraint career_fair_students_phone_once unique (project_id, phone),
  constraint career_fair_students_email_once unique (project_id, email)
);

comment on table career_fair_companies is
  'A company registered for a project''s career fair (0079). Read only through the career_fair_* functions.';
comment on table career_fair_students is
  'A student registered for a project''s career fair (0079). Personal data of the public: read only through the career_fair_* functions.';

alter table career_fair_settings  enable row level security;
alter table career_fair_companies enable row level security;
alter table career_fair_students  enable row level security;

revoke all on career_fair_settings, career_fair_companies, career_fair_students
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

create or replace function app.is_career_fair_manager(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select app.is_signed_in()
     and app.can_manage_project(p_project)
     and exists (select 1 from project_components pc
                  where pc.project_id = p_project and pc.component_key = 'career_fair')
$$;

-- Refuses unless the project carries the component and registration is open.
create or replace function app.career_fair_require_open(p_project uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
      from project_components pc
      join career_fair_settings s on s.project_id = pc.project_id
     where pc.project_id = p_project
       and pc.component_key = 'career_fair'
       and s.registration_open
  ) then
    perform app.refuse('registration_closed', 'Registration is closed.');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- The public side (service role only)
-- -----------------------------------------------------------------------------

-- No row: the project carries no career fair.
create or replace function public.career_fair_public(p_project uuid)
returns table (name_en text, name_ar text, registration_open boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.name_en, p.name_ar, coalesce(s.registration_open, false)
    from project_components pc
    join projects p on p.id = pc.project_id
    left join career_fair_settings s on s.project_id = pc.project_id
   where pc.project_id = p_project and pc.component_key = 'career_fair'
$$;

-- Both answer true for a new registration, false for one already there. The
-- unique indexes decide, so two sends at once cannot make two rows.
create or replace function public.career_fair_register_company(
  p_project uuid,
  p_company_name text,
  p_contact_name text,
  p_phone text,
  p_email text,
  p_sponsorship boolean,
  p_locale text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  perform app.career_fair_require_open(p_project);
  insert into career_fair_companies
         (project_id, company_name, contact_name, phone, email, sponsorship, locale)
  values (p_project, p_company_name, p_contact_name, p_phone, p_email, p_sponsorship, p_locale)
  on conflict do nothing;
  return found;
end;
$$;

create or replace function public.career_fair_register_student(
  p_project uuid,
  p_name text,
  p_university text,
  p_university_other text,
  p_email text,
  p_phone text,
  p_locale text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  perform app.career_fair_require_open(p_project);
  insert into career_fair_students
         (project_id, name, university, university_other, email, phone, locale)
  values (p_project, p_name, p_university, p_university_other, p_email, p_phone, p_locale)
  on conflict do nothing;
  return found;
end;
$$;

-- -----------------------------------------------------------------------------
-- The managers' side
-- -----------------------------------------------------------------------------

-- Everything the managers' page shows, newest first. One JSON value, so the
-- API's row limit never cuts a list short.
create or replace function public.career_fair_overview(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(app.is_career_fair_manager(p_project), false) then
    perform app.refuse('forbidden', 'Only the project''s managers can read the registrations.');
  end if;
  return jsonb_build_object(
    'registration_open',
      coalesce((select s.registration_open from career_fair_settings s where s.project_id = p_project), false),
    'companies',
      coalesce((select jsonb_agg(jsonb_build_object(
                  'id', c.id, 'company_name', c.company_name, 'contact_name', c.contact_name,
                  'phone', c.phone, 'email', c.email, 'sponsorship', c.sponsorship,
                  'created_at', c.created_at) order by c.created_at desc)
                  from career_fair_companies c where c.project_id = p_project), '[]'::jsonb),
    'students',
      coalesce((select jsonb_agg(jsonb_build_object(
                  'id', s.id, 'name', s.name, 'university', s.university,
                  'university_other', s.university_other, 'email', s.email, 'phone', s.phone,
                  'created_at', s.created_at) order by s.created_at desc)
                  from career_fair_students s where s.project_id = p_project), '[]'::jsonb)
  );
end;
$$;

create or replace function public.career_fair_set_registration(p_project uuid, p_open boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(app.is_career_fair_manager(p_project), false) then
    perform app.refuse('forbidden', 'Only the project''s managers can change this.');
  end if;
  insert into career_fair_settings (project_id, registration_open, updated_by)
  values (p_project, coalesce(p_open, false), app.current_member_id())
  on conflict (project_id) do update
     set registration_open = excluded.registration_open,
         updated_at        = now(),
         updated_by        = excluded.updated_by;
end;
$$;

-- -----------------------------------------------------------------------------
-- Who may call what
-- -----------------------------------------------------------------------------

revoke execute on function public.career_fair_public(uuid) from public, anon, authenticated;
revoke execute on function public.career_fair_register_company(uuid, text, text, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.career_fair_register_student(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.career_fair_public(uuid) to service_role;
grant execute on function public.career_fair_register_company(uuid, text, text, text, text, boolean, text) to service_role;
grant execute on function public.career_fair_register_student(uuid, text, text, text, text, text, text) to service_role;

revoke execute on function public.career_fair_overview(uuid) from public, anon;
revoke execute on function public.career_fair_set_registration(uuid, boolean) from public, anon;
grant execute on function public.career_fair_overview(uuid) to authenticated;
grant execute on function public.career_fair_set_registration(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
