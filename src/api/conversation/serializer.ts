/**
 * Conversation <-> Markdown (de)serialization — the single source of
 * truth for the on-disk chat format. Used by both the web Vault
 * (`src/api/vault.ts`) and the Electron Vault (`electron/lib/vaultStore.ts`).
 *
 * Pure module (ADR-0002): no DOM, no File System Access, no I/O. The
 * on-disk format is Markdown with YAML frontmatter; every message is a
 * `## Role (timestamp)` section. Sidebar blocks, tool calls, compare
 * responses and attachments are stored as inline `[key: json]` markers
 * so the file stays human-readable.
 *
 * `formatVersion` is written to every file so future format changes can
 * migrate old files instead of silently corrupting them.
 */

import { Conversation, ChatMessage, ProviderType, SidebarBlockType } from '../../types';

/** Bump when the on-disk format changes incompatibly. */
export const FORMAT_VERSION = 1;

interface ChatFrontmatter {
  id?: string;
  title?: string;
  model?: string;
  models?: string[];
  provider?: ProviderType;
  createdAt?: number;
  updatedAt?: number;
  memoryEnabled?: boolean;
  ragKnowledgeBaseId?: string;
  parentId?: string;
  forkPointMessageId?: string;
  branchDepth?: number;
  agentSteps?: unknown[];
  sidebarData?: unknown;
}

function formatTimestamp(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().split('T')[0];
}

/** Quote a frontmatter string value so embedded quotes/newlines survive a round-trip. */
function fmString(value: string): string {
  return JSON.stringify(value);
}

const MARKER_PREFIXES = [
  '[sidebar:',
  '[thinking:',
  '[processing:',
  '[coding:',
  '[toolCalls:',
  '[toolCallId:',
  '[compareResponses:',
  '[id:',
];

/** Raw value of a `[marker: value]` line (value runs to the last `]` on the line). */
function markerLineValue(sectionContent: string, marker: string): string | undefined {
  const prefix = `[${marker}:`;
  for (const line of sectionContent.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith(prefix)) {
      const end = trimmed.lastIndexOf(']');
      return trimmed.slice(prefix.length, end === -1 ? undefined : end).trim();
    }
  }
  return undefined;
}

function parseMarkerJson(sectionContent: string, marker: string): unknown {
  const raw = markerLineValue(sectionContent, marker);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Remove whole marker lines (JSON-safe: nested `]` inside a marker line stays intact). */
function stripMarkerLines(content: string): string {
  return content
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim();
      return !MARKER_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
    })
    .join('\n')
    .trim();
}

