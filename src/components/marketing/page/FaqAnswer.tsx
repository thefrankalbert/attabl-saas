'use client';

import * as React from 'react';
import { Content } from '@radix-ui/react-accordion';

/**
 * Reponse de FAQ presente dans le HTML servi meme repliee (elle est declaree en
 * JSON-LD), contrairement a `AccordionContent` qui la retire du document.
 * Fermee: hauteur nulle et `invisible`, donc ni vue, ni focalisable, ni lue.
 * La transition est sur les enfants: Radix met a zero celle du bloc externe.
 */
export function FaqAnswer({ className, children }: React.PropsWithChildren<{ className: string }>) {
  return (
    <Content forceMount className="group text-sm data-[state=closed]:invisible">
      <div className="visible grid grid-rows-[1fr] transition-[grid-template-rows,visibility] duration-200 ease-out group-data-[state=closed]:invisible group-data-[state=closed]:grid-rows-[0fr]">
        <div className="min-h-0 overflow-hidden">
          <div className={className}>{children}</div>
        </div>
      </div>
    </Content>
  );
}
