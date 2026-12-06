import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AnimatedWords } from './AnimatedWords';
import { CtaTrail } from './CtaTrail';
import { RotatingWord, RotationProvider, RotationToggle } from './RotatingWord';
import { WHATSAPP_LINK } from './whatsapp';

export async function FinalCta() {
  const t = await getTranslations('marketing.home.finalCta');
  const [before, after = ''] = (t.raw('title') as string).split('{type}');
  const types = Object.values(t.raw('types') as Record<string, string>);

  return (
    <RotationProvider>
      <CtaTrail>
        <Image
          src="/marketing/home/pour-qui/salle.webp"
          alt=""
          fill
          sizes="100vw"
          className="-z-20 object-cover"
        />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-black/70" />
        <div className="relative z-10 px-5 py-20 text-center lg:py-48">
          <div data-zone-texte className="mx-auto w-fit max-w-full">
            <h2
              data-mots
              id="fin-titre"
              className="mx-auto max-w-[26ch] text-balance font-titre text-[40px] leading-[1.03] tracking-[-0.015em] sm:text-[60px]"
            >
              <AnimatedWords text={before} masked />{' '}
              <span className="home-mot-masque home-ligne-mot">
                <span data-mot className="home-mot">
                  <RotatingWord words={types} />
                </span>
              </span>{' '}
              <AnimatedWords text={after} masked />
            </h2>
            <p className="mt-5 text-[17px] text-white/85">{t('subtitle')}</p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/signup"
                className="inline-flex h-11 items-center justify-center rounded-full bg-white px-6 text-[16px] font-medium text-encre hover:bg-white/90 max-sm:w-full"
              >
                {t('ctaPrimary')}
              </Link>
              <a
                href={WHATSAPP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center rounded-full border border-white/50 px-6 text-[16px] font-medium hover:border-white max-sm:w-full"
              >
                {t('whatsapp')}
              </a>
            </div>
          </div>
        </div>
        <RotationToggle pause={t('pause')} play={t('play')} />
      </CtaTrail>
    </RotationProvider>
  );
}
