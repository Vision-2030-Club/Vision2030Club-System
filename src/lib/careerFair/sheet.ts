import 'server-only';
import { after } from 'next/server';
import { GoogleNotConnectedError, isGoogleConfigured } from '@/lib/google/auth';
import {
  appendRows,
  createSpreadsheet,
  ensureColumns,
  ensureNamedTab,
  listTabs,
  revokeLinkSharing,
  spreadsheetUsable,
  writeTab,
} from '@/lib/google/sheets';
import { headerRowFormat, plain, stamp, yesNo } from '@/lib/interviews/sheetFormat';
import { createAdminClient } from '@/lib/supabase/admin';
import { CLUB_TIME_ZONE } from '@/lib/time';
import type { CareerFairCompany, CareerFairStudent } from './types';
import en from '../../../messages/en.json';

/**
 * The registrations sheet: one Google Sheet per club project running the
 * Career Fair (club 0080), with two tabs, Students and Companies, a row for
 * every registration from the public forms. Modelled on Quroosh's
 * applications sheet (lib/quroosh/applicationSheet.ts).
 *
 * Two ways in:
 *   - kickCareerFairAppend, after each registration: appends ONE row to its
 *     tab. With no sheet yet (or one deleted in Drive), builds the whole
 *     sheet instead.
 *   - syncCareerFairSheet, from the managers' "Sync now" (and when they open
 *     registration): rewrites both tabs from the database, creating the
 *     sheet if there is none. The repair for a row that never arrived.
 *
 * The sheet is made in the Google account connected under Admin → Google —
 * the IT team's — and remembered in `career_fair_settings` (0080). It holds
 * the public's names, phones and emails, so it is shared with nobody: link
 * sharing is switched off on every rebuild, and the account's owner shares
 * it with named people.
 *
 * The database is the record; nothing is read back from the sheet.
 */

const STUDENTS_TAB = 'Students';
const COMPANIES_TAB = 'Companies';

const STUDENT_HEADER = ['Registered', 'Name', 'University', 'Email', 'Mobile', 'Registration ID'];
const COMPANY_HEADER = [
  'Registered',
  'Organization',
  'Contact person',
  'Phone',
  'Email',
  'Interested in sponsoring',
  'Registration ID',
];

const UNIVERSITY_NAMES: Record<string, string> = en.careerFair.universities;

type SheetData = {
  name_en: string;
  sheet_id: string | null;
  companies: CareerFairCompany[];
  students: CareerFairStudent[];
};

function studentRow(s: CareerFairStudent): string[] {
  const university = s.university === 'other' ? s.university_other : (UNIVERSITY_NAMES[s.university] ?? s.university);
  return [stamp(s.created_at, CLUB_TIME_ZONE), plain(s.name), plain(university), plain(s.email), plain(s.phone), s.id];
}

function companyRow(c: CareerFairCompany): string[] {
  return [
    stamp(c.created_at, CLUB_TIME_ZONE),
    plain(c.company_name),
    plain(c.contact_name),
    plain(c.phone),
    plain(c.email),
    yesNo(c.sponsorship),
    c.id,
  ];
}

/** Null when the project carries no career fair. Before 0080 the function does not exist: that throws. */
async function sheetData(projectId: string): Promise<SheetData | null> {
  const { data, error } = await createAdminClient().rpc('career_fair_sheet_data', { p_project: projectId });
  if (error) throw new Error(`The registrations sheet needs club migration 0080: ${error.message}`);
  return (data as SheetData | null) ?? null;
}

/**
 * Rewrites both tabs from the database, oldest registration first, creating
 * the sheet (and remembering it) if there is none or it was deleted in
 * Drive. Answers the sheet's address.
 */
