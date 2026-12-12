import { getCategoryVisual } from './categoryVisuals';

interface CategoryIconBadgeProps {
  macro: string;
  size?: 'sm' | 'md';
}

export default function CategoryIconBadge({ macro, size = 'md' }: CategoryIconBadgeProps) {
  const { bgClass, textClass, icon: Icon } = getCategoryVisual(macro);
  const box = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  return (
    <div
      className={`${box} rounded-xl flex items-center justify-center flex-shrink-0 ${bgClass} ${textClass}`}
      aria-hidden="true"
    >
      <Icon size={size === 'sm' ? 16 : 18} strokeWidth={2} />
    </div>
  );
}
