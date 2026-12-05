'use client';

import { useEffect, useState } from 'react';
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  CloudSavingDone01Icon,
  Coffee02Icon,
  Copy01Icon,
  Delete02Icon,
  DrinkIcon,
  Hamburger01Icon,
  Hotel01Icon,
  ImageUpload01Icon,
  Location01Icon,
  MenuRestaurantIcon,
  PaintBoardIcon,
  PlusSignIcon,
  QrCode01Icon,
  Restaurant01Icon,
  Rocket01Icon,
  Store01Icon,
  TableIcon,
  Time04Icon,
  FlashIcon,
  Settings02Icon,
  StarIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';

import { cn } from '@/lib/utils';
import type { OnboardingData } from '@/app/onboarding/page';
import { StorefrontPhone } from '@/components/onboarding/preview/StorefrontPhone';
import {
  suggestedCategoryKeys,
  sameCategoryName,
} from '@/components/onboarding/menu/category-suggestions';
import { getSegmentFeatures } from '@/lib/segment-features';
import { DEFAULT_CAPACITY } from '@/services/table-config.types';
import {
  MAX_TABLES_PER_ZONE,
  capacityOptions,
  derivePrefix,
} from '@/components/onboarding/tables/types';
import { KINDS, kindOf } from './menu-presets';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { WheelPicker, WheelPickerWrapper } from '@ncdai/react-wheel-picker';
import '@ncdai/react-wheel-picker/style.css';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

// ---------------------------------------------------------------------------
// Visual helpers shared with /dashboard-preview (Hugeicons, 1.5 stroke).
// ---------------------------------------------------------------------------

type Icon = IconSvgElement;

function Ico({ icon, size = 16, className }: { icon: Icon; size?: number; className?: string }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.5} className={className} />;
}

function Tile({ icon, className }: { icon: Icon; className?: string }) {
  return (
    <div
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-lg border border-app-border bg-gradient-to-b from-app-card to-app-elevated text-app-text-secondary shadow-xs',
        className,
      )}
    >
      <Ico icon={icon} size={20} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Steps (labels follow the real screen order).
// ---------------------------------------------------------------------------

const STEPS: { key: string; label: string; hint: string; icon: Icon }[] = [
  { key: 'establishment', label: 'Établissement', hint: 'Nom et type', icon: Store01Icon },
  { key: 'branding', label: 'Personnalisation', hint: 'Logo et couleurs', icon: PaintBoardIcon },
  { key: 'details', label: 'Adresse', hint: 'Où vous trouver', icon: Location01Icon },
  { key: 'tables', label: 'Tables', hint: 'Salle, terrasse, bar', icon: TableIcon },
  { key: 'menu', label: 'Menu', hint: 'Catégories et plats', icon: MenuRestaurantIcon },
  { key: 'launch', label: 'Lancement', hint: 'QR code et ouverture', icon: Rocket01Icon },
];

const TYPES: { value: string; label: string; desc: string; icon: Icon }[] = [
  {
    value: 'restaurant',
    label: 'Restaurant',
    desc: 'Service à table, midi et soir',
    icon: Restaurant01Icon,
  },
  { value: 'hotel', label: 'Hôtel', desc: 'Room service, F&B, hébergement', icon: Hotel01Icon },
  { value: 'bar', label: 'Bar', desc: 'Cocktails, boissons, terrasse', icon: DrinkIcon },
  { value: 'cafe', label: 'Café', desc: 'Boissons chaudes, snacks, ardoise', icon: Coffee02Icon },
  {
    value: 'fastfood',
    label: 'Fast-food',
    desc: 'Bornes, drive, cadence rapide',
    icon: Hamburger01Icon,
  },
  { value: 'other', label: 'Autre', desc: 'Autre type de commerce', icon: Store01Icon },
];

/** How we name the place in the copy, per establishment type. */
const PLACE_NOUN: Record<string, string> = {
  restaurant: 'restaurant',
  hotel: 'hôtel',
  bar: 'bar',
  cafe: 'café',
  fastfood: 'restaurant',
  other: 'établissement',
};
const placeOf = (type: string) => PLACE_NOUN[type] ?? 'établissement';

const COLORS: { hex: string; name: string }[] = [
  { hex: '#4D7C0F', name: 'Vert olive' },
  { hex: '#18181B', name: 'Noir' },
  { hex: '#2563EB', name: 'Bleu' },
  { hex: '#0F766E', name: 'Vert canard' },
  { hex: '#B45309', name: 'Ambre' },
  { hex: '#9F1239', name: 'Bordeaux' },
];

const TABLE_MODES: {
  value: OnboardingData['tableConfigMode'];
  short: string;
  label: string;
  desc: string;
  icon: Icon;
}[] = [
  {
    value: 'minimum',
    short: 'Rapide',
    label: 'Configuration rapide',
    desc: 'Nom de zone + nombre de tables',
    icon: FlashIcon,
  },
  {
    value: 'complete',
    short: 'Complète',
    label: 'Configuration complète',
    desc: 'Zones, préfixes, capacité',
    icon: Settings02Icon,
  },
  {
    value: 'skip',
    short: 'Plus tard',
    label: 'Configurer plus tard',
    desc: '10 tables par défaut',
    icon: Time04Icon,
  },
];

