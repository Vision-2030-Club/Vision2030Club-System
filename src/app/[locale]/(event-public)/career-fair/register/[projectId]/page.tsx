import Image from 'next/image';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { LocaleSwitch } from '@/components/LocaleSwitch';
import { NavIcon } from '@/components/NavIcons';
import { Alert } from '@/components/ui';
import { Link } from '@/i18n/navigation';
import { KINDS } from '@/lib/careerFair/validate';
import { FairContact } from './FairContact';
import { loadFair } from './fair';

/**
 * The career fair's public registration (0079): /career-fair/register/<club
 * project id>. The club's logo, then two squares, companies above students,
 * each leading to its form. The heading carries the component's public name
 * from the catalog (`careerFair.name`), not the project's, and the club's contact links at the foot.
 */
export default async function CareerFairRegisterPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('careerFair');
  const tApp = await getTranslations('app');
  const fair = await loadFair(projectId);

  return (
    <div className="flex min-h-dvh flex-col px-4 pb-10 pt-3">
      <div className="flex justify-end">
        <LocaleSwitch />
      </div>
      <main className="m-auto flex w-full max-w-md flex-col items-center text-center">
        <Image
          src="/brand/logo-vertical.png"
          alt={tApp('name')}
          width={274}
          height={280}
          priority
          className="h-32 w-auto"
        />
        <h1 className="mt-5 text-balance text-2xl font-semibold tracking-tight text-ink">
          {fair ? t('register.title', { name: t('name') }) : t('name')}
        </h1>
        {fair?.registration_open ? (
          <>
            <ul className="mt-7 space-y-5">
              {KINDS.map((kind) => (
                <li key={kind}>
                  <Link
                    href={`/career-fair/register/${projectId}/${kind}`}
                    className="group flex size-52 flex-col items-center justify-center rounded-2xl border border-line bg-surface p-4 shadow-sm transition-[border-color,box-shadow] duration-150 hover:border-brand-500 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                  >
                    <span className="grid size-16 place-items-center rounded-full bg-brand-50 text-brand-600 transition-colors duration-150 group-hover:bg-brand-600 group-hover:text-white">
                      <NavIcon name={kind} className="size-8" />
                    </span>
                    <span className="mt-4 text-xl font-semibold text-ink">{t(`register.${kind}.option`)}</span>
                    <span className="mt-1 text-sm text-ink-muted">{t(`register.${kind}.hint`)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="mt-5 w-full">
            <Alert tone="warn">{fair ? t('register.closed') : t('register.notFound')}</Alert>
          </div>
        )}
        <FairContact />
      </main>
    </div>
  );
}
