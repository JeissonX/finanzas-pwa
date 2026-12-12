import {
  Home,
  ShoppingCart,
  Car,
  HeartPulse,
  PartyPopper,
  Landmark,
  PawPrint,
  PiggyBank,
  Shapes,
  Briefcase,
  Banknote,
  Tag,
  type LucideIcon,
} from 'lucide-react';

export interface CategoryVisual {
  bgClass: string;
  textClass: string;
  barClass: string;
  icon: LucideIcon;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  'vivienda y servicios': {
    bgClass: 'bg-blue-50 dark:bg-blue-950/40',
    textClass: 'text-blue-600 dark:text-blue-400',
    barClass: 'bg-blue-500',
    icon: Home,
  },
  'alimentacion': {
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/40',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    barClass: 'bg-emerald-500',
    icon: ShoppingCart,
  },
  'transporte': {
    bgClass: 'bg-amber-50 dark:bg-amber-950/40',
    textClass: 'text-amber-600 dark:text-amber-400',
    barClass: 'bg-amber-500',
    icon: Car,
  },
  'salud y bienestar': {
    bgClass: 'bg-pink-50 dark:bg-pink-950/40',
    textClass: 'text-pink-600 dark:text-pink-400',
    barClass: 'bg-pink-500',
    icon: HeartPulse,
  },
  'ocio y suscripciones': {
    bgClass: 'bg-violet-50 dark:bg-violet-950/40',
    textClass: 'text-violet-600 dark:text-violet-400',
    barClass: 'bg-violet-500',
    icon: PartyPopper,
  },
  'pago deuda': {
    bgClass: 'bg-rose-50 dark:bg-rose-950/40',
    textClass: 'text-rose-600 dark:text-rose-400',
    barClass: 'bg-rose-500',
    icon: Landmark,
  },
  'mascota': {
    bgClass: 'bg-orange-50 dark:bg-orange-950/40',
    textClass: 'text-orange-600 dark:text-orange-400',
    barClass: 'bg-orange-500',
    icon: PawPrint,
  },
  'inversion y ahorro': {
    bgClass: 'bg-teal-50 dark:bg-teal-950/40',
    textClass: 'text-teal-600 dark:text-teal-400',
    barClass: 'bg-teal-500',
    icon: PiggyBank,
  },
  'varios': {
    bgClass: 'bg-slate-100 dark:bg-slate-800',
    textClass: 'text-slate-600 dark:text-slate-300',
    barClass: 'bg-slate-400',
    icon: Shapes,
  },
  'ingresos laborales': {
    bgClass: 'bg-sky-50 dark:bg-sky-950/40',
    textClass: 'text-sky-600 dark:text-sky-400',
    barClass: 'bg-sky-500',
    icon: Briefcase,
  },
  'otros ingresos': {
    bgClass: 'bg-lime-50 dark:bg-lime-950/40',
    textClass: 'text-lime-700 dark:text-lime-400',
    barClass: 'bg-lime-500',
    icon: Banknote,
  },
};

/** Fallback sobrio para macros personalizadas futuras. */
export const FALLBACK_CATEGORY_VISUAL: CategoryVisual = {
  bgClass: 'bg-slate-100 dark:bg-slate-800',
  textClass: 'text-slate-600 dark:text-slate-300',
  barClass: 'bg-slate-400',
  icon: Tag,
};

function normalizeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function getCategoryVisual(macro: string | undefined | null): CategoryVisual {
  if (!macro) return FALLBACK_CATEGORY_VISUAL;
  return CATEGORY_VISUALS[normalizeKey(macro)] ?? FALLBACK_CATEGORY_VISUAL;
}
