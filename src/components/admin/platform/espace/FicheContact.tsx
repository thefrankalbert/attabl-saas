'use client';

import { Call02Icon, Location01Icon, Mail01Icon, UserIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import type { Client } from './client';
import { Carte, TitreCarte } from './morceaux';
import { useMots } from './use-mots';

const LIEN =
  'truncate rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-text/40 max-md:flex max-md:min-h-11 max-md:items-center';

/** Qui joindre. Une ligne absente est une information que le restaurant n'a pas donnee. */
export function FicheContact({ client }: { client: Client }) {
  const { t } = useMots();
  const { phone, email } = client.due.contact;
  const lieu = [client.ville, client.ville && client.tenant.country].filter(Boolean).join(', ');
  const lignes: { icone: IconSvgElement; mot: string | null; href?: string }[] = [
    {
      icone: UserIcon,
      mot: client.gerant && t('contact.gerant', { nom: client.gerant }),
    },
    { icone: Call02Icon, mot: phone, href: phone ? `tel:${phone.replace(/ /g, '')}` : undefined },
    { icone: Mail01Icon, mot: email, href: email ? `mailto:${email}` : undefined },
    { icone: Location01Icon, mot: lieu || null },
  ];
  const connues = lignes.filter((l) => l.mot);
  return (
    <Carte>
      <TitreCarte>{t('contact.titre')}</TitreCarte>
      <ul className="space-y-2.5 px-4 pb-4 max-md:space-y-1">
        {connues.length === 0 && (
          <li className="text-[13px] text-app-text-muted">{t('contact.rien')}</li>
        )}
        {connues.map(({ icone, mot, href }) => (
          <li
            key={mot}
            className="flex items-center gap-2.5 text-[13px] max-md:min-h-8 max-md:text-sm"
          >
            <HugeiconsIcon
              icon={icone}
              strokeWidth={1.8}
              className="size-4 shrink-0 text-app-text-muted"
              aria-hidden
            />
            {href ? (
              <a href={href} className={LIEN} title={mot ?? undefined} data-troncature-voulue="">
                {mot}
              </a>
            ) : (
              <span className="truncate" title={mot ?? undefined} data-troncature-voulue="">
                {mot}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Carte>
  );
}