export function conversationToMarkdown(conv: Conversation): string {
  // Extract all unique model IDs from messages (only for assistant messages)
  const modelIds = [...new Set(
    conv.messages
      .filter(m => m.role === 'assistant' && m.model)
      .map(m => m.model)
  )];

  const frontmatterLines = [
    `id: ${fmString(conv.id)}`,
    `title: ${fmString(conv.title)}`,
    `model: ${fmString(conv.modelId)}`,
    `formatVersion: ${FORMAT_VERSION}`,
  ];

  if (modelIds.length > 0) {
    frontmatterLines.push(`models: ${JSON.stringify(modelIds)}`);
  }

  frontmatterLines.push(
    `provider: ${fmString(conv.provider)}`,
    `createdAt: ${conv.createdAt}`,
    `updatedAt: ${conv.updatedAt}`
  );

  // Fork lineage so branches survive vault round-trips.
  if (conv.parentId) {
    frontmatterLines.push(
      `parentId: ${fmString(conv.parentId)}`,
      `forkPointMessageId: ${fmString(conv.forkPointMessageId ?? '')}`,
      `branchDepth: ${conv.branchDepth ?? 1}`
    );
  }

  if (conv.memoryEnabled !== undefined) {
    frontmatterLines.push(`memoryEnabled: ${conv.memoryEnabled}`);
  }

  if (conv.ragKnowledgeBaseId) {
    frontmatterLines.push(`ragKnowledgeBaseId: ${fmString(conv.ragKnowledgeBaseId)}`);
  }

  if (conv.agentSteps && conv.agentSteps.length > 0) {
    frontmatterLines.push(`agentSteps: ${JSON.stringify(conv.agentSteps)}`);
  }

  // Add sidebar data if present
  if (conv.sidebarData) {
    frontmatterLines.push(`sidebarData: ${JSON.stringify(conv.sidebarData)}`);
  }

  const lines: string[] = [
    '---',
    ...frontmatterLines,
    '---',
    '',
  ];

  for (const msg of conv.messages) {
    const role = msg.role === 'user'
      ? 'User'
      : msg.role === 'tool'
        ? 'Tool'
        : msg.model
          ? `Assistant: ${msg.model}`
          : 'Assistant';
    const time = formatTimestamp(msg.timestamp);
    lines.push(`## ${role} (${time})`);
    lines.push('');

    // Persist the message id so forkPointMessageId and tool references
    // survive a vault round-trip instead of dangling at regenerated ids.
    if (msg.id) {
      lines.push(`[id: ${msg.id}]`);
      lines.push('');
    }

    if (msg.attachments && msg.attachments.length > 0) {
      for (const att of msg.attachments) {
        if (att.type === 'image') {
          lines.push(`![${att.name}](${att.url})`);
        } else {
          // Keep the URL so non-image attachments survive a reload
          // (files are data-URL encoded at attach time).
          lines.push(att.url ? `[File: ${att.name}](${att.url})` : `[File: ${att.name}]`);
        }
      }
      lines.push('');
    }

    // Save toolCalls if present
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      lines.push(`[toolCalls: ${JSON.stringify(msg.toolCalls)}]`);
      lines.push('');
    }

    // Save toolCallId if present
    if (msg.toolCallId) {
      lines.push(`[toolCallId: ${msg.toolCallId}]`);
      lines.push('');
    }

    // Save assistantSidebar if present
    if (msg.assistantSidebar) {
      lines.push(`[sidebar: ${msg.assistantSidebar.activeBlock}]`);
      if (msg.assistantSidebar.thinking) {
        lines.push(`[thinking: ${JSON.stringify(msg.assistantSidebar.thinking)}]`);
      }
      if (msg.assistantSidebar.processing) {
        lines.push(`[processing: ${JSON.stringify(msg.assistantSidebar.processing)}]`);
      }
      if (msg.assistantSidebar.coding) {
        lines.push(`[coding: ${JSON.stringify(msg.assistantSidebar.coding)}]`);
      }
      lines.push('');
    }

    // Save compareResponses if present
    if (msg.compareResponses) {
      lines.push(`[compareResponses: ${JSON.stringify(msg.compareResponses)}]`);
      lines.push('');
    }

    lines.push(msg.content);
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Obsidian-compatible export: same YAML frontmatter and message
 * sections, but image attachments become `![[name]]` wikilinks and the
 * Slime-specific `[key: json]` markers are stripped so the note reads
 * cleanly in Obsidian. Pure (ADR-0002).
 */
export function conversationToObsidian(conv: Conversation): string {
  const md = conversationToMarkdown(conv);
  // `![name](url)` → `![[name]]` wikilinks; marker lines dropped whole so
  // nested JSON brackets cannot leave residue behind.
  return stripMarkerLines(md.replace(/!\[([^\]]*)\]\([^)]+\)/g, '![[$1]]'))
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

