import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { AnimatedWords } from './AnimatedWords';

// Captures reelles de l'application sur un restaurant de demonstration local
// (docs/captures-experience/). Aucune donnee d'un vrai client.
const SHOTS = [
  { key: 'caisse', src: '/marketing/home/captures/caisse.webp', width: 1600, height: 1000 },
  { key: 'cuisine', src: '/marketing/home/captures/cuisine.webp', width: 1600, height: 1000 },
  { key: 'rapport', src: '/marketing/home/captures/rapport.webp', width: 1600, height: 1000 },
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
        <div className="mt-12 grid gap-10 lg:grid-cols-3 lg:gap-8">
          {SHOTS.map((shot) => (
            <figure key={shot.key} data-monte>
              <Image
                src={shot.src}
                alt={t(`${shot.key}.alt`)}
                width={shot.width}
                height={shot.height}
                sizes="(min-width: 1024px) 33vw, 100vw"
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