export async function syncCareerFairSheet(projectId: string): Promise<string | null> {
  if (!isGoogleConfigured()) throw new GoogleNotConnectedError();
  const data = await sheetData(projectId);
  if (!data) return null;

  let spreadsheetId = data.sheet_id;
  let url = spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : null;
  if (!spreadsheetId || !(await spreadsheetUsable(spreadsheetId))) {
    const created = await createSpreadsheet(`${data.name_en} — Career Fair Registrations`, STUDENTS_TAB);
    const { error } = await createAdminClient().rpc('career_fair_save_sheet', {
      p_project: projectId,
      p_sheet_id: created.id,
      p_sheet_url: created.url,
    });
    if (error) throw new Error(error.message);
    spreadsheetId = created.id;
    url = created.url;
  }

  await revokeLinkSharing(spreadsheetId);
  const tabs = await listTabs(spreadsheetId);
  const claimed = new Set<number>();
  const studentsId = await ensureNamedTab(spreadsheetId, tabs, claimed, STUDENTS_TAB);
  const companiesId = await ensureNamedTab(spreadsheetId, tabs, claimed, COMPANIES_TAB);

  await ensureColumns(spreadsheetId, studentsId, STUDENT_HEADER.length);
  await writeTab(
    spreadsheetId,
    studentsId,
    STUDENTS_TAB,
    [STUDENT_HEADER, ...data.students.map(studentRow)],
    headerRowFormat(studentsId),
  );
  await ensureColumns(spreadsheetId, companiesId, COMPANY_HEADER.length);
  await writeTab(
    spreadsheetId,
    companiesId,
    COMPANIES_TAB,
    [COMPANY_HEADER, ...data.companies.map(companyRow)],
    headerRowFormat(companiesId),
  );
  return url;
}

/**
 * Which registration a form just made, by what is unique about it (0079's
 * indexes): a student's mobile; a company's name and its phone or email.
 */
export type JustRegistered =
  | { kind: 'student'; phone: string }
  | { kind: 'company'; company_name: string; reach: string };

/**
 * Appends one registration to its tab. With no sheet yet, a sheet
 * deleted in Drive, or a tab renamed away, the whole sheet is rebuilt
 * instead (which includes this row). Two registrations in the same second
 * with no sheet could each make one; the project keeps the later, and Sync
 * now makes it complete.
 */
async function appendRegistration(projectId: string, made: JustRegistered): Promise<void> {
  if (!isGoogleConfigured()) return;
  const data = await sheetData(projectId);
  if (!data) return;

  const tabTitle = made.kind === 'company' ? COMPANIES_TAB : STUDENTS_TAB;
  const sheetId = data.sheet_id;
  const tabThere = sheetId && (await spreadsheetUsable(sheetId))
    ? (await listTabs(sheetId)).some((tab) => tab.title === tabTitle)
    : false;
  if (!sheetId || !tabThere) {
    await syncCareerFairSheet(projectId);
    return;
  }

  let row: string[] | null = null;
  if (made.kind === 'student') {
    const student = data.students.find((s) => s.phone === made.phone);
    row = student ? studentRow(student) : null;
  } else {
    const name = made.company_name.toLowerCase();
    const company = data.companies.find(
      (c) => c.company_name.toLowerCase() === name && (c.phone ?? c.email) === made.reach,
    );
    row = company ? companyRow(company) : null;
  }
  if (row) await appendRows(sheetId, tabTitle, [row]);
}

/**
 * Fire-and-forget, after the person has been answered: Google being down or
 * not connected must never fail a registration.
 */
export function kickCareerFairAppend(projectId: string, made: JustRegistered): void {
  after(async () => {
    try {
      await appendRegistration(projectId, made);
    } catch (error) {
      if (error instanceof GoogleNotConnectedError) return;
      // The message only names the step: no personal data in the logs.
      console.error('[careerFair/sheet] append failed', error instanceof Error ? error.message : error);
    }
  });
}

/** Fire-and-forget full rebuild (registration opened): never fails the action. */
export function kickCareerFairSheetSync(projectId: string): void {
  after(async () => {
    try {
      await syncCareerFairSheet(projectId);
    } catch (error) {
      if (error instanceof GoogleNotConnectedError) return;
      console.error('[careerFair/sheet] sync failed', error instanceof Error ? error.message : error);
    }
  });
}