export function markdownToConversation(
  content: string,
  fileName: string = ''
): Conversation | null {
  try {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    if (!frontmatterMatch) return null;

    const frontmatter: ChatFrontmatter = {};
    const fmLines = frontmatterMatch[1].split('\n');
    for (const line of fmLines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const key = line.slice(0, colonIdx).trim();
      let value = line.slice(colonIdx + 1).trim();

      if (value.startsWith('"')) {
        try {
          value = JSON.parse(value) as string;
        } catch {
          // Legacy hand-quoted values with raw inner quotes.
          if (value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
        }
      } else if (value.startsWith('[') || value.startsWith('{')) {
        // JSON array/object fields (models, agentSteps, sidebarData)
        try {
          (frontmatter as Record<string, unknown>)[key] = JSON.parse(value);
          continue;
        } catch {
          // Not valid JSON, treat as string
        }
      } else if (!isNaN(Number(value))) {
        (frontmatter as Record<string, unknown>)[key] = Number(value);
        continue;
      }

      (frontmatter as Record<string, unknown>)[key] = value;
    }

    const body = content.slice(frontmatterMatch[0].length);
    const messages: ChatMessage[] = [];

    const sections = body.split(/^##\s+/m).filter(Boolean);
    const modelArray = Array.isArray(frontmatter.models) ? frontmatter.models as string[] : [];
    let modelIndex = 0;

    for (const section of sections) {
      // Match User, Tool, Assistant: Model, or Assistant roles
      const match = section.match(/^(User|Tool|Assistant:\s*(.+?)|Assistant)\s*\(([^)]+)\)\n([\s\S]*)$/);
      if (match) {
        const headerRole = match[1];
        let role: 'user' | 'assistant' | 'tool';
        let parsedModel = '';

        if (headerRole.toLowerCase() === 'user') {
          role = 'user';
        } else if (headerRole.toLowerCase() === 'tool') {
          role = 'tool';
        } else {
          role = 'assistant';
          if (match[2]) {
            parsedModel = match[2].trim();
          }
        }

        // If assistant message and we have a models array, use the next model
        // Otherwise use the default model
        let messageModel = parsedModel || String(frontmatter.model || '');
        if (role === 'assistant' && !parsedModel && modelArray.length > 0 && modelIndex < modelArray.length) {
          messageModel = modelArray[modelIndex] || messageModel;
          modelIndex = (modelIndex + 1) % modelArray.length; // Cycle through models
        }

        const sectionContent = match[4].trim();

        // Extract sidebar data if present (line-based: nested JSON-safe)
        let assistantSidebar: any;
        if (sectionContent.includes('[sidebar:')) {
          const blockType = markerLineValue(sectionContent, 'sidebar') as SidebarBlockType | undefined;
          if (blockType) {
            const thinkingObj = parseMarkerJson(sectionContent, 'thinking') as any;
            const processingObj = parseMarkerJson(sectionContent, 'processing') as any;
            const codingObj = parseMarkerJson(sectionContent, 'coding') as any;

            assistantSidebar = {
              activeBlock: blockType,
              ...(thinkingObj && { thinking: thinkingObj }),
              ...(processingObj && { processing: processingObj }),
              ...(codingObj && { coding: codingObj }),
            };
          }
        }

        // Extract toolCalls if present (handles both objects and arrays)
        let toolCalls: any[] | undefined;
        if (sectionContent.includes('[toolCalls:')) {
          const parsed = parseMarkerJson(sectionContent, 'toolCalls');
          if (parsed !== undefined) {
            toolCalls = Array.isArray(parsed) ? parsed : [parsed];
          }
        }

        // Extract toolCallId if present
        const toolCallId = markerLineValue(sectionContent, 'toolCallId');

        // Extract compareResponses if present
        let compareResponses: any;
        if (sectionContent.includes('[compareResponses:')) {
          const parsedCompare = parseMarkerJson(sectionContent, 'compareResponses');
          if (parsedCompare !== undefined) compareResponses = parsedCompare;
        }

        // Persisted message id (older vault files fall back to a generated id)
        const messageId = markerLineValue(sectionContent, 'id');

        // Reconstruct attachments from markdown so the vault can resolve
        // relative `attachments/...` paths back to data URLs. Images are
        // `![name](url)`; files/audio/video are `[File: name](url)`.
        const attachments: ChatMessage['attachments'] = [];
        let contentWithAttachments = sectionContent;
        if (contentWithAttachments.includes('![')) {
          const imageMatch = contentWithAttachments.match(/!\[([^\]]*)\]\(([^)]+)\)/);
          if (imageMatch) {
            const name = imageMatch[1] || 'image';
            const url = imageMatch[2];
            attachments.push({
              type: 'image',
              name,
              url,
              mimeType: url.startsWith('data:') ? url.slice(5, url.indexOf(';')) : 'image/png',
            });
            contentWithAttachments = contentWithAttachments.replace(/!\[[^\]]*\]\([^)]+\)/, '').trim();
          }
        }
        if (contentWithAttachments.includes('[File:')) {
          const fileMatch = contentWithAttachments.match(/\[File:\s*([^\]]*)\]\(([^)]+)\)/);
          if (fileMatch) {
            const name = fileMatch[1].trim();
            const url = fileMatch[2];
            const type: 'file' | 'audio' | 'video' = url.startsWith('data:audio/')
              ? 'audio'
              : url.startsWith('data:video/')
                ? 'video'
                : 'file';
            attachments.push({
              type,
              name,
              url,
              mimeType: url.startsWith('data:') ? url.slice(5, url.indexOf(';')) : 'application/octet-stream',
            });
            contentWithAttachments = contentWithAttachments.replace(/\[File:\s*[^\]]*\]\([^)]+\)/, '').trim();
          }
        }

        // Remove marker lines whole (nested JSON brackets stay intact)
        const cleanContent = stripMarkerLines(contentWithAttachments);

        const parsedTimestamp = match[3] ? new Date(match[3]).getTime() : NaN;
        const msgTimestamp = isNaN(parsedTimestamp)
          ? (frontmatter.createdAt || Date.now())
          : parsedTimestamp;

        messages.push({
          id: messageId || `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          role,
          content: cleanContent,
          model: messageModel,
          provider: frontmatter.provider || 'ollama',
          timestamp: msgTimestamp,
          toolCalls,
          toolCallId,
          assistantSidebar,
          compareResponses,
          ...(attachments.length > 0 && { attachments }),
        });
      }
    }

    return {
      id: String(frontmatter.id || (fileName ? fileName.replace('.md', '') : 'untitled')),
      title: String(frontmatter.title || 'Untitled'),
      messages,
      createdAt: frontmatter.createdAt || Date.now(),
      updatedAt: frontmatter.updatedAt || Date.now(),
      modelId: String(frontmatter.model || ''),
      provider: frontmatter.provider || 'ollama',
      modelIds: frontmatter.models,
      parentId: frontmatter.parentId ? String(frontmatter.parentId) : undefined,
      forkPointMessageId: frontmatter.forkPointMessageId ? String(frontmatter.forkPointMessageId) : undefined,
      branchDepth: typeof frontmatter.branchDepth === 'number' ? frontmatter.branchDepth : undefined,
      memoryEnabled: String(frontmatter.memoryEnabled) === 'true',
      ragKnowledgeBaseId: frontmatter.ragKnowledgeBaseId ? String(frontmatter.ragKnowledgeBaseId) : undefined,
      agentSteps: Array.isArray(frontmatter.agentSteps) ? frontmatter.agentSteps as Conversation['agentSteps'] : undefined,
      sidebarData: frontmatter.sidebarData as Conversation['sidebarData'],
    };
  } catch {
    return null;
  }
}

const MAX_CONVERSATION_ID_LENGTH = 128;

/**
 * Conversation IDs become a single component of a vault file name. Reject
 * path separators, control characters, and "."/".." so an imported or
 * crafted conversation cannot escape the chats/ directory.
 */
export function isSafeConversationId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  if (id.length === 0 || id.length > MAX_CONVERSATION_ID_LENGTH) return false;
  if (id === '.' || id === '..') return false;
  if (id.includes('/') || id.includes('\\')) return false;
  return !/[\u0000-\u001f\u007f]/.test(id);
}

export function assertSafeConversationId(id: unknown): asserts id is string {
  if (!isSafeConversationId(id)) {
    throw new Error(
      'Invalid conversation id: must be 1-128 characters and must not contain "/", "\\", or control characters.',
    );
  }
}

export function conversationFileName(conv: Conversation): string {
  assertSafeConversationId(conv.id);
  return `${formatDate(conv.createdAt)}-${conv.id}.md`;
}

// ─── Attachments ──────────────────────────────────────────────────────────
// Attachments are embedded as `data:` URLs in chat markdown, which
// bloats the file. The vault moves them to an `attachments/` folder and
// replaces the URL with a relative marker; these helpers do the
// transform. Pure (ADR-0002): the vault supplies the blob I/O.

export interface AttachmentBlob {
  /** Relative vault path, e.g. `attachments/conv-1/photo.png`. */
  path: string;
  /** Full data URL (including `data:` prefix). */
  dataUrl: string;
}

/**
 * Replace every attachment whose URL is a `data:` URL with a
 * relative path marker. Returns the detached blobs so the caller can
 * write them to disk. Never mutates the input.
 */
/** True for vault-relative attachment paths that stay inside `attachments/`. */
export function isSafeAttachmentPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path.startsWith('attachments/')) return false;
  return path
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function externalizeAttachments(
  conv: Conversation,
): { conv: Conversation; blobs: AttachmentBlob[] } {
  // Blob paths embed the conversation id (`attachments/<id>/<name>`), so an
  // unsafe id must fail here — before any caller writes the blobs.
  assertSafeConversationId(conv.id);
  const blobs: AttachmentBlob[] = [];
  const messages = conv.messages.map((msg) => {
    if (!msg.attachments || msg.attachments.length === 0) return msg;
    const attachments = msg.attachments.map((att) => {
      if (!att.url || !att.url.startsWith('data:')) return att;
      const safeName = att.name.replace(/[^\w.\- ]/g, '_').trim() || 'attachment';
      const path = `attachments/${conv.id}/${safeName}`;
      blobs.push({ path, dataUrl: att.url });
      return { ...att, url: path };
    });
    return { ...msg, attachments };
  });
  return { conv: { ...conv, messages }, blobs };
}

/**
 * Inverse of {@link externalizeAttachments}: resolve relative
 * `attachments/...` URLs back to data URLs using the caller-supplied
 * reader. The reader receives the relative path and the attachment's
 * stored mimeType. Attachments that cannot be read keep their relative
 * path (the UI already degrades gracefully for missing images).
 */
export async function inlineAttachments(
  conv: Conversation,
  read: (path: string, mimeType: string) => Promise<string | null>,
): Promise<Conversation> {
  const messages: ChatMessage[] = [];
  for (const msg of conv.messages) {
    if (!msg.attachments || msg.attachments.length === 0) {
      messages.push(msg);
      continue;
    }
    const attachments = [];
    for (const att of msg.attachments) {
      if (att.url && isSafeAttachmentPath(att.url)) {
        const dataUrl = await read(att.url, att.mimeType || 'application/octet-stream');
        attachments.push(dataUrl ? { ...att, url: dataUrl } : att);
      } else {
        attachments.push(att);
      }
    }
    messages.push({ ...msg, attachments });
  }
  return { ...conv, messages };
}