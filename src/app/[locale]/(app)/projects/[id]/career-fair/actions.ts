'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { fail, ok, requiredText, type ActionResult } from '@/lib/actions';
import { kickCareerFairSheetSync, syncCareerFairSheet } from '@/lib/careerFair/sheet';
import { GoogleNotConnectedError } from '@/lib/google/auth';
import { getMyComponentAccess } from '@/lib/interviews/access';
import { createClient } from '@/lib/supabase/server';

/** Opens or closes the career fair's registration (0079). The database decides who may. */
export async function setRegistrationAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const projectId = requiredText(formData, 'project_id');
  const locale = requiredText(formData, 'locale');
  const open = formData.get('open') === 'true';
  const supabase = await createClient();
  const { error } = await supabase.rpc('career_fair_set_registration', {
    p_project: projectId,
    p_open: open,
  });
  if (error) {
    const t = await getTranslations({ locale, namespace: 'careerFair.errors' });
    return fail(error.hint === 'forbidden' ? t('forbidden') : t('unexpected'));
  }
  // Opening makes the registrations sheet (0080) if there is none yet, so the
  // first registrations have one file to land in. Never fails the action.
  if (open) kickCareerFairSheetSync(projectId);
  revalidatePath(`/${locale}/projects/${projectId}/career-fair`);
  return ok();
}

/**
 * Sync now: the registrations Google Sheet rewritten from the database, both
 * tabs, created on first use (lib/careerFair/sheet.ts). The managers' only:
 * the sheet is written with the service role, so the check is here.
 */
export async function syncSheetAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const projectId = requiredText(formData, 'project_id');
  const locale = requiredText(formData, 'locale');
  const t = await getTranslations({ locale, namespace: 'careerFair.errors' });

  const access = (await getMyComponentAccess()).find(
    (row) => row.project_id === projectId && row.component_key === 'career_fair',
  );
  if (access?.role !== 'manager') return fail(t('forbidden'));

  try {
    await syncCareerFairSheet(projectId);
  } catch (error) {
    if (error instanceof GoogleNotConnectedError) return fail(t('google_not_connected'));
    console.error('[career-fair] sheet sync failed', error instanceof Error ? error.message : error);
    return fail(t('sheet_failed'));
  }
  revalidatePath(`/${locale}/projects/${projectId}/career-fair`);
  return ok();
}