const INITIAL: OnboardingData = {
  establishmentType: 'restaurant',
  address: 'Boulevard Latrille, Cocody',
  city: 'Abidjan',
  country: "Côte d'Ivoire",
  phone: '+225 07 12 34 56 78',
  tableCount: 22,
  language: 'fr-FR',
  currency: 'XOF',
  tableConfigMode: 'minimum',
  tableZones: [
    { name: 'Salle', prefix: 'SAL', tableCount: 14 },
    { name: 'Terrasse', prefix: 'TER', tableCount: 6 },
    { name: 'Bar', prefix: 'BAR', tableCount: 2 },
  ],
  logoUrl: '',
  primaryColor: '#4D7C0F',
  secondaryColor: '#F4F4F5',
  description: 'Cuisine française et ivoirienne, cave à vins, terrasse sur le jardin.',
  menuOption: 'manual',
  menuItems: [
    { name: 'Carpaccio de bœuf', price: 9500, category: 'Entrées' },
    { name: 'Filet de capitaine, beurre blanc', price: 14500, category: 'Plats' },
    { name: 'Côte de bœuf maturée', price: 38000, category: 'Plats' },
    { name: 'Fondant au chocolat', price: 6000, category: 'Desserts' },
  ],
  qrTemplate: 'carte',
  qrStyle: 'branded',
  qrCta: 'Scannez pour commander',
  qrDescription: '',
  tenantId: 'preview',
  tenantSlug: 'laparisienne',
  tenantName: 'La Parisienne',
};

// ---------------------------------------------------------------------------

