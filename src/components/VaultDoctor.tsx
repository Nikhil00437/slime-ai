import React, { useMemo, useState } from 'react';
import { ChevronDown, ShieldCheck, AlertTriangle, Bug } from 'lucide-react';
import type { MemoryEntry } from '../types';
import { SlimeDoodle, type SlimeDoodleVariant } from './art/SlimeDoodles';

/**
 * Vault Doctor — a local, LLM-free health check for the memory vault.
 *
 * Pure heuristics over the entry list (no network, no model): exact
 * duplicates, junk-length entries, stale ephemeral notes, and crowding.
 * Status maps to a chibi doodle so the vault's health is legible at a
 * glance: vault keeper (healthy), thinking slime (needs attention),
 * glitch slime (corrupted).
 */

export type VaultHealthStatus = 'healthy' | 'attention' | 'corrupted';

export interface VaultHealth {
  status: VaultHealthStatus;
  issues: string[];
  /** Entries that would fail the heuristics, by issue. */
  duplicateCount: number;
  junkCount: number;
  staleCount: number;
  total: number;
}

export interface AnalyzeVaultOptions {
  now?: number;
  /** Ephemeral entries older than this (ms) are stale. Default 7 days. */
  staleAfterMs?: number;
  /** Entry count above which the vault is "crowded". Default 150. */
  crowdedAbove?: number;
}

export function analyzeVaultHealth(
  entries: readonly MemoryEntry[],
  options: AnalyzeVaultOptions = {},
): VaultHealth {
  const {
    now = Date.now(),
    staleAfterMs = 7 * 24 * 60 * 60 * 1000,
    crowdedAbove = 150,
  } = options;

  const issues: string[] = [];

  // Exact duplicates (case-insensitive, trimmed content).
  const seen = new Set<string>();
  let duplicateCount = 0;
  for (const e of entries) {
    const key = e.content.trim().toLowerCase();
    if (seen.has(key)) duplicateCount++;
    else seen.add(key);
  }
  if (duplicateCount > 0) {
    issues.push(`${duplicateCount} duplicate ${duplicateCount === 1 ? 'entry' : 'entries'} — run an audit to merge them`);
  }

  // Junk: entries too short to carry meaning.
  const junkCount = entries.filter((e) => e.content.trim().length < 3).length;
  if (junkCount > 0) {
    issues.push(`${junkCount} junk ${junkCount === 1 ? 'entry' : 'entries'} (under 3 characters)`);
  }

  // Stale ephemeral notes that outlived their purpose.
  const staleCount = entries.filter(
    (e) => e.category === 'ephemerally' && now - e.createdAt > staleAfterMs,
  ).length;
  if (staleCount > 0) {
    issues.push(`${staleCount} stale ephemeral ${staleCount === 1 ? 'note' : 'notes'} (older than 7 days)`);
  }

  // Crowding.
  if (entries.length > crowdedAbove) {
    issues.push(`Vault is crowded (${entries.length} entries) — consider an audit pass`);
  }

  const junkRatio = entries.length > 0 ? (duplicateCount + junkCount) / entries.length : 0;
  const status: VaultHealthStatus =
    entries.length === 0 || junkRatio > 0.25 ? (entries.length === 0 ? 'healthy' : 'corrupted') : issues.length > 0 ? 'attention' : 'healthy';

  return { status, issues, duplicateCount, junkCount, staleCount, total: entries.length };
}

const STATUS_META: Record<VaultHealthStatus, {
  label: string;
  doodle: SlimeDoodleVariant;
  tone: string;
  icon: React.ReactNode;
}> = {
  healthy: {
    label: 'Vault Stable',
    doodle: 'vault',
    tone: 'text-slime-300 border-slime-500/30 bg-slime-950/20',
    icon: <ShieldCheck size={14} className="text-slime-400" />,
  },
  attention: {
    label: 'Vault Needs Attention',
    doodle: 'think',
    tone: 'text-amber-300 border-amber-500/30 bg-amber-950/20',
    icon: <AlertTriangle size={14} className="text-amber-400" />,
  },
  corrupted: {
    label: 'Vault Degraded',
    doodle: 'glitch',
    tone: 'text-red-300 border-red-500/30 bg-red-950/20',
    icon: <Bug size={14} className="text-red-400" />,
  },
};

export const VaultDoctor: React.FC<{
  entries: readonly MemoryEntry[];
  options?: AnalyzeVaultOptions;
  className?: string;
}> = ({ entries, options, className = '' }) => {
  const health = useMemo(() => analyzeVaultHealth(entries, options), [entries, options]);
  const [expanded, setExpanded] = useState(false);
  const meta = STATUS_META[health.status];

  return (
    <div className={`rounded-xl border ${meta.tone} px-3 py-2 ${className}`} data-testid="vault-doctor">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-2.5 text-left cursor-pointer"
        aria-expanded={expanded}
      >
        <SlimeDoodle variant={meta.doodle} size={34} title={`Vault health: ${meta.label}`} />
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 text-xs font-semibold">
            {meta.icon}
            {meta.label}
          </span>
          <span className="block text-[10px] font-mono opacity-80">
            {health.total} {health.total === 1 ? 'entry' : 'entries'}
            {health.issues.length > 0 && ` — ${health.issues.length} ${health.issues.length === 1 ? 'issue' : 'issues'}`}
          </span>
        </span>
        {health.issues.length > 0 && (
          <ChevronDown
            size={14}
            className={`opacity-70 transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      {expanded && health.issues.length > 0 && (
        <ul className="mt-2 pt-2 border-t border-current/20 space-y-1">
          {health.issues.map((issue) => (
            <li key={issue} className="text-[11px] font-mono leading-relaxed">
              • {issue}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default VaultDoctor;
