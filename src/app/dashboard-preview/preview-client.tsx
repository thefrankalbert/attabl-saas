'use client';

import { useEffect, useState } from 'react';
import {
  Analytics01Icon,
  ArrowDown01Icon,
  ArrowDownRight01Icon,
  ArrowUpRight01Icon,
  Chair01Icon,
  ChartHistogramIcon,
  CashierIcon,
  ChefHatIcon,
  CircleArrowUp01Icon,
  Clock01Icon,
  Coins01Icon,
  DivideSignIcon,
  FilterHorizontalIcon,
  HelpCircleIcon,
  Home01Icon,
  Invoice01Icon,
  Invoice03Icon,
  Megaphone01Icon,
  MenuRestaurantIcon,
  Moon02Icon,
  Notification02Icon,
  Package01Icon,
  PieChart01Icon,
  PlusSignIcon,
  QrCode01Icon,
  Restaurant01Icon,
  Search01Icon,
  ServingFoodIcon,
  ShoppingBag01Icon,
  SidebarLeftIcon,
  SlidersHorizontalIcon,
  Sorting01Icon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Cell, Label, Pie, PieChart, XAxis, YAxis } from 'recharts';

import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  useSidebar,
} from '@/components/ui/sidebar';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

// ---------------------------------------------------------------------------
// Mock data (example restaurant, FCFA). Same shapes the real dashboard has.
// ---------------------------------------------------------------------------

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/ | /g, ' ')} F`;

// Hugeicons (stroke rounded), the icon set of the reference dashboards.
type Icon = IconSvgElement;

/** One icon component for the whole page: Hugeicons, 1.5 stroke, sized by the caller. */
function Ico({ icon, size = 16, className }: { icon: Icon; size?: number; className?: string }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.5} className={className} />;
}

/** Square icon tile (reference: UiSavior KPI cards). */
function Tile({ icon, size = 'md' }: { icon: Icon; size?: 'md' | 'sm' }) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg border border-app-border bg-gradient-to-b from-app-card to-app-elevated text-app-text-secondary shadow-xs',
        size === 'md' ? 'size-10' : 'size-9',
      )}
    >
      <Ico icon={icon} size={size === 'md' ? 20 : 18} />
    </div>
  );
}

type NavItem = {
  title: string;
  icon: Icon;
  active?: boolean;
  count?: number;
  items?: { title: string; count?: number }[];
};

const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: 'Service',
    items: [
      { title: 'Tableau de bord', icon: Home01Icon, active: true },
      {
        title: 'Commandes',
        icon: Invoice01Icon,
        items: [{ title: 'Toutes' }, { title: 'En cours', count: 7 }, { title: 'Comptes clients' }],
      },
      { title: 'Caisse', icon: CashierIcon },
      { title: 'Cuisine', icon: ChefHatIcon, count: 3 },
      { title: 'Salle et service', icon: ServingFoodIcon },
    ],
  },
  {
    label: 'Carte',
    items: [
      {
        title: 'Menus et plats',
        icon: MenuRestaurantIcon,
        items: [{ title: 'Cartes' }, { title: 'Catégories' }, { title: 'Plats' }],
      },
      { title: 'QR codes', icon: QrCode01Icon },
      {
        title: 'Marketing',
        icon: Megaphone01Icon,
        items: [{ title: 'Annonces' }, { title: 'Coupons' }, { title: 'Suggestions' }],
      },
    ],
  },
  {
    label: 'Gestion',
    items: [
      { title: 'Stock et recettes', icon: Package01Icon },
      { title: 'Rapports', icon: Analytics01Icon },
      { title: 'Réglages', icon: SlidersHorizontalIcon },
      { title: 'Aide', icon: HelpCircleIcon },
    ],
  },
];

// Same four metrics and footers as the current MetricsRow; layout from shadcn dashboard-01 SectionCards.
const KPIS = [
  {
    label: 'Chiffre du jour',
    value: '1 847 000',
    unit: 'FCFA',
    icon: Coins01Icon,
    trend: '+12,4 %',
    up: true,
    headline: 'En hausse par rapport à hier',
    foot: "Total encaissé aujourd'hui",
  },
  {
    label: 'Commandes',
    value: '86',
    icon: ShoppingBag01Icon,
    trend: '+9',
    up: true,
    headline: '7 commandes en cours',
    foot: 'En temps réel',
  },
  {
    label: 'Ticket moyen',
    value: '21 477',
    unit: 'FCFA',
    icon: DivideSignIcon,
    trend: '-2,1 %',
    up: false,
    headline: 'En baisse par rapport à hier',
    foot: 'CA du jour / commandes du jour',
  },
  {
    label: 'Tables occupées',
    value: '14',
    unit: 'sur 22',
    icon: Chair01Icon,
    trend: '64 %',
    headline: 'Service en cours',
    foot: 'Salle, terrasse et bar',
  },
] as const;

type RevenueRange = '7j' | '30j' | '90j';

// 90 days as 12 weekly bars (weeks start on Monday). Today is Thursday 4 December 2026,
// so the week of 30 November is partial.
const WEEKS = [
  { label: '14 sept', surPlace: 6_400_000, emporter: 1_600_000 },
  { label: '21 sept', surPlace: 6_900_000, emporter: 1_800_000 },
  { label: '28 sept', surPlace: 7_200_000, emporter: 1_900_000 },
  { label: '5 oct', surPlace: 6_800_000, emporter: 2_000_000 },
  { label: '12 oct', surPlace: 7_400_000, emporter: 2_100_000 },
  { label: '19 oct', surPlace: 7_800_000, emporter: 2_200_000 },
  { label: '26 oct', surPlace: 7_100_000, emporter: 2_000_000 },
  { label: '2 nov', surPlace: 7_900_000, emporter: 2_300_000 },
  { label: '9 nov', surPlace: 8_300_000, emporter: 2_400_000 },
  { label: '16 nov', surPlace: 7_600_000, emporter: 2_200_000 },
  { label: '23 nov', surPlace: 8_600_000, emporter: 2_600_000 },
  { label: '30 nov', surPlace: 4_900_000, emporter: 1_400_000 },
];

// Last 7 days, ending today (Thursday). Today's total matches the "Chiffre du jour" card.
const DAYS = [
  { label: 'ven', surPlace: 1_350_000, emporter: 400_000 },
  { label: 'sam', surPlace: 1_750_000, emporter: 500_000 },
  { label: 'dim', surPlace: 1_500_000, emporter: 450_000 },
  { label: 'lun', surPlace: 950_000, emporter: 300_000 },
  { label: 'mar', surPlace: 1_050_000, emporter: 320_000 },
  { label: 'mer', surPlace: 1_200_000, emporter: 350_000 },
  { label: 'jeu', surPlace: 1_450_000, emporter: 397_000 },
];

const REVENUE_BY_RANGE: Record<RevenueRange, typeof WEEKS> = {
  '7j': DAYS,
  '30j': WEEKS.slice(-5),
  '90j': WEEKS,
};

/** Index of the last complete bar (the last one is partial: current week or today). */
const lastComplete = (n: number) => n - 2;

const revenueConfig = {
  surPlace: { label: 'Sur place', color: 'var(--c-emporter)' },
  emporter: {
    label: 'À emporter',
    color: 'color-mix(in oklch, var(--c-emporter) 22%, var(--app-card))',
  },
} satisfies ChartConfig;

// "30 derniers jours" = the last 4 complete weeks of the chart (2, 9, 16 and 23 November).
const LAST_4_WEEKS_TOTAL = WEEKS.slice(-5, -1).reduce((a, w) => a + w.surPlace + w.emporter, 0);
const CATEGORY_VALUES = { plats: 22_950_000, boissons: 10_150_000, desserts: 4_500_000 };
const CATEGORIES = [
  { key: 'plats', name: 'Plats', value: CATEGORY_VALUES.plats, fill: 'var(--color-plats)' },
  {
    key: 'boissons',
    name: 'Boissons et vins',
    value: CATEGORY_VALUES.boissons,
    fill: 'var(--color-boissons)',
  },
  {
    key: 'desserts',
    name: 'Desserts',
    value: CATEGORY_VALUES.desserts,
    fill: 'var(--color-desserts)',
  },
  {
    key: 'entrees',
    name: 'Entrées',
    value: LAST_4_WEEKS_TOTAL - Object.values(CATEGORY_VALUES).reduce((a, v) => a + v, 0),
    fill: 'var(--color-entrees)',
  },
];
const CATEGORY_TOTAL = CATEGORIES.reduce((a, c) => a + c.value, 0);
const CATEGORY_TOTAL_LABEL = `${(CATEGORY_TOTAL / 1_000_000).toFixed(1).replace('.', ',')} M`;

const categoryConfig = {
  plats: { label: 'Plats', color: 'var(--chart-1)' },
  boissons: { label: 'Boissons et vins', color: 'var(--chart-2)' },
  desserts: { label: 'Desserts', color: 'var(--chart-4)' },
  entrees: { label: 'Entrées', color: 'var(--chart-3)' },
} satisfies ChartConfig;

type Order = {
  title: string;
  where: string;
  when: string;
  amount: number;
  status: 'En attente' | 'En cuisine' | 'Prête' | 'Servie';
};

const STATUS_BADGE = {
  'En attente': 'warning',
  'En cuisine': 'info',
  Prête: 'success',
  Servie: 'muted',
} as const;

const ORDERS: Order[] = [
  {
    title: 'Commande #2050',
    where: 'Salle, table 9',
    when: 'il y a 2 min',
    amount: 28_500,
    status: 'En attente',
  },
  {
    title: 'Commande #2049',
    where: 'Terrasse, table 3',
    when: 'il y a 6 min',
    amount: 41_000,
    status: 'En cuisine',
  },
  {
    title: 'Commande #2048',
    where: 'Bar, table 2',
    when: 'il y a 11 min',
    amount: 12_000,
    status: 'Prête',
  },
  {
    title: 'Commande #2047',
    where: 'Salle, table 5',
    when: 'il y a 18 min',
    amount: 63_500,
    status: 'Servie',
  },
  {
    title: 'Commande #2046',
    where: 'Salle, table 12',
    when: 'il y a 25 min',
    amount: 35_000,
    status: 'Servie',
  },
];

// Food only, sorted by quantity sold (descending).
const DISHES = [
  {
    name: 'Filet de capitaine',
    photo: '/preview/dish-capitaine.jpg',
    stock: 4,
    price: 14_500,
    sold: 23,
  },
  { name: 'Magret de canard laqué', icon: Restaurant01Icon, stock: 14, price: 17_000, sold: 21 },
  { name: 'Carpaccio de bœuf', icon: Restaurant01Icon, stock: 12, price: 9_500, sold: 19 },
  { name: 'Fondant au chocolat', icon: Restaurant01Icon, stock: 20, price: 6_000, sold: 17 },
  { name: 'Côte de bœuf maturée', icon: Restaurant01Icon, stock: 9, price: 38_000, sold: 11 },
];

// ---------------------------------------------------------------------------

export function DashboardPreview() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(new URLSearchParams(window.location.search).get('theme') === 'dark');
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn('admin-shell bg-sidebar text-app-text', dark && 'dark')}>
        <SidebarProvider>
          <AppSidebar dark={dark} onDarkChange={setDark} />
          <SidebarInset>
            <Topbar />
            <main className="@container/main grid gap-4 p-4 md:p-6">
              <KpiRow />
              <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
                <RevenueCard />
                <CategoryCard />
              </div>
              <div className="grid gap-4 xl:grid-cols-[1fr_1.35fr]">
                <OrdersCard />
                <DishesCard />
              </div>
            </main>
          </SidebarInset>
        </SidebarProvider>
      </div>
    </MotionConfig>
  );
}

function AppSidebar({ dark, onDarkChange }: { dark: boolean; onDarkChange: (v: boolean) => void }) {
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <div className="flex h-10 items-center justify-between gap-2 px-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:hidden">
            <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Ico icon={Restaurant01Icon} />
            </div>
            <span className="text-base font-semibold tracking-tight">Attabl</span>
          </div>
          <SidebarToggle />
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="border border-sidebar-border bg-background">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-xs font-semibold">
                LP
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">La Parisienne</span>
                <span className="truncate text-xs text-muted-foreground">Abidjan, Cocody</span>
              </div>
              <Ico icon={UnfoldMoreIcon} className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="uppercase tracking-wider">
              {group.label}
            </SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => (
                <NavEntry key={item.title} item={item} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DarkModeRow dark={dark} onDarkChange={onDarkChange} />
          </SidebarMenuItem>
        </SidebarMenu>
        <Card className="gap-0 group-data-[collapsible=icon]:hidden [@media(max-height:820px)]:hidden">
          <CardContent className="grid gap-1 p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              Plan Starter <Badge variant="info">Essai</Badge>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">
              Votre essai se termine dans{' '}
              <span className="font-medium text-app-text">12 jours</span>.
            </p>
            <UpgradeButton />
          </CardContent>
        </Card>
      </SidebarFooter>
    </Sidebar>
  );
}

/** Same behaviour as shadcn SidebarTrigger, with the page's Hugeicons glyph. */
function SidebarToggle({ className }: { className?: string }) {
  const { toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('size-7 px-0 text-muted-foreground', className)}
      onClick={toggleSidebar}
      aria-label="Afficher ou masquer le menu"
    >
      <Ico icon={SidebarLeftIcon} />
    </Button>
  );
}

function Count({ value }: { value: number }) {
  // Reference sidebar: plain underlined counts, no pill.
  return (
    <SidebarMenuBadge className="text-xs font-normal text-muted-foreground underline underline-offset-2">
      {value}
    </SidebarMenuBadge>
  );
}

function NavEntry({ item }: { item: NavItem }) {
  if (!item.items) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton isActive={item.active} tooltip={item.title}>
          <Ico icon={item.icon} />
          <span>{item.title}</span>
        </SidebarMenuButton>
        {item.count ? <Count value={item.count} /> : null}
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible asChild defaultOpen={item.title === 'Commandes'} className="group/collapsible">
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton tooltip={item.title}>
            <Ico icon={item.icon} />
            <span>{item.title}</span>
            <Ico
              icon={ArrowDown01Icon}
              className="ml-auto text-muted-foreground transition-transform duration-200 group-data-[state=open]/collapsible:rotate-180"
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {item.items.map((sub) => (
              <SidebarMenuSubItem key={sub.title}>
                <SidebarMenuSubButton asChild>
                  <a href="#">
                    <span>{sub.title}</span>
                    {sub.count ? (
                      <span className="ml-auto text-xs text-muted-foreground underline underline-offset-2 tabular-nums">
                        {sub.count}
                      </span>
                    ) : null}
                  </a>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function DarkModeRow({
  dark,
  onDarkChange,
}: {
  dark: boolean;
  onDarkChange: (v: boolean) => void;
}) {
  return (
    <SidebarMenuButton asChild tooltip="Mode sombre">
      <label className="cursor-pointer">
        <Ico icon={Moon02Icon} />
        <span>Mode sombre</span>
        <Switch
          checked={dark}
          onCheckedChange={onDarkChange}
          className="ml-auto"
          aria-label="Mode sombre"
        />
      </label>
    </SidebarMenuButton>
  );
}

function UpgradeButton() {
  return (
    <Button size="sm">
      <Ico icon={CircleArrowUp01Icon} />
      Passer au plan Pro
    </Button>
  );
}

function InviteButton() {
  return (
    <Button
      variant="outline"
      size="sm"
      className="ml-3 size-8 rounded-full px-0"
      aria-label="Inviter un membre"
    >
      <Ico icon={PlusSignIcon} />
    </Button>
  );
}

function BellButton() {
  return (
    <Button
      variant="outline"
      size="sm"
      className="relative w-9 px-0"
      aria-label="Notifications, 3 nouvelles"
    >
      <Ico icon={Notification02Icon} />
      <Badge
        variant="destructive"
        aria-hidden="true"
        className="absolute -right-1.5 -top-1.5 h-4 min-w-4 justify-center px-1 text-[10px] leading-none tabular-nums ring-2 ring-background"
      >
        3
      </Badge>
    </Button>
  );
}

function SearchField() {
  return (
    <div className="relative hidden md:block">
      <Ico
        icon={Search01Icon}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <Input placeholder="Rechercher" className="h-9 w-56 pl-8 pr-12" aria-label="Rechercher" />
      <Kbd className="absolute right-2 top-1/2 -translate-y-1/2">⌘ K</Kbd>
    </div>
  );
}

function Topbar() {
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b border-app-border px-4 md:px-6">
      <SidebarToggle className="-ml-1 md:hidden" />
      <Separator
        orientation="vertical"
        className="mr-2 data-[orientation=vertical]:h-4 md:hidden"
      />
      <h1 className="text-base font-medium">Tableau de bord</h1>

      <div className="ml-auto flex items-center gap-2">
        <div className="hidden items-center -space-x-2 lg:flex">
          {[
            { src: '/preview/av-chef.jpg', alt: 'Chef de cuisine', fb: 'CH' },
            { src: '/preview/av-patron.jpg', alt: 'Gérant', fb: 'GE' },
          ].map((a) => (
            <Avatar key={a.src} className="size-8 ring-2 ring-background">
              <AvatarImage src={a.src} alt={a.alt} />
              <AvatarFallback>{a.fb}</AvatarFallback>
            </Avatar>
          ))}
          <Avatar className="size-8 ring-2 ring-background">
            <AvatarFallback className="text-xs">+4</AvatarFallback>
          </Avatar>
          <InviteButton />
        </div>
        <Separator
          orientation="vertical"
          className="mx-1 hidden data-[orientation=vertical]:h-4 lg:block"
        />
        <SearchField />
        <BellButton />
        <Avatar className="size-9">
          <AvatarImage src="/preview/av-aicha.jpg" alt="Aïcha, gérante" />
          <AvatarFallback>AI</AvatarFallback>
        </Avatar>
      </div>
    </header>
  );
}

function KpiRow() {
  return (
    <div className="grid grid-cols-1 gap-4 @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
      {KPIS.map((k) => (
        <Card key={k.label} className="@container/card flex flex-col">
          <CardHeader className="flex-row items-start gap-3 space-y-0 p-5 pb-3">
            <Tile icon={k.icon} />
            <div className="min-w-0 flex-1">
              <CardDescription>{k.label}</CardDescription>
              <CardTitle className="mt-1 whitespace-nowrap text-2xl font-semibold tracking-tight tabular-nums @[250px]/card:text-3xl">
                {k.value}
                {'unit' in k ? (
                  <span className="ml-1 text-sm font-normal tracking-normal text-muted-foreground">
                    {k.unit}
                  </span>
                ) : null}
              </CardTitle>
            </div>
          </CardHeader>
          <CardFooter className="mt-auto flex-col items-start gap-1 px-5 pb-5 pt-0 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {'up' in k ? (
                <Badge variant={k.up ? 'success' : 'destructive'} className="gap-1">
                  <Ico icon={k.up ? ArrowUpRight01Icon : ArrowDownRight01Icon} size={12} />
                  {k.trend}
                </Badge>
              ) : (
                <Badge variant="secondary">{k.trend}</Badge>
              )}
              <p className="font-medium">{k.headline}</p>
            </div>
            <p className="text-muted-foreground">{k.foot}</p>
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}

function CardHead({
  icon,
  title,
  children,
}: {
  icon: Icon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <CardHeader className="flex-row items-center gap-2 space-y-0 pb-0">
      <CardTitle className="flex items-center gap-2 text-base">
        <Ico icon={icon} className="text-muted-foreground" />
        {title}
      </CardTitle>
      {children ? <div className="ml-auto flex items-center gap-2">{children}</div> : null}
    </CardHeader>
  );
}

function RevenueCard() {
  const [range, setRange] = useState<RevenueRange>('90j');
  const data = REVENUE_BY_RANGE[range];
  const [active, setActive] = useState(lastComplete(WEEKS.length));
  const changeRange = (v: string) => {
    setRange(v as RevenueRange);
    setActive(lastComplete(REVENUE_BY_RANGE[v as RevenueRange].length));
  };
  return (
    <Card className="min-w-0">
      <CardHead icon={ChartHistogramIcon} title="Chiffre d'affaires">
        <Tabs value={range} onValueChange={changeRange}>
          <TabsList>
            <TabsTrigger value="7j">7 jours</TabsTrigger>
            <TabsTrigger value="30j">30 jours</TabsTrigger>
            <TabsTrigger value="90j">90 jours</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHead>
      <CardContent className="pt-4">
        <div className="mb-3 flex gap-4 text-xs text-muted-foreground">
          {(Object.keys(revenueConfig) as (keyof typeof revenueConfig)[]).map((key) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-[2px] border border-app-border"
                style={{ background: revenueConfig[key].color }}
              />
              {revenueConfig[key].label}
            </span>
          ))}
        </div>
        <ChartContainer key={range} config={revenueConfig} className="aspect-auto h-[280px] w-full">
          <BarChart
            data={data}
            margin={{ left: 0, right: 0, top: 8 }}
            onMouseMove={(s) => {
              const i = Number(s?.activeTooltipIndex);
              if (Number.isFinite(i)) setActive(i);
            }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={44}
              tickFormatter={(v: number) =>
                v ? `${String(+(v / 1_000_000).toFixed(1)).replace('.', ',')} M` : '0'
              }
            />
            <ChartTooltip
              cursor={false}
              defaultIndex={active}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  formatter={(value, name) => (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="text-muted-foreground">
                        {revenueConfig[name as keyof typeof revenueConfig]?.label}
                      </span>
                      <span className="font-medium tabular-nums">{fcfa(Number(value))}</span>
                    </div>
                  )}
                />
              }
            />
            <Bar dataKey="surPlace" stackId="a" radius={[0, 0, 6, 6]} maxBarSize={52}>
              {data.map((d, i) => (
                <Cell
                  key={d.label}
                  fill={
                    i === active
                      ? 'var(--color-surPlace)'
                      : 'color-mix(in oklch, var(--color-surPlace) 50%, var(--app-card))'
                  }
                />
              ))}
            </Bar>
            <Bar dataKey="emporter" stackId="a" radius={[6, 6, 0, 0]} maxBarSize={52}>
              {data.map((d, i) => (
                <Cell
                  key={d.label}
                  fill={
                    i === active
                      ? 'color-mix(in oklch, var(--color-surPlace) 32%, var(--app-card))'
                      : 'var(--color-emporter)'
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function CategoryCard() {
  return (
    <Card className="min-w-0">
      <CardHead icon={PieChart01Icon} title="Ventes par catégorie">
        <Button variant="outline" size="sm">
          Tout voir
        </Button>
      </CardHead>
      <CardContent className="pt-2">
        <ChartContainer config={categoryConfig} className="mx-auto aspect-square h-[200px]">
          <PieChart>
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  hideLabel
                  nameKey="key"
                  formatter={(v, _n, item) => (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="text-muted-foreground">{String(item.payload?.name)}</span>
                      <span className="font-medium tabular-nums">{fcfa(Number(v))}</span>
                    </div>
                  )}
                />
              }
            />
            <Pie
              data={CATEGORIES}
              dataKey="value"
              nameKey="key"
              innerRadius={72}
              outerRadius={86}
              paddingAngle={5}
              cornerRadius={8}
              strokeWidth={0}
            >
              <Label
                content={({ viewBox }) => {
                  if (!viewBox || !('cx' in viewBox)) return null;
                  return (
                    <text
                      x={viewBox.cx}
                      y={viewBox.cy}
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      <tspan
                        x={viewBox.cx}
                        y={(viewBox.cy ?? 0) - 10}
                        className="fill-muted-foreground text-xs"
                      >
                        30 derniers jours
                      </tspan>
                      <tspan
                        x={viewBox.cx}
                        y={(viewBox.cy ?? 0) + 12}
                        className="fill-app-text text-xl font-semibold"
                      >
                        {CATEGORY_TOTAL_LABEL}
                      </tspan>
                    </text>
                  );
                }}
              />
            </Pie>
          </PieChart>
        </ChartContainer>
        <ul className="mt-4 grid gap-3 text-sm">
          {CATEGORIES.map((c) => (
            <li key={c.key} className="grid grid-cols-[8px_1fr_auto_40px] items-center gap-2">
              <span
                className="size-2 rounded-[2px]"
                style={{ background: categoryConfig[c.key as keyof typeof categoryConfig].color }}
              />
              <span>{c.name}</span>
              <span className="tabular-nums text-muted-foreground">{fcfa(c.value)}</span>
              <span className="text-right font-medium tabular-nums">
                {Math.round((c.value / CATEGORY_TOTAL) * 100)} %
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const INCOMING = [
  { where: 'Bar, table 2', amount: 9_500 },
  { where: 'Terrasse, table 4', amount: 33_000 },
  { where: 'Salle, table 12', amount: 47_500 },
  { where: 'Salle, table 6', amount: 22_000 },
];

function OrdersCard() {
  // Demo only: a new order arrives every 7 s so the motion can be judged.
  const [items, setItems] = useState(ORDERS);
  useEffect(() => {
    let n = 2051;
    const id = setInterval(() => {
      const next = INCOMING[(n - 2051) % INCOMING.length];
      setItems((prev) => [
        {
          title: `Commande #${n++}`,
          where: next.where,
          when: "à l'instant",
          amount: next.amount,
          status: 'En attente',
        },
        ...prev.slice(0, 4),
      ]);
    }, 7000);
    return () => clearInterval(id);
  }, []);

  return (
    <Card className="min-w-0">
      <CardHead icon={Clock01Icon} title="Commandes récentes">
        <Button variant="outline" size="sm">
          Tout voir
        </Button>
      </CardHead>
      <CardContent className="grid gap-2 pt-4">
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((o) => (
            <motion.div
              layout
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ type: 'spring', duration: 0.45, bounce: 0.15 }}
              key={o.title}
              className="flex items-center gap-3 rounded-lg border border-app-border p-3"
            >
              <Tile icon={Invoice03Icon} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{o.title}</p>
                <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  {o.where}
                  <span className="size-[3px] rounded-full bg-current" />
                  {o.when}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 flex-col items-end gap-1">
                <Badge variant={STATUS_BADGE[o.status]}>{o.status}</Badge>
                <span className="text-xs font-medium tabular-nums">{fcfa(o.amount)}</span>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </CardContent>
    </Card>
  );
}

