-- =============================================================================
-- 0080 — Career Fair: the project's members come in, and a live Google Sheet.
--
-- Two things the club asked for on 2026-12-17:
--
--   hr       every active member of the HR team. They read everything: the
--            counts, the link, both lists and the sheet's address.
--
--   member   whoever is on the project (app.is_on_project) may open its
--            Career Fair for the counts and the registration link ONLY. The
--            registrations are the public's names, phones and emails, and
--            the club keeps those to the project's managers, the Presidency
--            and HR.
--
--   Opening and closing registration, and rebuilding the sheet, stay the
--   managers' (projects.manage: the project's PMs and the Presidency).
--
--   sheet    one Google Sheet per project with two tabs, Students and
--            Companies, kept up to date by the app (lib/careerFair/sheet.ts).
--            It is made in the Google account connected under Admin →
--            Google (the IT team's), and remembered here so every
--            registration lands in the same file.
--
-- Columns added to 0079's career_fair_settings; nothing else changes shape.
--
-- Replaced, each from its latest version: 0079's `career_fair_overview` (by
-- role, with the sheet's link) and 0078's `my_component_access()` (the Career
-- Fair branch). Added: one helper and four service-role functions for the
-- sheet. Nothing deleted. Safe to re-run. Needs 0079.
-- =============================================================================

alter table career_fair_settings add column if not exists sheet_id  text;
alter table career_fair_settings add column if not exists sheet_url text;
-- Until when somebody is writing the sheet (career_fair_lock_sheet).
alter table career_fair_settings add column if not exists sheet_locked_until timestamptz;

-- `registration_open` has a default, so a row made only to remember the
-- sheet leaves registration closed.

-- -----------------------------------------------------------------------------
-- Who may read
-- -----------------------------------------------------------------------------

-- The caller's role in a project's Career Fair, or null: no component on the
-- project, not signed in, or no business there. The strongest one wins.
create or replace function app.career_fair_role(p_project uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_project is null or not app.is_signed_in() then null
    when not exists (select 1 from project_components pc
                      where pc.project_id = p_project
                        and pc.component_key = 'career_fair') then null
    when app.can_manage_project(p_project) then 'manager'
    when app.is_on_team('HR') then 'hr'
    when app.is_on_project(p_project) then 'member'
  end
$$;

-- 0079's, with counts for every role. The lists and the sheet's link are null
-- for a member: they never leave the database, rather than being hidden.
create or replace function public.career_fair_overview(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := app.career_fair_role(p_project);
  v_counts jsonb;
begin
  if v_role is null then
    perform app.refuse('forbidden', 'You may not open this project''s career fair.');
  end if;
  v_counts := jsonb_build_object(
    'registration_open',
      coalesce((select s.registration_open from career_fair_settings s where s.project_id = p_project), false),
    'company_count',
      (select count(*) from career_fair_companies c where c.project_id = p_project),
    'sponsorship_count',
      (select count(*) from career_fair_companies c where c.project_id = p_project and c.sponsorship),
    'student_count',
      (select count(*) from career_fair_students s where s.project_id = p_project)
  );
  if v_role not in ('manager', 'hr') then
    return v_counts || jsonb_build_object('sheet_url', null, 'companies', null, 'students', null);
  end if;
  return v_counts || jsonb_build_object(
    'sheet_url',
      (select s.sheet_url from career_fair_settings s where s.project_id = p_project),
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

-- -----------------------------------------------------------------------------
-- The sheet (service role only: the app writes it after a registration, with
-- nobody signed in, and after a manager presses Sync now, having checked them)
-- -----------------------------------------------------------------------------

-- Everything the sheet holds, oldest first, and the sheet saved so far. No
-- row: the project carries no career fair.
create or replace function public.career_fair_sheet_data(p_project uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'name_en', p.name_en,
    'sheet_id', s.sheet_id,
    'companies',
      coalesce((select jsonb_agg(jsonb_build_object(
                  'id', c.id, 'company_name', c.company_name, 'contact_name', c.contact_name,
                  'phone', c.phone, 'email', c.email, 'sponsorship', c.sponsorship,
                  'created_at', c.created_at) order by c.created_at, c.id)
                  from career_fair_companies c where c.project_id = p_project), '[]'::jsonb),
    'students',
      coalesce((select jsonb_agg(jsonb_build_object(
                  'id', st.id, 'name', st.name, 'university', st.university,
                  'university_other', st.university_other, 'email', st.email, 'phone', st.phone,
                  'created_at', st.created_at) order by st.created_at, st.id)
                  from career_fair_students st where st.project_id = p_project), '[]'::jsonb)
  )
    from project_components pc
    join projects p on p.id = pc.project_id
    left join career_fair_settings s on s.project_id = pc.project_id
   where pc.project_id = p_project and pc.component_key = 'career_fair'
$$;

create or replace function public.career_fair_save_sheet(p_project uuid, p_sheet_id text, p_sheet_url text)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from project_components pc
                  where pc.project_id = p_project and pc.component_key = 'career_fair') then
    perform app.refuse('not_found', 'This project carries no career fair.');
  end if;
  insert into career_fair_settings (project_id, sheet_id, sheet_url)
  values (p_project, p_sheet_id, p_sheet_url)
  on conflict (project_id) do update
     set sheet_id   = excluded.sheet_id,
         sheet_url  = excluded.sheet_url,
         updated_at = now();
end;
$$;

-- One writer at a time per sheet. Two servers writing at once lost rows (one
-- rewriting the sheet over a row the other had just added) and could each
-- make a sheet of their own. True: the caller has it and must release it.
-- It lapses after five minutes, the longest a server function may run, so a
-- crash never blocks the sheet for good.
create or replace function public.career_fair_lock_sheet(p_project uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  insert into career_fair_settings as s (project_id, sheet_locked_until)
  values (p_project, now() + interval '5 minutes')
  on conflict (project_id) do update
     set sheet_locked_until = excluded.sheet_locked_until
   where s.sheet_locked_until is null or s.sheet_locked_until < now();
  return found;
end;
$$;

create or replace function public.career_fair_unlock_sheet(p_project uuid)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update career_fair_settings set sheet_locked_until = null where project_id = p_project
$$;

-- -----------------------------------------------------------------------------
-- my_component_access(): 0078's, with the Career Fair's HR and members
-- -----------------------------------------------------------------------------

create or replace function public.my_component_access()
returns table (
  project_id     uuid,
  name_en        text,
  name_ar        text,
  component_key  text,
  external_ref   text,
  role           text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select
      pc.project_id, p.name_en, p.name_ar, pc.component_key, pc.external_ref,
      case
        when app.can('projects.manage', p_team => p.owning_team_id, p_project => p.id)
          then 'manager'
        -- Mock Interviews: HR and organizers, as 0062 defined them.
        when pc.component_key = 'mock_interviews'
         and (app.effective_scope('members.manage') = 'all'
              or exists (select 1 from project_component_people x
                          where x.project_id = pc.project_id
                            and x.member_id = app.current_member_id()
                            and x.role = 'hr'))
          then 'hr'
        when pc.component_key = 'mock_interviews'
         and exists (select 1 from project_component_people x
                      where x.project_id = pc.project_id
                        and x.member_id = app.current_member_id()
                        and x.role = 'organizer')
          then 'organizer'
        -- 0069: receptionists.
        when pc.component_key = 'mock_interviews'
         and exists (select 1 from project_component_people x
                      where x.project_id = pc.project_id
                        and x.member_id = app.current_member_id()
                        and x.role = 'reception')
          then 'reception'
        -- 0072: the Development team reads the visitor ratings.
        when pc.component_key = 'mock_interviews'
         and exists (select 1 from members m join teams t on t.id = m.team_id
                      where m.id = app.current_member_id()
                        and t.key = 'DEVELOPMENT')
          then 'viewer'
        -- Outreach: everyone on the project works it; KPI viewers read it.
        when pc.component_key = 'outreach' and app.is_on_project(pc.project_id)
          then 'member'
        when pc.component_key = 'outreach' and app.can_view_kpi_for_project(pc.project_id)
          then 'viewer'
        -- 0074 Quroosh: the same as Outreach until its own roles are decided.
        when pc.component_key = 'quroosh' and app.is_on_project(pc.project_id)
          then 'member'
        when pc.component_key = 'quroosh' and app.can_view_kpi_for_project(pc.project_id)
          then 'viewer'
        -- 0078 Quroosh: HR's Directors, then the reception team.
        when pc.component_key = 'quroosh' and app.effective_scope('members.manage') = 'all'
          then 'hr'
        when pc.component_key = 'quroosh' and app.is_receptionist(pc.project_id)
          then 'reception'
        -- 0075 Event attendance: the HR team works the gate; 0078: and the
        -- project's receptionists.
        when pc.component_key = 'event_attendance'
         and (app.is_on_team('HR') or app.is_receptionist(pc.project_id))
          then 'scanner'
        -- 0080 Career Fair: the HR team reads it; the project's members see
        -- the counts.
        when pc.component_key = 'career_fair'
          then app.career_fair_role(pc.project_id)
      end as role
    from project_components pc
    join projects p on p.id = pc.project_id
    where app.is_signed_in()
  )
  select * from mine where role is not null
  order by name_en
$$;

-- -----------------------------------------------------------------------------
-- Who may call what
-- -----------------------------------------------------------------------------

revoke execute on function public.career_fair_sheet_data(uuid) from public, anon, authenticated;
revoke execute on function public.career_fair_save_sheet(uuid, text, text) from public, anon, authenticated;
grant execute on function public.career_fair_sheet_data(uuid) to service_role;
grant execute on function public.career_fair_save_sheet(uuid, text, text) to service_role;
revoke execute on function public.career_fair_lock_sheet(uuid) from public, anon, authenticated;
revoke execute on function public.career_fair_unlock_sheet(uuid) from public, anon, authenticated;
grant execute on function public.career_fair_lock_sheet(uuid) to service_role;
grant execute on function public.career_fair_unlock_sheet(uuid) to service_role;

grant execute on function app.career_fair_role(uuid) to authenticated, service_role;
revoke execute on function public.career_fair_overview(uuid) from public, anon;
grant execute on function public.career_fair_overview(uuid) to authenticated;
grant execute on function public.my_component_access() to authenticated;

notify pgrst, 'reload schema';
