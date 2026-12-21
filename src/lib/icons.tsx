import type { ComponentType } from 'react';
import { HugeiconsIcon, type HugeiconsIconProps, type IconSvgElement } from '@hugeicons/react';
import {
  Alert02Icon,
  AlertCircleIcon,
  AppleIcon,
  ArrowDown01Icon,
  ArrowDownRight01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowLeftDoubleIcon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  ArrowRightDoubleIcon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
  ArrowUpRight01Icon,
  BeerIcon,
  CakeSliceIcon,
  Cancel01Icon,
  CancelCircleIcon,
  CandyIcon,
  CarrotIcon,
  CheckmarkCircle02Icon,
  ChefHatIcon,
  CherryIcon,
  ChickenThighsIcon,
  CircleArrowUp01Icon,
  CitrusIcon,
  Clock01Icon,
  CloudUploadIcon,
  Coffee02Icon,
  CookieIcon,
  Copy01Icon,
  CroissantIcon,
  CropIcon,
  Delete02Icon,
  Download04Icon,
  DrinkIcon,
  EggIcon,
  FileImageIcon,
  FireIcon,
  FishIcon,
  GlassWaterIcon,
  Globe02Icon,
  GrapesIcon,
  HamIcon,
  IceCream01Icon,
  ImageAdd01Icon,
  InformationCircleIcon,
  Key01Icon,
  Leaf01Icon,
  LinkSquare02Icon,
  Loading03Icon,
  Logout03Icon,
  MailValidation01Icon,
  MilkBottleIcon,
  MinusSignIcon,
  Moon02Icon,
  Notification01Icon,
  NotificationOff01Icon,
  NutIcon,
  PauseIcon,
  Pizza01Icon,
  PlayIcon,
  PlusSignIcon,
  PopcornIcon,
  QrCodeIcon,
  RefreshIcon,
  Restaurant01Icon,
  Rocket01Icon,
  RotateCcwIcon,
  SaladIcon,
  SandwichIcon,
  Search01Icon,
  SearchAddIcon,
  SearchMinusIcon,
  ShieldBanIcon,
  ShieldUserIcon,
  ShoppingBag01Icon,
  SodaCanIcon,
  SoupIcon,
  SpoonAndForkIcon,
  SquareLock02Icon,
  StarIcon,
  SteakIcon,
  Sun03Icon,
  SunriseIcon,
  Tick02Icon,
  UserAdd01Icon,
  ViewIcon,
  ViewOffSlashIcon,
  WheatIcon,
  WifiOff01Icon,
} from '@hugeicons/core-free-icons';

/**
 * Hugeicons exposed as ready-to-render components, for the places that pass an
 * icon around as a component. Elsewhere, use HugeiconsIcon directly.
 */
export type IconProps = Omit<HugeiconsIconProps, 'icon'>;
export type IconComponent = ComponentType<IconProps>;

function make(icon: IconSvgElement): IconComponent {
  return function Icon({ strokeWidth = 1.5, ...props }: IconProps) {
    return <HugeiconsIcon icon={icon} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
  };
}

export const AlertCircle = make(AlertCircleIcon);
export const AlertTriangle = make(Alert02Icon);
export const Apple = make(AppleIcon);
export const ArrowDown = make(ArrowDown01Icon);
export const ArrowDownRight = make(ArrowDownRight01Icon);
export const ArrowLeft = make(ArrowLeft02Icon);
export const ArrowRight = make(ArrowRight02Icon);
export const ArrowUp = make(ArrowUp01Icon);
export const ArrowUpCircle = make(CircleArrowUp01Icon);
export const ArrowUpDown = make(ArrowUpDownIcon);
export const ArrowUpRight = make(ArrowUpRight01Icon);
export const Beef = make(SteakIcon);
export const Beer = make(BeerIcon);
export const Bell = make(Notification01Icon);
export const BellOff = make(NotificationOff01Icon);
export const CakeSlice = make(CakeSliceIcon);
export const Candy = make(CandyIcon);
export const Carrot = make(CarrotIcon);
export const Check = make(Tick02Icon);
export const CheckCircle = make(CheckmarkCircle02Icon);
export const CheckCircle2 = make(CheckmarkCircle02Icon);
export const ChefHat = make(ChefHatIcon);
export const Cherry = make(CherryIcon);
export const ChevronLeft = make(ArrowLeft01Icon);
export const ChevronRight = make(ArrowRight01Icon);
export const ChevronsLeft = make(ArrowLeftDoubleIcon);
export const ChevronsRight = make(ArrowRightDoubleIcon);
export const Citrus = make(CitrusIcon);
export const Clock = make(Clock01Icon);
export const Coffee = make(Coffee02Icon);
export const Cookie = make(CookieIcon);
export const Copy = make(Copy01Icon);
export const Croissant = make(CroissantIcon);
export const Crop = make(CropIcon);
export const CupSoda = make(SodaCanIcon);
export const Download = make(Download04Icon);
export const Drumstick = make(ChickenThighsIcon);
export const Egg = make(EggIcon);
export const ExternalLink = make(LinkSquare02Icon);
export const Eye = make(ViewIcon);
export const EyeOff = make(ViewOffSlashIcon);
export const FileImage = make(FileImageIcon);
export const Fish = make(FishIcon);
export const Flame = make(FireIcon);
export const GlassWater = make(GlassWaterIcon);
export const Globe = make(Globe02Icon);
export const Grape = make(GrapesIcon);
export const Ham = make(HamIcon);
export const IceCream2 = make(IceCream01Icon);
export const ImagePlus = make(ImageAdd01Icon);
export const Info = make(InformationCircleIcon);
export const KeyRound = make(Key01Icon);
export const Leaf = make(Leaf01Icon);
export const Loader2 = make(Loading03Icon);
export const Lock = make(SquareLock02Icon);
export const LogOut = make(Logout03Icon);
export const MailCheck = make(MailValidation01Icon);
export const Martini = make(DrinkIcon);
export const Milk = make(MilkBottleIcon);
export const Minus = make(MinusSignIcon);
export const Moon = make(Moon02Icon);
export const Nut = make(NutIcon);
export const Pause = make(PauseIcon);
export const Pizza = make(Pizza01Icon);
export const Play = make(PlayIcon);
export const Plus = make(PlusSignIcon);
export const Popcorn = make(PopcornIcon);
export const QrCode = make(QrCodeIcon);
export const RefreshCw = make(RefreshIcon);
export const Rocket = make(Rocket01Icon);
export const RotateCcw = make(RotateCcwIcon);
export const Salad = make(SaladIcon);
export const Sandwich = make(SandwichIcon);
export const Search = make(Search01Icon);
export const ShieldCheck = make(ShieldUserIcon);
export const ShieldX = make(ShieldBanIcon);
export const ShoppingBag = make(ShoppingBag01Icon);
export const Soup = make(SoupIcon);
export const Star = make(StarIcon);
export const Sun = make(Sun03Icon);
export const Sunrise = make(SunriseIcon);
export const Trash2 = make(Delete02Icon);
export const TriangleAlert = make(Alert02Icon);
export const UploadCloud = make(CloudUploadIcon);
export const UserPlus = make(UserAdd01Icon);
export const Utensils = make(SpoonAndForkIcon);
export const UtensilsCrossed = make(Restaurant01Icon);
export const Wheat = make(WheatIcon);
export const WifiOff = make(WifiOff01Icon);
export const Wine = make(DrinkIcon);
export const X = make(Cancel01Icon);
export const XCircle = make(CancelCircleIcon);
export const ZoomIn = make(SearchAddIcon);
export const ZoomOut = make(SearchMinusIcon);