export function OnboardingPreview() {
  const [dark, setDark] = useState(false);
  const [step, setStep] = useState(0);
  const [data, setData] = useState<OnboardingData>(INITIAL);
  const update = (patch: Partial<OnboardingData>) => setData((d) => ({ ...d, ...patch }));

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setDark(q.get('theme') === 'dark');
    const s = Number(q.get('step'));
    if (Number.isInteger(s) && s >= 0 && s < STEPS.length) setStep(s);
  }, []);

  // Same rule as use-onboarding.ts: the Tables screen exists only when the segment shows tables.
  const steps = STEPS.filter(
    (s) => s.key !== 'tables' || getSegmentFeatures(data.establishmentType).showTables,
  );
  const current = steps[Math.min(step, steps.length - 1)].key;
  const last = step >= steps.length - 1;
  const named = data.menuItems.filter((m) => m.name.trim());
  // Same checks as the real onboarding before moving on (name required, zones named, menu warning).
  const blocking =
    current === 'establishment' && !data.tenantName.trim()
      ? "Donnez d'abord un nom à votre établissement."
      : current === 'tables' &&
          data.tableConfigMode !== 'skip' &&
          data.tableZones.some((z) => !z.name.trim())
        ? 'Donnez un nom à chaque zone (ex : Salle, Terrasse).'
        : null;
  const warning =
    current === 'menu' && named.length === 0
      ? 'Votre carte est vide : vos clients ne verront aucun article.'
      : null;

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn('admin-shell min-h-dvh bg-sidebar text-app-text', dark && 'dark')}>
        <div className="mx-auto grid min-h-dvh max-w-[1400px] lg:grid-cols-[260px_minmax(0,1fr)_420px]">
          {/* Steps rail */}
          <aside className="hidden flex-col gap-6 p-6 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:overflow-y-auto">
            <div className="flex items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Ico icon={Restaurant01Icon} />
              </div>
              <span className="text-base font-semibold tracking-tight">Attabl</span>
            </div>
            <nav aria-label="Étapes" className="grid gap-1">
              {steps.map((s, i) => {
                const done = i < step;
                const current = i === step;
                return (
                  <Button
                    key={s.key}
                    variant="ghost"
                    onClick={() => i < step && setStep(i)}
                    disabled={i > step}
                    aria-current={current ? 'step' : undefined}
                    className={cn(
                      'h-auto justify-start gap-3 rounded-lg p-2 text-left font-normal transition-colors',
                      current
                        ? 'bg-app-card shadow-xs ring-1 ring-app-border'
                        : 'hover:bg-app-hover',
                    )}
                  >
                    <div
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-md border',
                        done
                          ? 'border-transparent bg-status-success-bg text-status-success'
                          : current
                            ? 'border-app-border bg-app-card text-app-text'
                            : 'border-app-border text-app-text-muted',
                      )}
                    >
                      <Ico icon={done ? CheckmarkCircle02Icon : s.icon} />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={cn(
                          'text-sm',
                          current ? 'font-medium' : 'text-app-text-secondary',
                        )}
                      >
                        {s.label}
                      </p>
                      <p className="truncate text-xs text-app-text-muted">{s.hint}</p>
                    </div>
                  </Button>
                );
              })}
            </nav>
            <div className="mt-auto grid gap-3">
              <label className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-sm text-app-text-secondary hover:bg-app-hover">
                Mode sombre
                <Switch checked={dark} onCheckedChange={setDark} aria-label="Mode sombre" />
              </label>
              <p className="flex items-center gap-2 px-2 text-xs text-app-text-muted">
                <Ico icon={CloudSavingDone01Icon} size={14} />
                Enregistré automatiquement
              </p>
            </div>
          </aside>

          {/* Form */}
          <main className="flex min-w-0 flex-col bg-background lg:my-2 lg:rounded-xl lg:shadow-sm">
            <header className="flex h-16 shrink-0 items-center gap-4 border-b border-app-border px-4 md:px-8">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-app-text-muted">
                  Étape {step + 1} sur {steps.length}
                </p>
                <p className="truncate text-sm font-medium">
                  {steps[Math.min(step, steps.length - 1)].label}
                </p>
              </div>
              <Progress
                value={((step + 1) / steps.length) * 100}
                className="h-1.5 w-32 md:w-48"
                aria-label="Progression"
              />
              <Badge variant="secondary" className="hidden sm:inline-flex">
                14 jours gratuits
              </Badge>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-8 md:px-8 md:py-12">
              <div className="mx-auto w-full max-w-xl">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={current}
                    initial={{ opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                  >
                    {current === 'establishment' && (
                      <EstablishmentStep data={data} update={update} />
                    )}
                    {current === 'branding' && <BrandingStep data={data} update={update} />}
                    {current === 'details' && <DetailsStep data={data} update={update} />}
                    {current === 'tables' && <TablesStep data={data} update={update} />}
                    {current === 'menu' && <MenuStep data={data} update={update} />}
                    {current === 'launch' && <LaunchStep data={data} />}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <footer className="sticky bottom-0 flex shrink-0 items-center justify-between gap-3 border-t border-app-border bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-8 lg:rounded-b-xl">
              <Button
                variant="ghost"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0}
              >
                <Ico icon={ArrowLeft01Icon} />
                Précédent
              </Button>
              {blocking || warning ? (
                <p
                  role="status"
                  className={cn(
                    'hidden flex-1 text-right text-xs sm:block',
                    blocking ? 'text-status-error' : 'text-status-warning',
                  )}
                >
                  {blocking ?? warning}
                </p>
              ) : null}
              {last ? (
                <Button>
                  <Ico icon={Rocket01Icon} />
                  Lancer mon établissement
                </Button>
              ) : (
                <Button
                  disabled={!!blocking}
                  onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                >
                  Continuer
                  <Ico icon={ArrowRight01Icon} />
                </Button>
              )}
            </footer>
          </main>

          {/* Live preview */}
          <aside className="hidden flex-col items-center justify-center gap-4 p-6 lg:sticky lg:top-0 lg:flex lg:h-dvh">
            <p className="text-xs font-medium uppercase tracking-wider text-app-text-muted">
              Aperçu client
            </p>
            {/* Width follows the available height so the whole phone always fits. Links stay in the preview. */}
            <div
              className="w-[min(320px,calc((100dvh-7rem)*433/882))]"
              onClickCapture={(e) => {
                if ((e.target as HTMLElement).closest('a')) e.preventDefault();
              }}
            >
              <StorefrontPhone data={{ ...data, menuItems: named }} />
            </div>
          </aside>
        </div>
      </div>
    </MotionConfig>
  );
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

type StepProps = { data: OnboardingData; update: (p: Partial<OnboardingData>) => void };

function StepTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8 grid gap-1">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-sm text-app-text-secondary">{subtitle}</p>
    </div>
  );
}

/** Settings row (shadcn Field responsive): label left, control sized to its content on the right. */
function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <Field orientation="responsive">
      <FieldContent className="flex-1">
        <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
        {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      </FieldContent>
      <div className="flex @md/field-group:w-64! @md/field-group:shrink-0">{children}</div>
    </Field>
  );
}

/** iOS-style wheel inside a popover (@ncdai/react-wheel-picker) for counts. */
function CountPicker({
  id,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const options = Array.from({ length: max - min + 1 }, (_, i) => ({
    value: String(min + i),
    label: String(min + i),
  }));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          className="w-full justify-between font-normal tabular-nums"
        >
          <span>
            {value} <span className="text-app-text-muted">{value > 1 ? `${unit}s` : unit}</span>
          </span>
          <Ico icon={ArrowDown01Icon} className="text-app-text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-2">
        <WheelPickerWrapper className="rounded-md">
          <WheelPicker
            options={options}
            value={String(value)}
            onValueChange={(v) => onChange(Number(v))}
            optionItemHeight={36}
            visibleCount={16}
            classNames={{
              optionItem: 'text-app-text-muted tabular-nums',
              highlightWrapper: 'rounded-md bg-app-elevated text-app-text font-medium',
            }}
          />
        </WheelPickerWrapper>
      </PopoverContent>
    </Popover>
  );
}

