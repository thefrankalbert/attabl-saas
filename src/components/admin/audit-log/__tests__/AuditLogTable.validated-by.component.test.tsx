// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/fr-FR.json';
import AuditLogTable from '../AuditLogTable';
import type { AuditLogEntry } from '../types';

afterEach(cleanup);

const entry = (action: string, metadata: Record<string, unknown> | null): AuditLogEntry => ({
  id: `log-${action}`,
  created_at: '2026-12-04T10:00:00.000Z',
  user_email: 'caisse@test.local',
  user_role: 'cashier',
  action,
  entity_type: 'order',
  entity_id: null,
  old_data: null,
  new_data: null,
  metadata,
});

const renderTable = (logs: AuditLogEntry[]) =>
  render(
    <NextIntlClientProvider locale="fr-FR" messages={messages}>
      <AuditLogTable logs={logs} />
    </NextIntlClientProvider>,
  );

// Lot 3 : "Valide par" n'est affiche que pour les deux actions ecrites par la
// base. Un champ approbateur_nom sur une autre ligne ne doit rien afficher.
describe('AuditLogTable - Valide par', () => {
  it.each(['manager_override_used', 'manager_override_granted'])(
    'affiche le responsable pour %s',
    (action) => {
      renderTable([entry(action, { approbateur_nom: 'Moussa Kabore' })]);
      expect(screen.getAllByText('Validé par Moussa Kabore').length).toBeGreaterThan(0);
    },
  );

  it.each(['update', 'order_cancelled', 'manager_code_failed'])(
    "n'affiche rien pour %s, meme avec approbateur_nom",
    (action) => {
      renderTable([entry(action, { approbateur_nom: 'Moussa Kabore' })]);
      expect(screen.queryByText(/Validé par/)).toBeNull();
    },
  );
});
