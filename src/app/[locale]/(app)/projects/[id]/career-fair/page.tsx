import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ActionForm } from '@/components/ActionForm';
import { StatTile } from '@/components/charts/BarList';
import { Alert, Badge, Card, EmptyState, PageHeader } from '@/components/ui';
import type { CareerFairOverview } from '@/lib/careerFair/types';
import { FAIR_UNIVERSITIES } from '@/lib/careerFair/universities';
import { formatDate, localized } from '@/lib/format';
import { getCredentials, isGoogleConfigured } from '@/lib/google/auth';
import { getMyComponentAccess } from '@/lib/interviews/access';
import { qrDataUrls } from '@/lib/links';
import { siteUrl } from '@/lib/site';
import { createClient } from '@/lib/supabase/server';
import { CopyField } from '../interviews/CopyField';
import { setRegistrationAction, syncSheetAction } from './actions';

/**
 * The Career Fair component (0079): the public registration link and its QR
 * code, opening and closing it, the registrations Google Sheet (0080), and
 * the companies and students registered so far.
 *
 * Managers (the project's PMs and the Presidency) do everything. The HR team
 * reads it all, without the buttons. The project's other members see the
 * counts and the link only: the database does not send them the rest (0080).
 */
export default async function CareerFairPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);

  const access = (await getMyComponentAccess()).find(
    (row) => row.project_id === id && row.component_key === 'career_fair',
  );
  if (access?.role !== 'manager' && access?.role !== 'hr' && access?.role !== 'member') notFound();
  const manager = access.role === 'manager';
  const reader = manager || access.role === 'hr';

  const t = await getTranslations('careerFair');
  const tUniversities = await getTranslations('careerFair.universities');
  const supabase = await createClient();
  const [{ data, error }, { data: project }, google] = await Promise.all([
    supabase.rpc('career_fair_overview', { p_project: id }),
    // The HR team may open this page without being able to see the project's own.
    supabase.from('projects').select('id').eq('id', id).maybeSingle(),
    // Which Google account owns the sheet (the IT team's), for the hint.
    reader && isGoogleConfigured() ? getCredentials().catch(() => null) : Promise.resolve(null),
  ]);
  const googleEmail = google?.google_email ?? null;

  const header = (
    <PageHeader
      back={project ? { href: `/projects/${id}?details=1`, label: t('manage.projectDetails') } : undefined}
      title={t('name')}
      description={localized(access, 'name', locale)}
    />
  );
  if (error || !data) {
    return (
      <>
        {header}
        <Alert tone="warn">{t('manage.notReady')}</Alert>
      </>
    );
  }

  const { registration_open: open, sheet_url: sheetUrl, companies, students } = data as CareerFairOverview;
  const counts = {
    companies: data.company_count ?? companies?.length ?? 0,
    sponsors: data.sponsorship_count ?? companies?.filter((c) => c.sponsorship).length ?? 0,
    students: data.student_count ?? students?.length ?? 0,
  };
  const link = `${siteUrl()}/${locale}/career-fair/register/${id}`;
  const qr = await qrDataUrls(link);
  const universityName = (key: string, other: string | null) => {
    const known = FAIR_UNIVERSITIES.find((u) => u === key);
    return other ?? (known ? tUniversities(known) : key);
  };

  return (
    <div className="space-y-6">
      {header}

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t('manage.companies')} value={String(counts.companies)} />
        <StatTile
          label={t('manage.sponsorshipRequests')}
          value={String(counts.sponsors)}
        />
        <StatTile label={t('manage.students')} value={String(counts.students)} />
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold text-ink">{t('manage.link')}</h2>
          <Badge tone={open ? 'ok' : 'neutral'}>{open ? t('manage.open') : t('manage.closed')}</Badge>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {/* A data URL made on the server: nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qr.svg}
            alt={t('manage.qrAlt')}
            width={144}
            height={144}
            className="size-36 shrink-0 rounded-lg border border-line"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <CopyField label={t('manage.link')} value={link} />
            <a
              href={qr.png}
              download="career-fair-registration-qr.png"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              {t('manage.qrDownload')}
            </a>
            {manager ? (
              <ActionForm
                action={setRegistrationAction}
                submitLabel={open ? t('manage.closeAction') : t('manage.openAction')}
                variant={open ? 'secondary' : 'primary'}
              >
                <input type="hidden" name="project_id" value={id} />
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="open" value={open ? 'false' : 'true'} />
              </ActionForm>
            ) : null}
          </div>
        </div>
      </Card>

      {companies && students ? (
        <>
          <Card className="space-y-3">
            <div>
              <h2 className="font-semibold text-ink">{t('manage.sheet')}</h2>
              {sheetUrl ? (
                <p className="mt-1 break-all text-sm" dir="ltr">
                  <a href={sheetUrl} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                    {sheetUrl}
                  </a>
                </p>
              ) : (
                <p className="mt-1 text-sm text-ink-muted">{t('manage.sheetNone')}</p>
              )}
              <p className="mt-1 text-xs text-ink-muted">{t('manage.sheetHint')}</p>
              {googleEmail ? (
                <p className="mt-1 text-xs text-ink-muted">
                  {t('manage.sheetOwner')}{' '}
                  <span className="ltr-nums" dir="ltr">
                    {googleEmail}
                  </span>
                </p>
              ) : manager ? (
                <p className="mt-1 text-xs text-ink-muted">{t('manage.sheetNotConnected')}</p>
              ) : null}
            </div>
            {manager ? (
              <ActionForm action={syncSheetAction} submitLabel={t('manage.sheetSync')} variant="secondary">
                <input type="hidden" name="project_id" value={id} />
                <input type="hidden" name="locale" value={locale} />
              </ActionForm>
            ) : null}
          </Card>

          <section className="space-y-3">
            <h2 className="font-semibold text-ink">{t('manage.companies')}</h2>
            {companies.length === 0 ? (
              <EmptyState>{t('manage.noCompanies')}</EmptyState>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface shadow-sm">
                {companies.map((company) => (
                  <li key={company.id} className="space-y-1 p-4 text-sm text-ink-muted">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-base font-semibold text-ink">{company.company_name}</span>
                      {company.sponsorship ? <Badge tone="brand">{t('manage.wantsSponsorship')}</Badge> : null}
                      <span className="ms-auto text-xs">{formatDate(company.created_at, locale)}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>{company.contact_name}</span>
                      <span className="ltr-nums break-all" dir="ltr">
                        {company.phone ?? company.email}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold text-ink">{t('manage.students')}</h2>
            {students.length === 0 ? (
              <EmptyState>{t('manage.noStudents')}</EmptyState>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface shadow-sm">
                {students.map((student) => (
                  <li key={student.id} className="space-y-1 p-4 text-sm text-ink-muted">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-base font-semibold text-ink">{student.name}</span>
                      <span className="ms-auto text-xs">{formatDate(student.created_at, locale)}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>{universityName(student.university, student.university_other)}</span>
                      <span className="ltr-nums" dir="ltr">
                        {student.phone}
                      </span>
                      <span className="ltr-nums break-all" dir="ltr">
                        {student.email}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <Alert tone="info">{t('manage.countsOnly')}</Alert>
      )}
    </div>
  );
}
