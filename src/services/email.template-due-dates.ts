import { escapeHtml, FOOTER, wrap, card, cta } from './email.render';
import type { EmailContent } from './email.templates';
import type { DueSummaryEmailData } from './email.types';

/** Resume du matin pour l'equipe ATTABL : qui doit payer, qui est en retard. */
export function buildDueSummaryEmail({ groups, consoleUrl }: DueSummaryEmailData): EmailContent {
  const count = groups.reduce((n, g) => n + g.lines.length, 0);
  const title = `${count} échéance${count > 1 ? 's' : ''} à regarder`;
  const subject = `ATTABL - ${title}`;
  const blocks = groups
    .map(
      (
        g,
      ) => `<p style="margin:0 0 8px;font-size:15px;font-weight:600;color:#111827;">${escapeHtml(g.title)}</p>
          <ul style="margin:0 0 20px;padding-left:18px;font-size:15px;line-height:1.6;color:#4b5563;">${g.lines.map((l) => `<li style="margin:0 0 4px;">${escapeHtml(l)}</li>`).join('')}</ul>`,
    )
    .join('');
  const html = wrap(
    subject,
    card(
      `<p style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(title)}</p>
          ${blocks}
          ${cta(consoleUrl, 'Ouvrir la console')}`,
    ),
  );
  const text = `${subject}\n\n${groups
    .map((g) => `${g.title}\n${g.lines.map((l) => `- ${l}`).join('\n')}`)
    .join('\n\n')}\n\n${consoleUrl}\n\n${FOOTER}`;
  return { subject, html, text };
}
