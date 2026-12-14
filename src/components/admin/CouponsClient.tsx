'use client';

import { useState, useCallback } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { createCouponService } from '@/services/coupon.service';
import { actionDeleteCoupon, actionToggleCouponActive } from '@/app/actions/coupons';
import { logger } from '@/lib/logger';
import { useToast } from '@/components/ui/use-toast';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Delete02Icon,
  PencilEdit02Icon,
  PlusSignIcon,
  Tag01Icon,
} from '@hugeicons/core-free-icons';
import { formatCurrency } from '@/lib/utils/currency';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { HEAD_CLS, CELL_CLS } from '@/components/admin/dashboard/orders-table.constants';
import {
  couponDisplayStatus,
  couponUsagePercent,
  type CouponDisplayStatus,
} from '@/lib/coupons/coupon-display';
import { cn } from '@/lib/utils';
import CouponForm from '@/components/admin/CouponForm';
import type { Coupon, CurrencyCode } from '@/types/admin.types';

// Sous xl: liste empilee (une carte par coupon, statut et actions sur la meme
// ligne). A partir de xl: vrai tableau.
const ROW_STACK =
  'max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto] max-xl:items-center max-xl:gap-2 max-xl:p-4';
const CELL_STACK = 'max-xl:block max-xl:p-0 max-xl:whitespace-normal';

const STATUS_VARIANT: Record<CouponDisplayStatus, NonNullable<BadgeProps['variant']>> = {
  active: 'success',
  inactive: 'muted',
  scheduled: 'info',
  expired: 'warning',
  exhausted: 'warning',
};

interface CouponsClientProps {
  tenantId: string;
  initialCoupons: Coupon[];
  currency: CurrencyCode;
  /** Fuseau IANA du restaurant (B35): dates des coupons lues dans CE fuseau. */
  timeZone: string;
}

