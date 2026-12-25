import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AnimatedWords } from './AnimatedWords';
import { CtaTrail } from './CtaTrail';
import { RotatingWord, RotationProvider, RotationToggle } from './RotatingWord';
import { WHATSAPP_LINK } from './whatsapp';

export async function FinalCta() {
  const t = await getTranslations('marketing.home.finalCta');
  // Trois lignes fixes (une par "\n") ; seul le mot de la premiere defile.
  const lines = (t.raw('title') as string).split('\n');
  const types = Object.values(t.raw('types') as Record<string, string>);

  return (
    <RotationProvider>
      <CtaTrail imageAlt={t('imageAlt')}>
        <div className="mx-auto flex min-h-[640px] max-w-[1440px] flex-col justify-end px-5 pt-40 pb-20 text-left lg:min-h-[760px] lg:px-8 lg:pb-24">
          <div data-zone-texte className="w-fit max-w-full">
            <h2
              data-mots
              id="fin-titre"
              className="font-titre text-[clamp(22px,7.1vw,72px)] leading-[1.08] tracking-[-0.015em] whitespace-nowrap"
            >
              {lines.map((line) => {
                const [before, after] = line.split('{type}');
                return (
                  <span key={line} className="block">
                    <AnimatedWords text={before} masked />
                    {after !== undefined && (
                      <>
                        {' '}
                        <span className="home-mot-masque">
                          <span data-mot className="home-mot">
                            <RotatingWord words={types} />
                          </span>
                        </span>{' '}
                        <AnimatedWords text={after} masked />
                      </>
                    )}
                  </span>
                );
              })}
            </h2>
            <p className="mt-5 text-[17px] text-white/85">{t('subtitle')}</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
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
