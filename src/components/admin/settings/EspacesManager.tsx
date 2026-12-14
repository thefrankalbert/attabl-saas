'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft01Icon,
  LockIcon,
  PencilEdit01Icon,
  PlusSignIcon,
  PowerIcon,
  RotateLeft01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  actionCreateVenue,
  actionRenameVenue,
  actionDeactivateVenue,
  actionReactivateVenue,
} from '@/app/actions/venues';
import { PlanLimitBanner } from '@/components/admin/PlanLimitBanner';

export type EspaceRow = {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  tableCount: number;
};

interface EspacesManagerProps {
  espaces: EspaceRow[];
  /** Nombre max autorise par le plan (-1 = illimite). */
  maxEspaces: number;
  /** Nombre d espaces actifs (compte pour le paywall). */
  activeCount: number;
  /** URL de l abonnement pour l upsell. */
  subscriptionUrl: string;
  /** URL de retour vers la racine des parametres. */
  backUrl: string;
}

export function EspacesManager({
  espaces,
  maxEspaces,
  activeCount,
  subscriptionUrl,
  backUrl,
}: EspacesManagerProps) {
  const t = useTranslations('espaces');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');

  const atLimit = maxEspaces !== -1 && activeCount >= maxEspaces;
  const activeEspaces = espaces.filter((e) => e.is_active);
  // "Principal" = le plus ancien espace ACTIF (aucune colonne is_default en base).
  const activeSorted = activeEspaces.toSorted(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
  const principalId = activeSorted[0]?.id;

  function handleAdd() {
    startTransition(async () => {
      const res = await actionCreateVenue({ name: addName });
      if (res.success) {
        toast.success(t('toastCreated'));
        setAddOpen(false);
        setAddName('');
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleRename() {
    if (!renameId) return;
    startTransition(async () => {
      const res = await actionRenameVenue({ id: renameId, name: renameName });
      if (res.success) {
        toast.success(t('toastRenamed'));
        setRenameId(null);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleDeactivate(id: string) {
    if (activeEspaces.length < 2) {
      toast.error(t('toastLastSpace'));
      return;
    }
    startTransition(async () => {
      const res = await actionDeactivateVenue({ id });
      if (res.success) {
        toast.success(t('toastDeactivated'));
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleReactivate(id: string) {
    startTransition(async () => {
      const res = await actionReactivateVenue({ id });
      if (res.success) {
        toast.success(t('toastReactivated'));
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-app-text-secondary">
          <Link href={backUrl}>
            <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} size={16} />
            {t('backToSettings')}
          </Link>
        </Button>
        <Button size="sm" onClick={() => setAddOpen(true)} disabled={atLimit || isPending}>
          <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
          {t('add')}
        </Button>
      </div>

      {atLimit && (
        <PlanLimitBanner
          message={t('limitBanner', { max: maxEspaces, count: activeCount })}
          ctaLabel={t('limitBannerCta')}
          href={subscriptionUrl}
        />
      )}

      {espaces.length === 0 ? (
        <AdminEmptyState
          icon={Store01Icon}
          title={t('empty')}
          description={t('emptyHint')}
          action={
            <Button size="sm" onClick={() => setAddOpen(true)} disabled={atLimit || isPending}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
              {t('add')}
            </Button>
          }
        />
      ) : (
        <SectionCard
          icon={Store01Icon}
          title={t('title')}
          contentClassName="px-0 pb-2"
          headingLevel="h2"
        >
          <p className="-mt-2 mb-2 px-6 text-xs text-app-text-muted">{t('subtitle')}</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={HEAD_CLS}>{t('colName')}</TableHead>
                <TableHead className={cn(HEAD_CLS, 'hidden sm:table-cell')}>
                  {t('colTables')}
                </TableHead>
                <TableHead className={HEAD_CLS}>{t('colStatus')}</TableHead>
                <TableHead className={HEAD_CLS}>
                  <span className="sr-only">{t('colActions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {espaces.map((e) => (
                <TableRow key={e.id} className={cn(!e.is_active && 'opacity-60')}>
                  <TableCell className={`${CELL_CLS} font-medium text-app-text`}>
                    {e.name}
                  </TableCell>
                  <TableCell className={cn(CELL_CLS, 'hidden tabular-nums sm:table-cell')}>
                    {t('tablesCount', { count: e.tableCount })}
                  </TableCell>
                  <TableCell className={CELL_CLS}>
                    {!e.is_active ? (
                      <Badge variant="muted">{t('inactive')}</Badge>
                    ) : e.id === principalId ? (
                      <Badge variant="info">{t('principal')}</Badge>
                    ) : (
                      <Badge variant="success">{t('active')}</Badge>
                    )}
                  </TableCell>
                  <TableCell className={CELL_CLS}>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t('rename')}
                        onClick={() => {
                          setRenameId(e.id);
                          setRenameName(e.name);
                        }}
                        disabled={isPending}
                      >
                        <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} size={16} />
                        <span className="hidden sm:inline">{t('rename')}</span>
                      </Button>
                      {e.is_active ? (
                        activeEspaces.length < 2 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled
                            aria-label={t('required')}
                          >
                            <HugeiconsIcon icon={LockIcon} strokeWidth={1.5} size={16} />
                            <span className="hidden sm:inline">{t('required')}</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t('deactivate')}
                            onClick={() => handleDeactivate(e.id)}
                            disabled={isPending}
                          >
                            <HugeiconsIcon icon={PowerIcon} strokeWidth={1.5} size={16} />
                            <span className="hidden sm:inline">{t('deactivate')}</span>
                          </Button>
                        )
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={t('reactivate')}
                          onClick={() => handleReactivate(e.id)}
                          disabled={isPending || atLimit}
                          title={atLimit ? t('reactivateLimit') : undefined}
                        >
                          <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={1.5} size={16} />
                          <span className="hidden sm:inline">{t('reactivate')}</span>
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SectionCard>
      )}

      {/* Dialog Ajouter */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('newSpace')}</DialogTitle>
            <DialogDescription>{t('newSpaceHint')}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Row label={t('nameLabel')} htmlFor="espace-name">
              <Input
                id="espace-name"
                value={addName}
                onChange={(ev) => setAddName(ev.target.value)}
                placeholder={t('namePlaceholder')}
                maxLength={60}
              />
            </Row>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddOpen(false)}
              disabled={isPending}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAdd}
              disabled={isPending || addName.trim().length === 0}
            >
              {t('create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Renommer */}
      <Dialog open={renameId !== null} onOpenChange={(o) => !o && setRenameId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('renameSpace')}</DialogTitle>
            <DialogDescription>{t('renameHint')}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Row label={t('nameLabel')} htmlFor="espace-rename">
              <Input
                id="espace-rename"
                value={renameName}
                onChange={(ev) => setRenameName(ev.target.value)}
                maxLength={60}
              />
            </Row>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRenameId(null)}
              disabled={isPending}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleRename}
              disabled={isPending || renameName.trim().length === 0}
            >
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
