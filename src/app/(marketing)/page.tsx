import type { Metadata } from 'next';
import { HeroScene } from '@/components/marketing/home/HeroScene';
import { HomeMotion } from '@/components/marketing/home/HomeMotion';
import { HomeHero } from '@/components/marketing/home/HomeHero';
import { HomeMosaic } from '@/components/marketing/home/HomeMosaic';
import { HomeRange } from '@/components/marketing/home/HomeRange';
import { HomeScreens } from '@/components/marketing/home/HomeScreens';
import { HomeLocal } from '@/components/marketing/home/HomeLocal';
import { HomeAudience } from '@/components/marketing/home/HomeAudience';
import { PricingTeaser } from '@/components/marketing/home/PricingTeaser';
import { HomeFaq } from '@/components/marketing/home/HomeFaq';
import { FinalCta } from '@/components/marketing/home/FinalCta';
import '@/components/marketing/home/home-motion.css';

export const revalidate = 3600; // ISR: regenerate every hour

export const metadata: Metadata = {
  alternates: { canonical: '/' },
  title: 'Attabl - Caisse et stock pour restaurants, hôtels et fast-foods',
  description:
    "Votre caisse, vos commandes et vos stocks dans une seule application, pensée pour les restaurants, hôtels et fast-foods d'Afrique francophone. Essai 14 jours sans carte.",
  openGraph: {
    title: 'Attabl - Caisse et stock pour restaurants, hôtels et fast-foods',
    description:
      'Votre caisse, vos commandes et vos stocks dans une seule application. Essai gratuit 14 jours, sans carte bancaire.',
    type: 'website',
  },
};

export default function HomePage() {
  return (
    // text-pretty (herite): pas de mot seul sur la derniere ligne sur telephone.
    // `contents`: aucune boite ajoutee, la mise en page ne bouge pas.
    <div className="contents text-pretty [&_:is(h1,h2,h3)]:text-balance max-sm:[&_:is(p,li)]:text-balance">
      <HeroScene>
        <HomeHero />
        <HomeMosaic />
      </HeroScene>
      <HomeMotion>
        <HomeRange />
        <HomeScreens />
        <HomeLocal />
        <HomeAudience />
        <PricingTeaser />
        <HomeFaq />
        <FinalCta />
      </HomeMotion>
    </div>
  );
}
