import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Alert } from '@/components/ui';
import { Link } from '@/i18n/navigation';
import { KINDS } from '@/lib/careerFair/validate';
import { EventFrame } from '../../../EventFrame';
import { loadFair } from './fair';

/**
 * The career fair's public registration (0079): /career-fair/register/<club
 * project id>. Two choices, company or student, each leading to its form.
 */
export default async function CareerFairRegisterPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('careerFair');
  const fair = await loadFair(projectId);

  if (!fair) {
    return (
      <EventFrame theme={null} name={t('name')}>
        <Alert tone="warn">{t('register.notFound')}</Alert>
      </EventFrame>
    );
  }

  const name = locale === 'ar' ? fair.name_ar : fair.name_en;
  return (
    <EventFrame theme={null} name={name}>
      <h1 className="text-balance text-2xl font-semibold tracking-tight text-ink">{t('register.title', { name })}</h1>
      {fair.registration_open ? (
        <>
          <p className="mt-2 text-sm text-ink-muted">{t('register.choose')}</p>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {KINDS.map((kind) => (
              <li key={kind}>
                <Link
                  href={`/career-fair/register/${projectId}/${kind}`}
                  className="flex h-full min-h-32 flex-col justify-center rounded-xl border border-line bg-surface p-6 shadow-sm transition-colors hover:border-brand-500 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  <span className="text-xl font-semibold text-brand-700">{t(`register.${kind}.option`)}</span>
                  <span className="mt-1 text-sm text-ink-muted">{t(`register.${kind}.hint`)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="mt-5">
          <Alert tone="warn">{t('register.closed')}</Alert>
        </div>
      )}
    </EventFrame>
  );
}
