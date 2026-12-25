'use client';

import { useState } from 'react';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Calendar01Icon,
  Delete02Icon,
  Loading03Icon,
  Megaphone01Icon,
  PencilEdit02Icon,
  PlusSignIcon,
  ViewIcon,
  ViewOffSlashIcon,
} from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import AdminModal from '@/components/admin/AdminModal';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { DatePickerField } from '@/components/ui/date-picker-field';
import { logger } from '@/lib/logger';
import { isoToZonedDay, resolveTenantTimezone, zonedDayBounds } from '@/lib/timezones';
import type { Announcement } from '@/types/admin.types';
import {
  actionCreateAnnouncement,
  actionUpdateAnnouncement,
  actionDeleteAnnouncement,
  actionToggleAnnouncementActive,
} from '@/app/actions/announcements';
import { revalidateMenuCache } from '@/lib/revalidate';

interface AnnouncementsClientProps {
  tenantId: string;
  tenantSlug: string;
  initialAnnouncements: Announcement[];
}

export default function AnnouncementsClient({
  tenantId,
  tenantSlug,
  initialAnnouncements,
}: AnnouncementsClientProps) {
  // Les jours saisis et affiches sont ceux du RESTAURANT, pas de l'appareil:
  // une annonce "a partir du 25" commence a 00:00 chez lui.
  const timeZone = useTimeZone() ?? resolveTenantTimezone({});
  const today = () => isoToZonedDay(new Date().toISOString(), timeZone);
  // Deux bornes au DEBUT du jour: la vitrine compte le jour de fin en entier
  // (listVisibleAnnouncements).
  const dayStart = (day: string) => zonedDayBounds(day, timeZone)?.start ?? day;

  const [announcements, setAnnouncements] = useState<Announcement[]>(initialAnnouncements);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [announcementPendingDelete, setAnnouncementPendingDelete] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState('');
  const [isActive, setIsActive] = useState(true);

  const { toast } = useToast();
  const t = useTranslations('announcements');
  const tc = useTranslations('common');
  const locale = useLocale();

  const resetForm = () => {
    setEditingAnnouncement(null);
    setTitle('');
    setDescription('');
    setStartDate(today());
    setEndDate('');
    setIsActive(true);
  };

  const handleSave = async () => {
    // Un titre fait d'espaces creait une annonce vide (audit 2026-11-10, C-060).
    if (!title.trim() || !startDate) {
      toast({ title: t('fieldsRequired'), variant: 'destructive' });
      return;
    }

    if (endDate && new Date(endDate) < new Date(startDate)) {
      toast({
        title: t('endDateBeforeStartDate'),
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    try {
      const payload = {
        title,
        description: description || null,
        start_date: dayStart(startDate),
        end_date: endDate ? dayStart(endDate) : null,
        is_active: isActive,
      };

      if (editingAnnouncement) {
        const result = await actionUpdateAnnouncement(tenantId, editingAnnouncement.id, payload);
        if (result.error) {
          logger.error('Failed to update announcement', result.error);
          toast({
            title: tc('error'),
            description: result.error,
            variant: 'destructive',
          });
          return;
        }
        setAnnouncements((prev) =>
          prev.map((a) => (a.id === editingAnnouncement.id ? (result.data as Announcement) : a)),
        );
        toast({ title: t('announcementUpdated') });
      } else {
        const result = await actionCreateAnnouncement(tenantId, payload);
        if (result.error) {
          logger.error('Failed to create announcement', result.error);
          toast({
            title: tc('error'),
            description: result.error,
            variant: 'destructive',
          });
          return;
        }
        setAnnouncements((prev) => [result.data as Announcement, ...prev]);
        toast({ title: t('announcementCreated') });
      }

      revalidateMenuCache(tenantSlug);
      setIsModalOpen(false);
      resetForm();
    } finally {
      setLoading(false);
    }
  };

  const openEdit = (ann: Announcement) => {
    setEditingAnnouncement(ann);
    setTitle(ann.title);
    setDescription(ann.description || '');
    setStartDate(ann.start_date ? isoToZonedDay(ann.start_date, timeZone) : '');
    setEndDate(ann.end_date ? isoToZonedDay(ann.end_date, timeZone) : '');
    setIsActive(ann.is_active);
    setIsModalOpen(true);
  };

  const performDelete = async (id: string) => {
    const result = await actionDeleteAnnouncement(tenantId, id);
    if (result.error) {
      logger.error('Failed to delete announcement', result.error, { announcementId: id, tenantId });
      toast({
        title: tc('error'),
        description: result.error,
        variant: 'destructive',
      });
      return;
    }
    setAnnouncements((prev) => prev.filter((a) => a.id !== id));
    if (editingAnnouncement?.id === id) {
      setIsModalOpen(false);
      resetForm();
    }
    toast({ title: t('announcementDeletedConfirm') });
    revalidateMenuCache(tenantSlug);
  };

  const requestDelete = (id: string) => {
    setAnnouncementPendingDelete(id);
  };

  const toggleActive = async (announcement: Announcement) => {
    const result = await actionToggleAnnouncementActive(
      tenantId,
      announcement.id,
      !announcement.is_active,
    );
    if (result.error) {
      toast({ title: tc('error'), variant: 'destructive' });
      return;
    }
    setAnnouncements((prev) =>
      prev.map((a) => (a.id === announcement.id ? (result.data as Announcement) : a)),
    );
    revalidateMenuCache(tenantSlug);
    toast({
      title: !announcement.is_active ? t('announcementEnabled') : t('announcementDisabled'),
    });
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="shrink-0 space-y-4">
        <AdminPageHeader
          title={t('title')}
          actions={
            <Button
              onClick={() => {
                resetForm();
                setIsModalOpen(true);
              }}
              variant="default"
              size="sm"
              className="ml-auto shrink-0"
            >
              <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
              {t('newAnnouncement')}
            </Button>
          }
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-2 sm:mt-4">
        {announcements.length > 0 ? (
          <Card className="overflow-hidden">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 border-b border-app-border hover:bg-app-bg/50 transition-colors group cursor-pointer"
                onClick={() => openEdit(ann)}
              >
                <div className="basis-48 flex-1 min-w-0">
                  <p className="font-medium text-app-text text-sm break-words">{ann.title}</p>
                  {ann.description && (
                    <p className="text-xs text-app-text-muted break-words mt-0.5">
                      {ann.description}
                    </p>
                  )}
                </div>
                <Badge variant="outline" className="shrink-0 gap-1">
                  <HugeiconsIcon size={14} icon={Calendar01Icon} strokeWidth={1.5} />
                  <span>{new Date(ann.start_date).toLocaleDateString(locale, { timeZone })}</span>
                  {ann.end_date && (
                    <span>- {new Date(ann.end_date).toLocaleDateString(locale, { timeZone })}</span>
                  )}
                </Badge>
                <Badge variant={ann.is_active ? 'success' : 'muted'} className="shrink-0">
                  {ann.is_active ? t('statusActive') : t('statusInactive')}
                </Badge>
                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    title={ann.is_active ? t('hide') : t('show')}
                    onClick={() => toggleActive(ann)}
                  >
                    {ann.is_active ? (
                      <HugeiconsIcon size={14} icon={ViewOffSlashIcon} strokeWidth={1.5} />
                    ) : (
                      <HugeiconsIcon size={14} icon={ViewIcon} strokeWidth={1.5} />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    title={tc('edit')}
                    aria-label={tc('edit')}
                    onClick={() => openEdit(ann)}
                  >
                    <HugeiconsIcon size={14} icon={PencilEdit02Icon} strokeWidth={1.5} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 text-status-error hover:text-status-error hover:bg-status-error-bg"
                    title={t('deleteAction')}
                    aria-label={t('deleteAction')}
                    onClick={() => requestDelete(ann.id)}
                  >
                    <HugeiconsIcon size={14} icon={Delete02Icon} strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        ) : (
          <AdminEmptyState
            icon={Megaphone01Icon}
            title={t('noAnnouncements')}
            description={t('noAnnouncementsDesc')}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  resetForm();
                  setIsModalOpen(true);
                }}
              >
                <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
                {t('newAnnouncement')}
              </Button>
            }
          />
        )}
      </div>

      <AdminModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAnnouncement ? t('editAnnouncement') : t('newAnnouncement')}
        size="lg"
      >
        <div className="space-y-4">
          <div>
            <Label className="mb-1.5 block text-app-text">{t('titleField')}</Label>
            <Input
              placeholder={t('titlePlaceholder')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded-lg focus-visible:ring-accent/30"
            />
          </div>

          <div>
            <Label className="mb-1.5 block text-app-text">{t('descriptionField')}</Label>
            <Textarea
              placeholder={t('descriptionPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="min-h-[100px] rounded-lg focus-visible:ring-accent/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label className="mb-1.5 block text-app-text">{t('startDateRequired')}</Label>
              <DatePickerField
                value={startDate}
                onChange={setStartDate}
                placeholder={t('startDateRequired')}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-app-text">{t('endDateOptional')}</Label>
              <DatePickerField
                value={endDate}
                onChange={setEndDate}
                placeholder={t('endDateOptional')}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <Label htmlFor="active-mode" className="text-app-text">
              {t('enableImmediately')}
            </Label>
            <Switch checked={isActive} onCheckedChange={setIsActive} id="active-mode" />
          </div>

          <div
            className={cn(
              'pt-4 flex gap-2',
              editingAnnouncement ? 'justify-between' : 'justify-end',
            )}
          >
            {editingAnnouncement && (
              <Button
                type="button"
                variant="ghost"
                className="text-status-error hover:text-status-error hover:bg-status-error-bg"
                onClick={() => requestDelete(editingAnnouncement.id)}
              >
                <HugeiconsIcon size={16} icon={Delete02Icon} strokeWidth={1.5} />
                {t('deleteAction')}
              </Button>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIsModalOpen(false)}>
                {t('cancel')}
              </Button>
              <Button onClick={handleSave} disabled={loading} variant="default">
                {loading && (
                  <HugeiconsIcon
                    size={16}
                    icon={Loading03Icon}
                    strokeWidth={1.5}
                    className="animate-spin"
                  />
                )}
                {editingAnnouncement ? tc('save') : t('publish')}
              </Button>
            </div>
          </div>
        </div>
      </AdminModal>

      <AlertDialog
        open={announcementPendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setAnnouncementPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteAnnouncement')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (announcementPendingDelete) {
                  void performDelete(announcementPendingDelete);
                  setAnnouncementPendingDelete(null);
                }
              }}
              className="bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:bg-[var(--destructive)] hover:opacity-90"
            >
              {t('deleteAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
