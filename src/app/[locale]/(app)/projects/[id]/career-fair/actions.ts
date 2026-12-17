'use server';

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { fail, ok, requiredText, type ActionResult } from '@/lib/actions';
import { createClient } from '@/lib/supabase/server';

/** Opens or closes the career fair's registration (0079). The database decides who may. */
export async function setRegistrationAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  const projectId = requiredText(formData, 'project_id');
  const locale = requiredText(formData, 'locale');
  const supabase = await createClient();
  const { error } = await supabase.rpc('career_fair_set_registration', {
    p_project: projectId,
    p_open: formData.get('open') === 'true',
  });
  if (error) {
    const t = await getTranslations({ locale, namespace: 'careerFair.errors' });
    return fail(error.hint === 'forbidden' ? t('forbidden') : t('unexpected'));
  }
  revalidatePath(`/${locale}/projects/${projectId}/career-fair`);
  return ok();
}
