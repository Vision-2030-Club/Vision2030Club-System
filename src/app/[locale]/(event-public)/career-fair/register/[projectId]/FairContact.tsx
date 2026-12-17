import { getTranslations } from 'next-intl/server';
import { NavIcon } from '@/components/NavIcons';

/** The club's public contact for the fair: the number opens WhatsApp, the address opens the mail app. */
const WHATSAPP = { href: 'https://wa.me/966559708027', shown: '+966 55 970 8027' };
const EMAIL = 'VisionClub2030@ksu.edu.sa';

const LINK =
  'inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600';

/** The foot of the career fair's public pages (0079). */
export async function FairContact() {
  const t = await getTranslations('careerFair.register');
  return (
    <footer className="mt-10 w-full text-center">
      <p className="text-xs text-ink-muted">{t('contactUs')}</p>
      <ul className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <li>
          <a
            href={WHATSAPP.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${t('whatsapp')} ${WHATSAPP.shown}`}
            className={LINK}
          >
            <NavIcon name="chat" className="size-4 shrink-0" />
            <span dir="ltr">{WHATSAPP.shown}</span>
          </a>
        </li>
        <li>
          <a href={`mailto:${EMAIL}`} aria-label={`${t('email')} ${EMAIL}`} className={LINK}>
            <NavIcon name="mail" className="size-4 shrink-0" />
            <span dir="ltr">{EMAIL}</span>
          </a>
        </li>
      </ul>
    </footer>
  );
}
