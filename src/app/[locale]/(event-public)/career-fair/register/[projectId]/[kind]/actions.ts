'use server';

import { getTranslations } from 'next-intl/server';
import { emailDomainExists } from '@/lib/careerFair/emailDomain';
import { kickCareerFairAppend } from '@/lib/careerFair/sheet';
import { checkCompany, checkStudent, type CompanyInput, type Problems, type StudentInput } from '@/lib/careerFair/validate';
import { UUID } from '@/lib/eventAttendance/api';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * `problems` names the wrong fields, each with a key of `careerFair.errors`;
 * `error` is a translated sentence about the form as a whole.
 */
export type RegisterState = { done?: 'created' | 'already'; problems?: Problems; error?: string };

/**
 * Registers a company or a student from the public form (0079). Nobody is
 * signed in, so it writes with the service role, and the database checks the
 * project has a career fair whose registration is open.
 */
export async function registerAction(_previous: RegisterState, formData: FormData): Promise<RegisterState> {
  // A field no person sees; anything in it means a bot filled the form.
  // Answer as if it worked, so the bot learns nothing.
  if (String(formData.get('website') ?? '') !== '') return { done: 'created' };

  const locale = String(formData.get('locale') ?? 'ar') === 'en' ? 'en' : 'ar';
  const t = await getTranslations({ locale, namespace: 'careerFair.errors' });
  const projectId = String(formData.get('project_id') ?? '');
  if (!UUID.test(projectId)) return { error: t('unexpected') };

  const company = formData.get('kind') === 'company';
  const checked = company ? checkCompany(formData) : checkStudent(formData);
  if (!checked.value) return { problems: checked.problems };
  if (checked.value.email && !(await emailDomainExists(checked.value.email))) {
    return { problems: { [company ? 'contact' : 'email']: 'email_domain' } };
  }

  // The database functions name their arguments after the fields.
  const args = Object.fromEntries(Object.entries(checked.value).map(([key, value]) => [`p_${key}`, value]));
  const { data: created, error } = await createAdminClient().rpc(
    company ? 'career_fair_register_company' : 'career_fair_register_student',
    { p_project: projectId, p_locale: locale, ...args },
  );
  if (error) {
    if (error.hint === 'registration_closed') return { error: t('registration_closed') };
    // The code only: the message can quote the row, which is personal data.
    console.error('career fair registration failed', error.code);
    return { error: t('unexpected') };
  }
  if (!created) return { done: 'already' };

  // Into the registrations Google Sheet (0080), after the person is answered.
  if (company) {
    const value = checked.value as CompanyInput;
    kickCareerFairAppend(projectId, {
      kind: 'company',
      company_name: value.company_name,
      reach: value.phone ?? value.email ?? '',
    });
  } else {
    kickCareerFairAppend(projectId, { kind: 'student', phone: (checked.value as StudentInput).phone });
  }
  return { done: 'created' };
}