/** shadcn Switch demo pattern: switch and its label side by side. */
function InlineSwitch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  );
}

function EstablishmentStep({ data, update }: StepProps) {
  return (
    <>
      <StepTitle
        title={`Comment s'appelle votre ${placeOf(data.establishmentType)} ?`}
        subtitle="Le reste, on le prépare pour vous."
      />
      <FieldGroup>
        <Row label="Nom affiché sur votre menu" hint="Visible par vos clients" htmlFor="name">
          <Input
            id="name"
            value={data.tenantName}
            placeholder="Ex : Le Petit Bistrot"
            onChange={(e) => update({ tenantName: e.target.value })}
          />
        </Row>
        <FieldSeparator />
        <Row label="Type d'établissement" hint="Adapte les écrans suivants" htmlFor="type">
          <Select
            value={data.establishmentType}
            onValueChange={(v) => update({ establishmentType: v })}
          >
            <SelectTrigger id="type" className="w-full">
              <SelectValue placeholder="Choisissez un type" />
            </SelectTrigger>
            <SelectContent align="end">
              {TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  <span className="flex items-center gap-2">
                    <Ico icon={t.icon} className="text-app-text-muted" />
                    {t.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      </FieldGroup>
    </>
  );
}

function BrandingStep({ data, update }: StepProps) {
  return (
    <>
      <StepTitle
        title={`À quoi ressemble votre ${placeOf(data.establishmentType)} ?`}
        subtitle="Votre logo et vos couleurs, sur le menu de vos clients."
      />
      <FieldGroup>
        <Row label="Logo" hint="PNG, JPG ou SVG. Max 15 Mo.">
          <div className="flex w-full items-center gap-3">
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-app-border bg-app-elevated/40 text-app-text-muted">
              {data.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                <img src={data.logoUrl} alt="Logo" className="size-full object-cover" />
              ) : (
                <Ico icon={ImageUpload01Icon} size={20} />
              )}
            </div>
            <Button variant="outline" size="sm" asChild>
              <label className="cursor-pointer">
                {data.logoUrl ? 'Changer' : 'Ajouter un logo'}
                <Input
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) update({ logoUrl: URL.createObjectURL(file) });
                  }}
                />
              </label>
            </Button>
          </div>
        </Row>
        <FieldSeparator />
        <Row label="Couleur principale" hint="Boutons et panier du menu">
          <RadioGroup
            value={data.primaryColor}
            onValueChange={(v) => update({ primaryColor: v })}
            className="flex w-full flex-wrap gap-2"
          >
            {COLORS.map(({ hex: c, name }) => (
              <label
                key={c}
                className="relative size-9 cursor-pointer rounded-full ring-offset-2 ring-offset-background has-[[data-state=checked]]:ring-2 has-[[data-state=checked]]:ring-app-text"
                style={{ background: c }}
              >
                <RadioGroupItem value={c} aria-label={name} className="sr-only" />
              </label>
            ))}
          </RadioGroup>
        </Row>
        <FieldSeparator />
        <Field>
          <FieldLabel htmlFor="desc">Description</FieldLabel>
          <Textarea
            id="desc"
            rows={3}
            maxLength={500}
            value={data.description}
            placeholder="Décrivez votre établissement en quelques mots..."
            onChange={(e) => update({ description: e.target.value })}
          />
          <FieldDescription className="text-right tabular-nums">
            {data.description.length} / 500
          </FieldDescription>
        </Field>
      </FieldGroup>
    </>
  );
}

function DetailsStep({ data, update }: StepProps) {
  return (
    <>
      <StepTitle
        title="Où vous trouver ?"
        subtitle="L'adresse et le numéro que verront vos clients."
      />
      <FieldGroup>
        <Row label="Adresse" htmlFor="address">
          <Input
            id="address"
            value={data.address}
            onChange={(e) => update({ address: e.target.value })}
          />
        </Row>
        <Row label="Ville" htmlFor="city">
          <Input id="city" value={data.city} onChange={(e) => update({ city: e.target.value })} />
        </Row>
        <Row label="Téléphone" hint="Pour vos clients et nos équipes" htmlFor="phone">
          <Input
            id="phone"
            type="tel"
            value={data.phone}
            onChange={(e) => update({ phone: e.target.value })}
          />
        </Row>
        <FieldSeparator />
        <Row label="Pays" htmlFor="country">
          <Input
            id="country"
            autoComplete="country-name"
            value={data.country}
            onChange={(e) => update({ country: e.target.value })}
          />
        </Row>
        <Row label="Devise" hint="Utilisée sur le menu et les tickets" htmlFor="currency">
          <Select value={data.currency} onValueChange={(v) => update({ currency: v })}>
            <SelectTrigger id="currency" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="XOF">FCFA (XOF), Afrique de l&apos;Ouest</SelectItem>
              <SelectItem value="XAF">FCFA (XAF), Afrique centrale</SelectItem>
              <SelectItem value="EUR">Euro (€)</SelectItem>
              <SelectItem value="USD">Dollar ($)</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        <TypeSpecificFields data={data} update={update} />
      </FieldGroup>
    </>
  );
}

