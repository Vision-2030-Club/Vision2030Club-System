-- =============================================================================
-- 0080 — Career Fair: the project's members come in, and a live Google Sheet.
--
-- Two things the club asked for on 2026-12-17:
--
--   member   whoever is on the project (app.is_on_project) may open its
--            Career Fair, as in Quroosh and Outreach. They read the counts,
--            the registration link and both lists, and the sheet's link.
--            Opening and closing registration, and rebuilding the sheet,
--            stay the managers'.
--
--   sheet    one Google Sheet per project with two tabs, Students and
--            Companies, kept up to date by the app (lib/careerFair/sheet.ts).
--            It is made in the Google account connected under Admin →
--            Google (the IT team's), and remembered here so every
--            registration lands in the same file.
--
-- Columns added to 0079's career_fair_settings; nothing else changes shape.
--
-- Replaced, each from its latest version: 0079's `career_fair_overview`
-- (members may call it; it also answers the sheet's link) and 0078's
-- `my_component_access()` (the Career Fair member branch). Added: one helper
-- and two service-role functions for the sheet. Nothing deleted. Safe to
-- re-run. Needs 0079.
-- =============================================================================

alter table career_fair_settings add column if not exists sheet_id  text;
alter table career_fair_settings add column if not exists sheet_url text;

-- `registration_open` has a default, so a row made only to remember the
-- sheet leaves registration closed.

-- -----------------------------------------------------------------------------
-- Who may read
-- -----------------------------------------------------------------------------

-- A manager (0079's helper), or on the project. Either way the project must
-- carry the component.
create or replace function app.is_career_fair_reader(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select app.is_signed_in()
     and (app.can_manage_project(p_project) or app.is_on_project(p_project))
     and exists (select 1 from project_components pc
                  where pc.project_id = p_project and pc.component_key = 'career_fair')
$$;

-- 0079's, readable by the members too, and with the sheet's link.
create or replace function public.career_fair_overview(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(app.is_career_fair_reader(p_project), false) then
    perform app.refuse('forbidden', 'Only the project''s managers and members can read the registrations.');
  end if;
  return jsonb_build_object(
    'registration_open',
      coalesce((select s.registration_open from career_fair_settings s where s.project_id = p_project), false),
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

-- -----------------------------------------------------------------------------
-- my_component_access(): 0078's, with the Career Fair's members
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
        -- 0080 Career Fair: everyone on the project reads it.
        when pc.component_key = 'career_fair' and app.is_on_project(pc.project_id)
          then 'member'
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

grant execute on function app.is_career_fair_reader(uuid) to authenticated, service_role;
revoke execute on function public.career_fair_overview(uuid) from public, anon;
grant execute on function public.career_fair_overview(uuid) to authenticated;
grant execute on function public.my_component_access() to authenticated;

notify pgrst, 'reload schema';
