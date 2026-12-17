'use client';

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Alert, Button, Input, Label, Select } from '@/components/ui';
import { FAIR_UNIVERSITIES } from '@/lib/careerFair/universities';
import { checkCompany, checkStudent, type Kind, type Problems } from '@/lib/careerFair/validate';
import { registerAction, type RegisterState } from './actions';

/**
 * The career fair's company and student forms (0079).
 *
 * Every wrong field is marked at once, under the field, with the same rules
 * the server applies. The submit is sent from onSubmit rather than by the
 * form's own action, because React resets a form after its action runs and
 * the person would lose what they typed.
 */
export function RegisterForm({ kind, projectId, locale }: { kind: Kind; projectId: string; locale: string }) {
  const t = useTranslations('careerFair');
  const tUniversities = useTranslations('careerFair.universities');
  // By name in the reader's language, with "Other" last.
  const universities = FAIR_UNIVERSITIES.map((key) => ({ key, label: tUniversities(key) })).sort(
    (a, b) => Number(a.key === 'other') - Number(b.key === 'other') || a.label.localeCompare(b.label, locale),
  );
  const [university, setUniversity] = useState('');
  const [problems, setProblems] = useState<Problems>({});
  const [state, formAction, pending] = useActionState<RegisterState, FormData>(async (previous, formData) => {
    try {
      const result = await registerAction(previous, formData);
      setProblems(result.problems ?? {});
      return result;
    } catch {
      return { error: t('errors.network') };
    }
  }, {});

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const found = (kind === 'company' ? checkCompany(formData) : checkStudent(formData)).problems ?? {};
    setProblems(found);
    const first = Array.from(form.elements).find((el) => (el.getAttribute('name') ?? '') in found);
    if (first instanceof HTMLElement) {
      first.focus();
      return;
    }
    startTransition(() => formAction(formData));
  };

  if (state.done) {
    return (
      <div role="status">
        <Alert tone={state.done === 'created' ? 'ok' : 'info'}>
          {state.done === 'already' ? t('register.already') : t(`register.${kind}.done`)}
        </Alert>
      </div>
    );
  }

  /** What every field shares: its id, its name, and its problem for screen readers. */
  const field = (name: string) => ({
    id: name,
    name,
    'aria-required': true,
    'aria-invalid': name in problems,
    'aria-describedby': name in problems ? `${name}-problem` : undefined,
  });
  const row = (name: string, control: ReactNode, hint?: string) => (
    <div>
      <Label htmlFor={name}>{t(`register.fields.${name}`)}</Label>
      {control}
      {problems[name] ? (
        <p id={`${name}-problem`} className="mt-1 text-sm text-danger">
          {t(`errors.${problems[name]}`)}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="locale" value={locale} />
      {/* Hidden from people, tempting to bots. */}
      <div aria-hidden="true" className="absolute -start-[9999px] size-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      {kind === 'company' ? (
        <>
          {row('company_name', <Input {...field('company_name')} maxLength={200} autoComplete="organization" />)}
          {row('contact_name', <Input {...field('contact_name')} maxLength={200} autoComplete="name" />)}
          {row(
            'contact',
            <Input {...field('contact')} dir="ltr" maxLength={254} autoCapitalize="none" spellCheck={false} />,
            t('register.contactHint'),
          )}
          <fieldset aria-describedby={problems.sponsorship ? 'sponsorship-problem' : undefined}>
            <legend className="mb-2 text-sm font-medium text-ink">{t('register.fields.sponsorship')}</legend>
            <div className="flex gap-3">
              {(['yes', 'no'] as const).map((value) => (
                <label
                  key={value}
                  className="flex flex-1 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-sm text-ink has-checked:border-brand-500 has-checked:bg-brand-50"
                >
                  <input type="radio" name="sponsorship" value={value} className="size-4 accent-brand-600" />
                  {t(`register.${value}`)}
                </label>
              ))}
            </div>
            {problems.sponsorship ? (
              <p id="sponsorship-problem" className="mt-1 text-sm text-danger">
                {t(`errors.${problems.sponsorship}`)}
              </p>
            ) : null}
          </fieldset>
        </>
      ) : (
        <>
          {row('name', <Input {...field('name')} maxLength={200} autoComplete="name" />)}
          {row(
            'university',
            <Select {...field('university')} value={university} onChange={(e) => setUniversity(e.target.value)}>
              <option value="">{t('register.universityPick')}</option>
              {universities.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>,
          )}
          {university === 'other'
            ? row('university_other', <Input {...field('university_other')} maxLength={200} />)
            : null}
          {row('email', <Input {...field('email')} type="email" dir="ltr" maxLength={254} autoComplete="email" />)}
          {row(
            'phone',
            <Input
              {...field('phone')}
              type="tel"
              dir="ltr"
              maxLength={25}
              autoComplete="tel"
              placeholder="05XXXXXXXX"
            />,
            t('register.phoneHint'),
          )}
        </>
      )}

      {state.error ? (
        <div role="alert">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}

      <Button type="submit" disabled={pending} className="w-full py-3 text-base">
        {pending ? t('register.sending') : t('register.submit')}
      </Button>
    </form>
  );
}
