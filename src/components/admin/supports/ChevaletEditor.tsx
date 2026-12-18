'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon, File02Icon, FloppyDiskIcon } from '@hugeicons/core-free-icons';
import { logger } from '@/lib/logger';
import { createClient } from '@/lib/supabase/client';
import { createSupportsService } from '@/services/supports.service';
import { useToast } from '@/components/ui/use-toast';
import { ChevaletControls } from './ChevaletControls';
import { ChevaletPreview, PREVIEW_WIDTH_PX } from './ChevaletPreview';
import type { ChevaletConfig, TenantForEditor, UnitSystem } from '@/types/supports.types';
import { expandShortHex } from '@/lib/utils/hex-color';

/** Longueur maximale du slogan du chevalet (schema d'export, B11). */
const TAGLINE_MAX = 200;

// 1cm = 118.11px at 300 DPI - default positions in cm
// B11: couleurs #RGB et description de plus de 200 caracteres (acceptees par
// les reglages) rendaient l'export PDF impossible (400).
export function buildDefaultConfig(tenant: TenantForEditor): ChevaletConfig {
  return {
    unit: 'cm',
    background: expandShortHex(tenant.primaryColor),
    accentColor: expandShortHex(tenant.secondaryColor),
    logo: { visible: !!tenant.logoUrl, x: 1, y: 0.8, width: 2.5 },
    name: { visible: true, x: 1, y: 4.2, fontSize: 18, text: tenant.name },
    tagline: {
      visible: !!tenant.description,
      x: 1,
      y: 5.8,
      fontSize: 10,
      text: (tenant.description ?? '').slice(0, TAGLINE_MAX),
    },
    qrCode: { x: 14.5, y: 0.8, width: 6, style: 'classic', menuUrl: tenant.menuUrl },
    verso: 'none',
  };
}

interface ChevaletEditorProps {
  tenant: TenantForEditor;
  savedConfig: ChevaletConfig | null;
}

export function ChevaletEditor({ tenant, savedConfig }: ChevaletEditorProps) {
  const t = useTranslations('sidebar.supports');
  const { toast } = useToast();
  const previewRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const [config, setConfig] = useState<ChevaletConfig>(savedConfig ?? buildDefaultConfig(tenant));
  const [unit, setUnit] = useState<UnitSystem>(savedConfig?.unit ?? 'cm');
  // Dernier etat connu de la base (ou etat d'ouverture): rien a ecrire tant que
  // la configuration n'en differe pas. Un drapeau "premier montage" ne suffit
  // pas, StrictMode rejoue l'effet et enregistrait a la simple ouverture.
  const savedRef = useRef(JSON.stringify(config));

  const service = useMemo(() => createSupportsService(createClient()), []);

  // B102: le restaurant est celui de la page (tenant.id, fourni par la page
  // serveur), pas une relecture de admin_users par user_id qui echouait pour un
  // compte rattache a deux restaurants. La RLS de tenant_supports verifie
  // l'appartenance cote base. L'etat revient a idle quel que soit le resultat.
  const persistConfig = useCallback(
    async (cfg: ChevaletConfig) => {
      setSaveStatus('saving');
      let saved = false;
      try {
        await service.saveConfig(tenant.id, cfg);
        saved = true;
        savedRef.current = JSON.stringify(cfg);
      } catch (error) {
        logger.error('Autosave chevalet impossible', error, { tenantId: tenant.id });
        toast({ title: t('saveError'), variant: 'destructive' });
      } finally {
        setSaveStatus(saved ? 'saved' : 'idle');
      }
      if (saved) {
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => setSaveStatus('idle'), 2000);
      }
    },
    [service, tenant.id, toast, t],
  );

  useEffect(
    () => () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    },
    [],
  );

  // Debounced autosave - 2 seconds after last change, only when something changed
  useEffect(() => {
    if (JSON.stringify(config) === savedRef.current) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      return;
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void persistConfig(config);
    }, 2000);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [config, persistConfig]);

  const handleChange = (patch: Partial<ChevaletConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleUnitChange = (u: UnitSystem) => {
    setUnit(u);
    setConfig((prev) => ({ ...prev, unit: u }));
  };

  const handleExportPdf = async () => {
    await persistConfig(config);
    try {
      const res = await fetch('/api/supports/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
      });
      if (!res.ok) {
        // 429: limite d'exports par minute, le dire au lieu d'une erreur vague.
        toast({
          title: res.status === 429 ? t('exportRateLimited') : t('exportPdfError'),
          variant: 'destructive',
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chevalet-${tenant.slug}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: t('exportPdfError'), variant: 'destructive' });
    }
  };

  const handleExportPng = async () => {
    const el = previewRef.current;
    if (!el) return;
    try {
      const { default: html2canvas } = await import('html2canvas-pro');
      // L'apercu est reduit sur petit ecran: le PNG garde la meme definition.
      const canvas = await html2canvas(el, {
        scale: (4 * PREVIEW_WIDTH_PX) / (el.offsetWidth || PREVIEW_WIDTH_PX),
        useCORS: true,
        backgroundColor: null,
      });
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `chevalet-${tenant.slug}.png`;
      a.click();
    } catch {
      toast({ title: t('exportPngError'), variant: 'destructive' });
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Panneau gauche - controles */}
      <div className="order-2 w-full shrink-0 border-t border-app-border flex flex-col lg:order-1 lg:h-full lg:w-80 lg:overflow-y-auto lg:border-r lg:border-t-0">
        <ChevaletControls
          config={config}
          unit={unit}
          onUnitChange={handleUnitChange}
          onChange={handleChange}
        />
      </div>

      {/* Zone droite - preview + export */}
      <div className="order-1 min-w-0 shrink-0 flex flex-col items-center justify-start gap-6 p-4 sm:p-6 lg:order-2 lg:flex-1 lg:shrink lg:overflow-y-auto">
        {/* Statut sauvegarde */}
        <div className="w-full flex justify-end">
          {saveStatus !== 'idle' && (
            <Badge variant="muted" className="gap-1.5">
              <HugeiconsIcon size={14} icon={FloppyDiskIcon} strokeWidth={1.5} />
              {saveStatus === 'saving' ? t('saving') : t('saved')}
            </Badge>
          )}
        </div>

        {/* Preview */}
        <ChevaletPreview config={config} logoUrl={tenant.logoUrl} previewRef={previewRef} />

        {/* Boutons export */}
        <div className="flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            onClick={() => void handleExportPdf()}
            className="h-10 px-5 text-sm font-semibold"
          >
            <HugeiconsIcon size={16} icon={File02Icon} strokeWidth={1.5} />
            {t('exportPdf')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleExportPng()}
            className="h-10 px-5 text-sm font-semibold"
          >
            <HugeiconsIcon size={16} icon={Download01Icon} strokeWidth={1.5} />
            {t('exportPng')}
          </Button>
        </div>
      </div>
    </div>
  );
}
