// Shared lucide icon maps so data files (types.ts, browserDetection.ts) can
// reference icons by name while components render a consistent icon vocabulary.
import React from 'react';
import {
  Sprout,
  HelpCircle,
  Flame,
  Eye,
  Ghost,
  Landmark,
  Tornado,
  Search,
  Wrench,
  Settings2,
  Target,
  Star,
  Globe,
  Shield,
  Compass,
  CircleAlert,
  LucideIcon,
} from 'lucide-react';

export const PERSONALITY_ICONS: Record<string, LucideIcon> = {
  mentor: Sprout,
  'skeptical-friend': HelpCircle,
  'hype-man': Flame,
  'silent-observer': Eye,
  'devil-advocate': Ghost,
  'elder-wisdom': Landmark,
  'chaos-agent': Tornado,
  'detail-oriented': Search,
};

export const RANK_ICONS: Record<string, LucideIcon> = {
  basic: Wrench,
  advanced: Settings2,
  expert: Target,
  master: Star,
  legendary: Flame,
};

export const BROWSER_ICONS: Record<string, LucideIcon> = {
  chrome: Globe,
  brave: Shield,
  edge: Compass,
  opera: CircleAlert,
  firefox: Flame,
  safari: Compass,
  unknown: CircleAlert,
};

interface IconProps {
  map: Record<string, LucideIcon>;
  name: string;
  size?: number;
  className?: string;
  label?: string;
}

export const IconFromMap: React.FC<IconProps> = ({ map, name, size = 14, className, label }) => {
  const Cmp = map[name];
  if (!Cmp) return null;
  return <Cmp size={size} className={className} aria-hidden={label ? undefined : true} aria-label={label} />;
};

export const PersonalityIcon: React.FC<{ id: string; size?: number; className?: string }> = ({ id, size, className }) => (
  <IconFromMap map={PERSONALITY_ICONS} name={id} size={size} className={className} />
);

export const RankIcon: React.FC<{ rank: string; size?: number; className?: string; label?: string }> = ({ rank, size, className, label }) => (
  <IconFromMap map={RANK_ICONS} name={rank} size={size} className={className} label={label} />
);

export const BrowserIcon: React.FC<{ type: string; size?: number; className?: string }> = ({ type, size, className }) => (
  <IconFromMap map={BROWSER_ICONS} name={type} size={size} className={className} />
);
