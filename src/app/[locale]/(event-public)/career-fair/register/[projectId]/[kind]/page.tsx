import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Alert, Card, PageHeader } from '@/components/ui';
import { KINDS } from '@/lib/careerFair/validate';
import { EventFrame } from '../../../../EventFrame';
import { FairContact } from '../FairContact';
import { loadFair } from '../fair';
import { RegisterForm } from './RegisterForm';

/** One of the career fair's two forms (0079): `company` or `student`. */
export default async function CareerFairFormPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; kind: string }>;
}) {
  const { locale, projectId, kind: segment } = await params;
  setRequestLocale(locale);
  const kind = KINDS.find((known) => known === segment);
  if (!kind) notFound();

  const t = await getTranslations('careerFair');
  const fair = await loadFair(projectId);

  return (
    <EventFrame theme={null} name={fair ? (locale === 'ar' ? fair.name_ar : fair.name_en) : t('name')}>
      {fair ? (
        <>
          <PageHeader
            back={{ href: `/career-fair/register/${projectId}`, label: t('register.back') }}
            title={t(`register.${kind}.title`)}
          />
          {fair.registration_open ? (
            <Card>
              <RegisterForm kind={kind} projectId={projectId} locale={locale} />
            </Card>
          ) : (
            <Alert tone="warn">{t('register.closed')}</Alert>
          )}
        </>
      ) : (
        <Alert tone="warn">{t('register.notFound')}</Alert>
      )}
      <FairContact />
    </EventFrame>
  );
}