/** Same fields, bindings and limits as establishment/DetailsSection.tsx, per establishment type. */
function TypeSpecificFields({ data, update }: StepProps) {
  const t = useTranslations('onboarding');
  const type = data.establishmentType;
  const count = (label: string, unit: string) => (
    <Row label={label} htmlFor="tableCount">
      <CountPicker
        id="tableCount"
        value={data.tableCount}
        min={1}
        max={500}
        unit={unit}
        onChange={(v) => update({ tableCount: v })}
      />
    </Row>
  );

  let body: React.ReactNode = null;
  if (type === 'restaurant') {
    body = (
      <>
        {count(t('tableCountLabel'), 'table')}
        <Row label={t('totalCapacity')} htmlFor="totalCapacity">
          <InputGroup>
            <InputGroupInput
              id="totalCapacity"
              type="number"
              inputMode="numeric"
              min={1}
              max={9999}
              value={data.totalCapacity ?? Math.max(1, data.tableCount * DEFAULT_CAPACITY)}
              onChange={(e) =>
                update({ totalCapacity: Math.min(9999, Math.max(1, Number(e.target.value) || 1)) })
              }
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>places</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </Row>
      </>
    );
  } else if (type === 'hotel') {
    body = (
      <>
        {count(t('roomCountLabel'), 'chambre')}
        <Row label={t('starRating')} htmlFor="stars">
          <Select
            value={data.starRating ? String(data.starRating) : undefined}
            onValueChange={(v) => update({ starRating: Number(v) })}
          >
            <SelectTrigger id="stars" className="w-full">
              <SelectValue placeholder="Choisir" />
            </SelectTrigger>
            <SelectContent align="end">
              {[1, 2, 3, 4, 5].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  <span className="flex items-center gap-1.5">
                    {n}
                    <Ico icon={StarIcon} size={14} className="text-status-warning" />
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <InlineSwitch
          id="hasRestaurant"
          label={t('hasRestaurant')}
          checked={!!data.hasRestaurant}
          onChange={(v) => update({ hasRestaurant: v })}
        />
      </>
    );
  } else if (type === 'bar') {
    body = (
      <>
        {count(t('tableCountLabel'), 'table')}
        <InlineSwitch
          id="hasTerrace"
          label={t('hasTerrace')}
          checked={!!data.hasTerrace}
          onChange={(v) => update({ hasTerrace: v })}
        />
      </>
    );
  } else if (type === 'cafe') {
    body = (
      <>
        {count(t('seatCount'), 'place')}
        <InlineSwitch
          id="hasWifi"
          label={t('hasWifi')}
          checked={!!data.hasWifi}
          onChange={(v) => update({ hasWifi: v })}
        />
      </>
    );
  } else if (type === 'fastfood') {
    body = (
      <>
        <Row label={t('registerCount')} htmlFor="registerCount">
          <CountPicker
            id="registerCount"
            value={data.registerCount ?? 1}
            min={1}
            max={100}
            unit="caisse"
            onChange={(v) => update({ registerCount: v })}
          />
        </Row>
        <InlineSwitch
          id="hasDelivery"
          label={t('hasDelivery')}
          checked={!!data.hasDelivery}
          onChange={(v) => update({ hasDelivery: v })}
        />
      </>
    );
  } else if (type === 'other') {
    body = count(t('tableCountLabel'), 'table');
  }
  if (!body) return null;

  const typeLabel = TYPES.find((x) => x.value === type)?.label ?? '';
  return (
    <>
      <FieldSeparator />
      <FieldSet className="gap-5">
        <FieldLegend variant="label" className="flex items-center gap-2">
          {t('typeSpecificLabel')}
          <Badge variant="secondary">{typeLabel}</Badge>
        </FieldLegend>
        {body}
      </FieldSet>
    </>
  );
}

function TablesStep({ data, update }: StepProps) {
  const zones = data.tableZones;
  const setZone = (i: number, patch: Partial<OnboardingData['tableZones'][number]>) =>
    update({ tableZones: zones.map((z, j) => (j === i ? { ...z, ...patch } : z)) });
  const total = zones.reduce((a, z) => a + z.tableCount, 0);

  return (
    <>
      <StepTitle
        title="Combien de tables avez-vous ?"
        subtitle="Salle, terrasse, bar : regroupez-les par espace."
      />
      <div className="grid gap-6">
        <Tabs
          value={data.tableConfigMode}
          onValueChange={(v) => update({ tableConfigMode: v as OnboardingData['tableConfigMode'] })}
        >
          <TabsList className="grid w-full grid-cols-3" aria-label="Mode de configuration">
            {TABLE_MODES.map((m) => (
              <TabsTrigger key={m.value} value={m.value} className="gap-2">
                <Ico icon={m.icon} size={14} />
                {m.short}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <p className="-mt-3 text-xs text-app-text-muted">
          {TABLE_MODES.find((m) => m.value === data.tableConfigMode)?.desc}
        </p>

        {data.tableConfigMode === 'skip' ? (
          <p className="rounded-lg border border-app-border bg-app-elevated/40 px-4 py-3 text-sm text-app-text-secondary">
            Vos tables seront créées avec les réglages par défaut (10 tables). Vous pourrez les
            modifier depuis le tableau de bord.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-app-border">
            {zones.map((z, i) => {
              const label = z.name.trim() || `Zone ${i + 1}`;
              const prefix = derivePrefix(z.name, i);
              return (
                <div key={i} className="border-b border-app-border px-3 py-2 last:border-b-0">
                  <div className="flex items-center gap-3">
                    <Input
                      aria-label={`Nom de la zone ${i + 1}`}
                      value={z.name}
                      placeholder="Ex : Terrasse"
                      onChange={(e) => setZone(i, { name: e.target.value })}
                      className="h-9 flex-1 border-transparent bg-transparent shadow-none focus-visible:border-app-border"
                    />
                    {data.tableConfigMode === 'complete' && (
                      <Select
                        value={String(z.defaultCapacity ?? 2)}
                        onValueChange={(v) => setZone(i, { defaultCapacity: Number(v) })}
                      >
                        <SelectTrigger aria-label={`Places par table, ${label}`} className="w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                          {capacityOptions.map((c) => (
                            <SelectItem key={c} value={String(c)}>
                              {c} places
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <div className="w-36">
                      <CountPicker
                        id={`zone-${i}`}
                        value={z.tableCount}
                        min={1}
                        max={MAX_TABLES_PER_ZONE}
                        unit="table"
                        onChange={(v) => setZone(i, { tableCount: v })}
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-9 px-0 text-app-text-muted"
                      aria-label={`Supprimer la zone ${label}`}
                      disabled={zones.length <= 1}
                      onClick={() => update({ tableZones: zones.filter((_, j) => j !== i) })}
                    >
                      <Ico icon={Delete02Icon} />
                    </Button>
                  </div>
                  <p className="px-3 pb-1 text-xs text-app-text-muted tabular-nums">
                    {z.tableCount > 1
                      ? `Tables ${prefix}-1 à ${prefix}-${z.tableCount}`
                      : `Table ${prefix}-1`}
                  </p>
                </div>
              );
            })}
            <div className="flex items-center justify-between bg-app-elevated/50 px-3 py-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={zones.length >= MAX_ZONES}
                onClick={() =>
                  update({
                    tableZones: [
                      ...zones,
                      { name: '', prefix: '', tableCount: 5, defaultCapacity: 2 },
                    ],
                  })
                }
              >
                <Ico icon={PlusSignIcon} />
                Ajouter une zone
              </Button>
              <span className="text-xs text-app-text-muted tabular-nums">
                {total} {total > 1 ? 'tables' : 'table'} au total
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** French count: "1 table", "2 tables", "0 table". */
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;

/** The menu question follows the establishment type. */
const MENU_TITLES: Record<string, string> = {
  restaurant: "Qu'est-ce qu'on mange chez vous ?",
  hotel: 'Que proposez-vous à vos clients ?',
  bar: "Qu'est-ce qu'on boit chez vous ?",
  cafe: "Qu'est-ce qu'on sert chez vous ?",
  fastfood: "Qu'est-ce qu'on commande chez vous ?",
  other: 'Que proposez-vous à vos clients ?',
};

const MAX_ZONES = 20; // TablesStep.tsx
const MAX_CATEGORIES = 5; // same limits as MenuStep.tsx
const MAX_ITEMS = 10;

function MenuStep({ data, update }: StepProps) {
  const t = useTranslations('onboarding');
  const categories = [...new Set(data.menuItems.map((m) => m.category))];
  const [active, setActive] = useState(categories[0] ?? '');
  const [draft, setDraft] = useState<{ name: string; price: string } | null>(null);
  const current = categories.includes(active) ? active : (categories[0] ?? '');
  const items = data.menuItems
    .map((m, idx) => ({ ...m, idx }))
    .filter((m) => m.category === current);
  const suggestions = suggestedCategoryKeys(data.establishmentType)
    .map((key) => ({ key, name: t(`categorySuggestions.${key}`) }))
    .filter((sug) => !categories.some((c) => sameCategoryName(c, sug.name)));
  // Every known category label, so a category added from a suggestion is always recognised.
  const allLabels = (Object.keys(KINDS) as (keyof typeof KINDS)[])
    .filter((k): k is Exclude<keyof typeof KINDS, 'generic'> => k !== 'generic')
    .map((key) => ({ key, name: t(`categorySuggestions.${key}`) }));
  const kind = kindOf(current, allLabels);
  const named = items.filter((m) => m.name);
  const full = named.length >= MAX_ITEMS;
  const quickExamples = kind.examples.filter(
    (ex) => !named.some((m) => sameCategoryName(m.name, ex.name)),
  );
  const addItem = (name: string, price: number) => {
    if (full || !current) return;
    update({
      menuItems: [
        ...data.menuItems.filter((m) => !(m.category === current && !m.name)),
        { name, price, category: current },
      ],
    });
  };
  const title = MENU_TITLES[data.establishmentType] ?? MENU_TITLES.restaurant;

  const addCategory = (name: string) => {
    if (categories.length >= MAX_CATEGORIES) return;
    update({ menuItems: [...data.menuItems, { name: '', price: 0, category: name }] });
    setActive(name);
  };
  const saveDraft = () => {
    if (!draft || !draft.name.trim()) return;
    addItem(draft.name.trim(), Number(draft.price) || 0);
    setDraft(null);
  };
  // Removing the last item keeps the category (empty), like the real MenuStep.
  const deleteItem = (idx: number) => {
    const rest = data.menuItems.filter((_, j) => j !== idx);
    const stillThere = rest.some((m) => m.category === current);
    update({ menuItems: stillThere ? rest : [...rest, { name: '', price: 0, category: current }] });
  };
  const deleteCategory = () => {
    update({ menuItems: data.menuItems.filter((m) => m.category !== current) });
    setActive('');
  };
  const [newCategory, setNewCategory] = useState('');
  const createCategory = () => {
    const name = newCategory.trim();
    if (!name || categories.some((c) => sameCategoryName(c, name))) return;
    addCategory(name);
    setNewCategory('');
  };

  return (
    <>
      <StepTitle
        title={title}
        subtitle="Quelques catégories et articles suffisent pour démarrer."
      />
      <div className="grid gap-4">
        <Tabs value={current} onValueChange={setActive}>
          <div className="flex items-center gap-2">
            <TabsList className="max-w-full overflow-x-auto">
              {categories.map((c) => (
                <TabsTrigger key={c} value={c} className="gap-1.5">
                  {c}
                  <span className="text-xs text-app-text-muted tabular-nums">
                    {data.menuItems.filter((m) => m.category === c && m.name).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
            <span className="ml-auto shrink-0 text-xs text-app-text-muted tabular-nums">
              {categories.length} / {MAX_CATEGORIES}
            </span>
            {current ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-9 shrink-0 px-0 text-app-text-muted"
                    aria-label={`Supprimer la catégorie ${current}`}
                  >
                    <Ico icon={Delete02Icon} />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Supprimer &quot;{current}&quot; ?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Les articles de cette catégorie seront supprimés avec elle.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={deleteCategory}>Supprimer</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
        </Tabs>

        {categories.length === 0 ? (
          <p className="rounded-lg border border-dashed border-app-border px-4 py-8 text-center text-sm text-app-text-muted">
            Commencez par une catégorie : choisissez une suggestion ou créez la vôtre.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-app-border">
            {named.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-app-text-muted">
                {quickExamples.length > 0
                  ? 'Choisissez un exemple ci-dessous ou ajoutez le vôtre.'
                  : `Ajoutez ${kind.item} pour commencer.`}
              </p>
            )}
            {named.map((m) => (
              <div
                key={m.idx}
                className="flex items-center gap-3 border-b border-app-border px-4 py-3 last:border-b-0"
              >
                <span className="flex-1 truncate text-sm">{m.name}</span>
                <span className="text-sm tabular-nums text-app-text-secondary">
                  {m.price.toLocaleString('fr-FR')} FCFA
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-8 px-0 text-app-text-muted"
                  aria-label={`Supprimer ${m.name}`}
                  onClick={() => deleteItem(m.idx)}
                >
                  <Ico icon={Delete02Icon} size={14} />
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between bg-app-elevated/50 px-2 py-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={full}
                onClick={() => setDraft({ name: '', price: '' })}
              >
                <Ico icon={PlusSignIcon} />
                Ajouter {kind.item}
              </Button>
              <span className="pr-2 text-xs text-app-text-muted tabular-nums">
                {named.length} / {MAX_ITEMS}
              </span>
            </div>
          </div>
        )}

        {quickExamples.length > 0 && !full && (
          <div className="grid gap-2">
            <p className="text-xs text-app-text-muted">Exemples à ajouter en un clic</p>
            <div className="flex flex-wrap gap-2">
              {quickExamples.map((ex) => (
                <Button
                  key={ex.name}
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 px-3 text-xs"
                  onClick={() => addItem(ex.name, ex.price)}
                >
                  <Ico icon={PlusSignIcon} size={12} />
                  {ex.name}
                  <span className="text-app-text-muted tabular-nums">
                    {ex.price.toLocaleString('fr-FR')} F
                  </span>
                </Button>
              ))}
            </div>
          </div>
        )}

        {categories.length < MAX_CATEGORIES && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              createCategory();
            }}
          >
            <Input
              aria-label="Nouvelle catégorie"
              placeholder="Autre catégorie, ex : Grillades"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="h-9 max-w-64"
            />
            <Button type="submit" variant="outline" size="sm" disabled={!newCategory.trim()}>
              Créer
            </Button>
          </form>
        )}

        {suggestions.length > 0 && categories.length < MAX_CATEGORIES && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-app-text-muted">Ajouter une catégorie :</span>
            {suggestions.map((sug) => (
              <Button
                key={sug.key}
                variant="outline"
                size="sm"
                className="h-9 rounded-full px-3 text-xs"
                onClick={() => addCategory(sug.name)}
              >
                <Ico icon={PlusSignIcon} size={12} />
                {sug.name}
              </Button>
            ))}
          </div>
        )}
        <p className="text-xs text-app-text-muted">{t('menuTip')}</p>
      </div>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ajouter {kind.item}</DialogTitle>
            <DialogDescription>Catégorie : {current}</DialogDescription>
          </DialogHeader>
          <form
            id="add-item"
            className="grid grid-cols-[1fr_9rem] gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveDraft();
            }}
          >
            <Field>
              <FieldLabel htmlFor="dish-name">Nom</FieldLabel>
              <Input
                id="dish-name"
                autoFocus
                placeholder={
                  kind.examples[0] ? `Ex : ${kind.examples[0].name}` : t('articleNamePlaceholder')
                }
                value={draft?.name ?? ''}
                onChange={(e) => setDraft((d) => (d ? { ...d, name: e.target.value } : d))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="dish-price">Prix</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="dish-price"
                  inputMode="numeric"
                  placeholder="0"
                  value={draft?.price ?? ''}
                  onChange={(e) =>
                    setDraft((d) => (d ? { ...d, price: e.target.value.replace(/\D/g, '') } : d))
                  }
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>FCFA</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
            </Field>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Annuler
            </Button>
            <Button type="submit" form="add-item" disabled={!draft?.name.trim()}>
              Ajouter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function LaunchStep({ data }: { data: OnboardingData }) {
  const url = `${data.tenantSlug}.attabl.com`;
  const zoneTables = data.tableZones.reduce((a, z) => a + z.tableCount, 0);
  const items = data.menuItems.filter((m) => m.name.trim()).length;
  const where = [data.address.trim(), data.city.trim()].filter(Boolean).join(', ');
  const showTables = getSegmentFeatures(data.establishmentType).showTables;
  const rows: { label: string; value: string; icon: Icon; done: boolean }[] = [
    {
      label: 'Établissement',
      value: data.tenantName || 'Sans nom',
      icon: Store01Icon,
      done: !!data.tenantName.trim(),
    },
    { label: 'Adresse', value: where || 'À compléter', icon: Location01Icon, done: !!where },
    ...(showTables
      ? [
          {
            label: 'Tables',
            value:
              data.tableConfigMode === 'skip'
                ? '10 tables par défaut'
                : `${plural(zoneTables, 'table')}, ${plural(data.tableZones.length, 'zone')}`,
            icon: TableIcon,
            done: true,
          },
        ]
      : []),
    {
      label: 'Menu',
      value: items ? plural(items, 'article') : 'Carte vide',
      icon: MenuRestaurantIcon,
      done: items > 0,
    },
  ];

  return (
    <>
      <StepTitle
        title="Tout est prêt."
        subtitle="Imprimez votre QR code, posez-le sur les tables, et c'est parti."
      />
      <div className="grid gap-4">
        <Card>
          <CardContent className="flex flex-col items-center gap-6 p-6 sm:flex-row">
            <div className="rounded-xl border border-app-border bg-white p-3">
              <QRCodeSVG value={`https://${url}`} size={128} fgColor={data.primaryColor} />
            </div>
            <div className="grid gap-3 text-center sm:text-left">
              <div>
                <p className="text-sm font-medium">Lien du menu</p>
                <p className="text-sm text-app-text-secondary">{url}</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <Button variant="outline" size="sm">
                  <Ico icon={Copy01Icon} />
                  Copier le lien
                </Button>
                <Button variant="outline" size="sm">
                  <Ico icon={QrCode01Icon} />
                  Télécharger le QR
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="grid gap-1 p-2">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center gap-3 rounded-lg p-2">
                <Tile icon={r.icon} className="size-9" />
                <div className="min-w-0">
                  <p className="text-xs text-app-text-muted">{r.label}</p>
                  <p className="truncate text-sm font-medium">{r.value}</p>
                </div>
                {r.done ? (
                  <Ico icon={CheckmarkCircle02Icon} className="ml-auto text-status-success" />
                ) : (
                  <Badge variant="warning" className="ml-auto">
                    À compléter
                  </Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
