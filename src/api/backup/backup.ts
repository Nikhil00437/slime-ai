/**
 * Vault backup envelope.
 *
 * A backup is a single downloadable JSON file holding everything the
 * user owns: conversations, settings (incl. quick prompts), user
 * memory, tool levels, and the RAG store. API keys are deliberately
 * NOT included — a backup file must stay safe to share/store.
 *
 * `version` lets future formats migrate; `isBackupEnvelope` is the
 * trust-boundary guard used by the import path before any state is
 * touched. Legacy partial payloads (conversations and/or settings
 * only) remain valid imports.
 */
import type { Conversation, AppSettings, ToolLevel } from '../../types';
import type { UserMemory } from '../vault';
import type { RagStoreSnapshot } from '../rag/store';

export interface BackupEnvelope {
  version: 1;
  exportedAt: number;
  conversations: Conversation[];
  settings: Partial<AppSettings>;
  userMemory: UserMemory | null;
  toolLevels: Record<string, ToolLevel>;
  rag: RagStoreSnapshot;
}

export interface BackupData {
  conversations: Conversation[];
  settings: Partial<AppSettings>;
  userMemory: UserMemory | null;
  toolLevels: Record<string, ToolLevel>;
  rag: RagStoreSnapshot;
}

export function buildBackup(data: BackupData, now: number = Date.now()): BackupEnvelope {
  return { version: 1, exportedAt: now, ...data };
}

export function isBackupEnvelope(value: unknown): value is BackupEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.version !== undefined && v.version !== 1) return false;
  if (v.conversations !== undefined && !Array.isArray(v.conversations)) return false;
  if (v.settings !== undefined && (typeof v.settings !== 'object' || v.settings === null || Array.isArray(v.settings))) return false;
  if (v.toolLevels !== undefined && (typeof v.toolLevels !== 'object' || v.toolLevels === null || Array.isArray(v.toolLevels))) return false;
  if (v.userMemory !== undefined && v.userMemory !== null && (typeof v.userMemory !== 'object' || Array.isArray(v.userMemory))) return false;
  if (v.rag !== undefined && (typeof v.rag !== 'object' || v.rag === null || Array.isArray(v.rag))) return false;
  return true;
}
