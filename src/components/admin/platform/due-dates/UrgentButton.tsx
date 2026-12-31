'use client';

import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DISCRET } from '../espace/morceaux';

/**
 * Bouton principal d'une ligne. Urgent : un reflet le traverse trois fois a
 * l'ouverture (moins de 5 s), puis s'arrete. Rien si l'appareil demande moins
 * d'animations : le bouton et les mots suffisent.
 */
export function UrgentButton({
  urgent,
  rank,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { urgent: boolean; rank: number }) {
  return (
    <Button
      variant="ghost"
      className={cn(DISCRET, 'relative h-11 overflow-hidden lg:h-9 lg:text-[13px]', className)}
      {...props}
    >
      {children}
      {urgent && (
        // Le reflet est coupe par sa propre boite : il n'elargit pas celle du bouton.
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden"
        >
          <motion.span
            className="absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-foreground/10"
            initial={{ x: '-150%' }}
            animate={{ x: '450%' }}
            transition={{
              duration: 0.8,
              ease: 'easeInOut',
              delay: 0.4 + rank * 0.12,
              repeat: 2,
              repeatDelay: 0.6,
            }}
          />
        </span>
      )}
    </Button>
  );
}