export default function CouponsClient({
  tenantId,
  initialCoupons,
  currency,
  timeZone,
}: CouponsClientProps) {
  const [coupons, setCoupons] = useState<Coupon[]>(initialCoupons);
  const [showForm, setShowForm] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [couponPendingDelete, setCouponPendingDelete] = useState<string | null>(null);
  const [, setLoading] = useState(false);
  const { toast } = useToast();
  const t = useTranslations('coupons');
  const tc = useTranslations('common');
  const locale = useLocale();

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const service = createCouponService(createClient());
      setCoupons(await service.listCoupons(tenantId));
    } catch (err) {
      logger.error('Failed to list coupons', err);
      toast({ title: t('loadError'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [tenantId, toast, t]);

  const performDelete = async (couponId: string) => {
    const result = await actionDeleteCoupon(tenantId, couponId);
    if (result.error) {
      logger.error('Failed to delete coupon', result.error);
      toast({ title: t('deleteError'), variant: 'destructive' });
      return;
    }
    toast({ title: t('couponDeleted') });
    refetch();
  };

  const toggleActive = async (coupon: Coupon) => {
    const result = await actionToggleCouponActive(tenantId, coupon.id, !coupon.is_active);
    if (result.error) {
      logger.error('Failed to toggle coupon', result.error);
      toast({ title: t('updateError'), variant: 'destructive' });
      return;
    }
    toast({ title: coupon.is_active ? t('couponDeactivated') : t('couponActivated') });
    refetch();
  };

  const openEdit = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setShowForm(true);
  };

  const statusLabel = (status: CouponDisplayStatus) =>
    ({
      active: t('active'),
      inactive: t('inactive'),
      scheduled: t('statusScheduled'),
      expired: t('statusExpired'),
      exhausted: t('statusExhausted'),
    })[status];

  const formatDiscount = (coupon: Coupon) => {
    if (coupon.discount_type === 'percentage') {
      return `${coupon.discount_value}%`;
    }
    return formatCurrency(coupon.discount_value, currency);
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header */}
      <div className="shrink-0 space-y-4">
        <AdminPageHeader
          title={t('title')}
          actions={
            <Button
              onClick={() => {
                setEditingCoupon(null);
                setShowForm(true);
              }}
              variant="default"
              className="gap-2 shrink-0"
            >
              <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
              {t('newCoupon')}
            </Button>
          }
        />
      </div>

      {/* Coupons List */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4 sm:mt-6">
        {coupons.length > 0 ? (
          <Card className="min-w-0 overflow-hidden">
            <Table className="max-xl:block">
              <TableHeader className="max-xl:hidden">
                <TableRow>
                  <TableHead className={HEAD_CLS}>{t('codeField')}</TableHead>
                  <TableHead className={HEAD_CLS}>{t('valueColumn')}</TableHead>
                  <TableHead className={HEAD_CLS}>{t('usagesColumn')}</TableHead>
                  <TableHead className={HEAD_CLS}>{t('statusColumn')}</TableHead>
                  <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('actionsColumn')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-xl:block">
                {coupons.map((coupon) => {
                  const percent = couponUsagePercent(coupon);
                  const status = couponDisplayStatus(coupon);
                  return (
                    <TableRow
                      key={coupon.id}
                      className={cn('cursor-pointer border-app-border', ROW_STACK)}
                      onClick={() => openEdit(coupon)}
                    >
                      <TableCell className={cn(CELL_CLS, CELL_STACK, 'max-xl:col-span-2')}>
                        <div className="flex items-center gap-2">
                          <HugeiconsIcon
                            icon={Tag01Icon}
                            size={16}
                            strokeWidth={1.5}
                            className="shrink-0 text-app-text-muted"
                          />
                          <div>
                            <span className="font-mono text-sm font-bold tracking-wider">
                              {coupon.code}
                            </span>
                            {(coupon.valid_from ||
                              coupon.valid_until ||
                              (coupon.min_order_amount ?? 0) > 0) && (
                              <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-normal text-app-text-muted">
                                {coupon.valid_from && (
                                  <span>
                                    {t('startLabel')}{' '}
                                    {new Date(coupon.valid_from).toLocaleDateString(locale, {
                                      timeZone,
                                    })}
                                  </span>
                                )}
                                {coupon.valid_until && (
                                  <span>
                                    {t('endLabel')}{' '}
                                    {new Date(coupon.valid_until).toLocaleDateString(locale, {
                                      timeZone,
                                    })}
                                  </span>
                                )}
                                {coupon.min_order_amount ? (
                                  <span>
                                    {t('minOrderLabel')}{' '}
                                    {formatCurrency(coupon.min_order_amount, currency)}
                                  </span>
                                ) : null}
                                {coupon.max_discount_amount &&
                                coupon.discount_type === 'percentage' ? (
                                  <span>
                                    {t('maxDiscountLabel')}{' '}
                                    {formatCurrency(coupon.max_discount_amount, currency)}
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, CELL_STACK, 'max-xl:col-span-2')}>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="shrink-0 whitespace-nowrap">
                            {coupon.discount_type === 'percentage' ? '%' : t('fixedLabel')}
                          </Badge>
                          <span className="font-semibold text-app-text">
                            {formatDiscount(coupon)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, CELL_STACK, 'max-xl:col-span-2')}>
                        {percent === null ? (
                          <span className="text-app-text-secondary">
                            {t('usageUnlimited', { count: coupon.current_uses })}
                          </span>
                        ) : (
                          <div className="w-36 space-y-1">
                            <Progress
                              value={percent}
                              aria-label={t('usagePercent', { percent })}
                              className="h-1.5 bg-app-elevated"
                            />
                            <span className="text-xs text-app-text-secondary">
                              {coupon.current_uses} / {coupon.max_uses} (
                              {t('usagePercent', { percent })})
                            </span>
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, CELL_STACK)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={STATUS_VARIANT[status]}
                            className="shrink-0 whitespace-nowrap"
                          >
                            {statusLabel(status)}
                          </Badge>
                          <Switch
                            checked={coupon.is_active}
                            onCheckedChange={() => toggleActive(coupon)}
                            title={coupon.is_active ? t('deactivate') : t('activate')}
                            aria-label={
                              coupon.is_active
                                ? t('deactivateCoupon', { code: coupon.code })
                                : t('activateCoupon', { code: coupon.code })
                            }
                          />
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, CELL_STACK)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-end gap-0.5">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tc('edit')}
                            onClick={() => openEdit(coupon)}
                            title={tc('edit')}
                          >
                            <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tc('delete')}
                            onClick={() => setCouponPendingDelete(coupon.id)}
                            className="text-status-error hover:bg-status-error-bg hover:text-status-error"
                            title={t('deleteAction')}
                          >
                            <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <AdminEmptyState
            icon={Tag01Icon}
            title={t('noCoupons')}
            description={t('noCouponsDesc')}
            action={
              <Button
                onClick={() => {
                  setEditingCoupon(null);
                  setShowForm(true);
                }}
                variant="outline"
              >
                <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                {t('newCoupon')}
              </Button>
            }
          />
        )}
      </div>

      {/* Coupon Form Modal */}
      <CouponForm
        key={editingCoupon?.id ?? 'new'}
        tenantId={tenantId}
        timeZone={timeZone}
        isOpen={showForm}
        onClose={() => {
          setShowForm(false);
          setEditingCoupon(null);
        }}
        onSuccess={() => {
          setShowForm(false);
          setEditingCoupon(null);
          refetch();
        }}
        initialData={editingCoupon}
      />

      {/* Delete confirmation (replaces window.confirm) */}
      <AlertDialog
        open={couponPendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setCouponPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteAction')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteConfirmCoupon')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (couponPendingDelete) {
                  performDelete(couponPendingDelete);
                  setCouponPendingDelete(null);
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
