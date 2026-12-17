import 'server-only';
import { after } from 'next/server';
import { GoogleNotConnectedError, isGoogleConfigured } from '@/lib/google/auth';
import {
  appendRows,
  createSpreadsheet,
  ensureColumns,
  ensureNamedTab,
  ensureRows,
  listTabs,
  readAllTabs,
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
 * Two ways in, one writer at a time (career_fair_lock_sheet):
 *   - kickCareerFairSheet, after each registration and when registration is
 *     opened: adds the rows the sheet does not have yet.
 *   - syncCareerFairSheet, from the managers' "Sync now": rewrites both tabs
 *     from the database.
 * Either makes the sheet if there is none, or it was deleted in Drive.
 *
 * The sheet is made in the Google account connected under Admin → Google —
 * the IT team's — and remembered in `career_fair_settings` (0080). It holds
 * the public's names, phones and emails, so it is shared with nobody: link
 * sharing is switched off on every rebuild, and the account's owner shares
 * it with named people.
 *
 * The database is the record; only the ids are read back from the sheet.
 */

const STUDENTS_TAB = 'Students';
const COMPANIES_TAB = 'Companies';

/** Heads the last column of both tabs; the id under it is how a row is known to be there. */
const ID_HEADER = 'Registration ID';
const STUDENT_HEADER = ['Registered', 'Name', 'University', 'Email', 'Mobile', ID_HEADER];
const COMPANY_HEADER = [
  'Registered',
  'Organization',
  'Contact person',
  'Phone',
  'Email',
  'Interested in sponsoring',
  ID_HEADER,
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

/** Both tabs as they should be: the header, then a row per registration, its id in the last cell. */
function tabsOf(data: SheetData): { title: string; header: string[]; rows: string[][] }[] {
  return [
    { title: STUDENTS_TAB, header: STUDENT_HEADER, rows: data.students.map(studentRow) },
    { title: COMPANIES_TAB, header: COMPANY_HEADER, rows: data.companies.map(companyRow) },
  ];
}

/**
 * Runs `write` as the only writer of the project's sheet, waiting up to
 * `patience` milliseconds for another to finish. Everything that decides
 * what to write must be read inside it.
 */
async function withSheetLock(projectId: string, patience: number, write: () => Promise<void>): Promise<void> {
  const db = createAdminClient();
  const deadline = Date.now() + patience;
  for (;;) {
    const { data: locked, error } = await db.rpc('career_fair_lock_sheet', { p_project: projectId });
    if (error) throw new Error(`The registrations sheet needs club migration 0080: ${error.message}`);
    if (locked) break;
    if (Date.now() >= deadline) throw new Error('The registrations sheet is still being written by another request.');
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  try {
    await write();
  } finally {
    await db.rpc('career_fair_unlock_sheet', { p_project: projectId });
  }
}

/** Rewrites both tabs, making the sheet (and remembering it) if there is none. Only inside the lock. */
async function rebuild(projectId: string, data: SheetData): Promise<void> {
  let spreadsheetId = data.sheet_id;
  if (!spreadsheetId || !(await spreadsheetUsable(spreadsheetId))) {
    const created = await createSpreadsheet(`${data.name_en} — Career Fair Registrations`, STUDENTS_TAB);
    const { error } = await createAdminClient().rpc('career_fair_save_sheet', {
      p_project: projectId,
      p_sheet_id: created.id,
      p_sheet_url: created.url,
    });
    if (error) throw new Error(error.message);
    spreadsheetId = created.id;
  }

  await revokeLinkSharing(spreadsheetId);
  const existing = await listTabs(spreadsheetId);
  const claimed = new Set<number>();
  for (const { title, header, rows } of tabsOf(data)) {
    const tabId = await ensureNamedTab(spreadsheetId, existing, claimed, title);
    await ensureColumns(spreadsheetId, tabId, header.length);
    await ensureRows(spreadsheetId, tabId, rows.length + 1);
    await writeTab(spreadsheetId, tabId, title, [header, ...rows], headerRowFormat(tabId));
  }
}

/**
 * Sync now: rewrites both tabs from the database, oldest registration first.
 * Anything typed into them by hand is cleared.
 */
export async function syncCareerFairSheet(projectId: string): Promise<void> {
  if (!isGoogleConfigured()) throw new GoogleNotConnectedError();
  await withSheetLock(projectId, 20_000, async () => {
    const data = await sheetData(projectId);
    if (data) await rebuild(projectId, data);
  });
}

/**
 * Adds every registration the sheet does not have yet, known by its id
 * wherever it is on the tab, and touches nothing else. So a row Google
 * missed arrives with the next registration, and of many registrations in
 * one moment the first writer adds them all. With no sheet, or a tab that is
 * missing or has lost its header, it rebuilds instead.
 */
async function addMissing(projectId: string): Promise<void> {
  await withSheetLock(projectId, 120_000, async () => {
    const data = await sheetData(projectId);
    if (!data) return;
    const sheetId = data.sheet_id;
    if (!sheetId || !(await spreadsheetUsable(sheetId))) return rebuild(projectId, data);

    const cells = await readAllTabs(sheetId);
    const tabs = tabsOf(data).map((tab) => ({ ...tab, known: new Set((cells.get(tab.title) ?? []).flat()) }));
    if (tabs.some((tab) => !tab.known.has(ID_HEADER))) return rebuild(projectId, data);
    for (const { title, rows, known } of tabs) {
      const missing = rows.filter((row) => !known.has(row[row.length - 1]));
      if (missing.length > 0) await appendRows(sheetId, title, missing);
    }
  });
}

/**
 * Fire-and-forget, after a registration and after registration is opened:
 * Google being down or not connected must never fail either.
 */
export function kickCareerFairSheet(projectId: string): void {
  after(async () => {
    try {
      if (isGoogleConfigured()) await addMissing(projectId);
    } catch (error) {
      if (error instanceof GoogleNotConnectedError) return;
      // The message only names the step: no personal data in the logs.
      console.error('[careerFair/sheet] update failed', error instanceof Error ? error.message : error);
    }
  });
}
