import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { AnimatedWords } from './AnimatedWords';

// Captures reelles de l'application sur un restaurant de demonstration local
// (scripts/captures-accueil.mjs). Aucune donnee d'un vrai client.
// Deux grandes vignettes en haut (tableau de bord, plan de salle), trois dessous.
const WIDE = { span: 'lg:col-span-3', sizes: '(min-width: 1024px) 50vw, 100vw' };
const THIRD = { span: 'lg:col-span-2', sizes: '(min-width: 1024px) 33vw, 100vw' };
const SHOTS = [
  { key: 'tableau', file: 'tableau-de-bord', ...WIDE },
  { key: 'salle', file: 'salle', ...WIDE },
  { key: 'caisse', file: 'caisse-reel', ...THIRD },
  { key: 'cuisine', file: 'cuisine-reel', ...THIRD },
  { key: 'rapport', file: 'rapport-reel', ...THIRD },
] as const;

export async function HomeScreens() {
  const t = await getTranslations('marketing.home.screens');

  return (
    <section
      className="bg-white py-20 text-encre lg:py-28 dark:bg-nuit dark:text-white"
      aria-labelledby="ecrans-titre"
    >
      <div className="mx-auto max-w-[1440px] px-5 lg:px-8">
        <p className="surtitre text-encre/60 dark:text-white/60">{t('eyebrow')}</p>
        <h2
          data-mots
          id="ecrans-titre"
          className="mt-4 font-titre text-[36px] leading-[1.05] tracking-[-0.015em] sm:text-[52px]"
        >
          <AnimatedWords text={t('title')} masked />
        </h2>
        <div className="mt-12 grid gap-10 lg:grid-cols-6 lg:gap-8">
          {SHOTS.map((shot) => (
            <figure key={shot.key} data-monte className={shot.span}>
              <Image
                src={`/marketing/home/captures/${shot.file}.webp`}
                alt={t(`${shot.key}.alt`)}
                width={1600}
                height={1000}
                sizes={shot.sizes}
                className="h-auto w-full rounded-xl border border-encre/10 dark:border-white/15"
              />
              <figcaption className="mt-4 text-[15px] text-encre/70 dark:text-white/70">
                {t(`${shot.key}.caption`)}
              </figcaption>
            </figure>
          ))}
        </div>
        <p className="mt-8 text-[13px] text-encre/50 dark:text-white/50">{t('note')}</p>
      </div>
    </section>
  );
}