function DishesCard() {
  return (
    <Card className="min-w-0">
      <CardHead icon={Restaurant01Icon} title="Plats les plus commandés">
        <Button variant="outline" size="sm">
          <Ico icon={Sorting01Icon} />
          Trier
        </Button>
        <Button variant="outline" size="sm">
          <Ico icon={FilterHorizontalIcon} />
          Filtrer
        </Button>
      </CardHead>
      <CardContent className="pt-4">
        <div className="overflow-hidden rounded-lg border border-app-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plat</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="text-right">Prix</TableHead>
                <TableHead className="text-right">Vendus</TableHead>
                <TableHead className="text-right">Recette</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {DISHES.map((d) => (
                <TableRow key={d.name}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Avatar className="size-7 rounded-md">
                        {d.photo ? (
                          <AvatarImage src={d.photo} alt="" className="object-cover" />
                        ) : null}
                        <AvatarFallback className="rounded-md bg-app-elevated text-app-text-muted">
                          {d.icon ? <Ico icon={d.icon} size={14} /> : null}
                        </AvatarFallback>
                      </Avatar>
                      <span className="whitespace-nowrap">{d.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{d.stock}</TableCell>
                  <TableCell className="text-right tabular-nums">{fcfa(d.price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.sold}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fcfa(d.price * d.sold)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
