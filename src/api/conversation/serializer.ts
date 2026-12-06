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

export function conversationToMarkdown(conv: Conversation): string {
  // Extract all unique model IDs from messages (only for assistant messages)
  const modelIds = [...new Set(
    conv.messages
      .filter(m => m.role === 'assistant' && m.model)
      .map(m => m.model)
  )];

  const frontmatterLines = [
    `id: "${conv.id}"`,
    `title: "${conv.title}"`,
    `model: "${conv.modelId}"`,
    `formatVersion: ${FORMAT_VERSION}`,
  ];

  if (modelIds.length > 0) {
    frontmatterLines.push(`models: ${JSON.stringify(modelIds)}`);
  }

  frontmatterLines.push(
    `provider: "${conv.provider}"`,
    `createdAt: ${conv.createdAt}`,
    `updatedAt: ${conv.updatedAt}`
  );

  // Fork lineage so branches survive vault round-trips.
  if (conv.parentId) {
    frontmatterLines.push(
      `parentId: "${conv.parentId}"`,
      `forkPointMessageId: "${conv.forkPointMessageId ?? ''}"`,
      `branchDepth: ${conv.branchDepth ?? 1}`
    );
  }

  if (conv.memoryEnabled !== undefined) {
    frontmatterLines.push(`memoryEnabled: ${conv.memoryEnabled}`);
  }

  if (conv.ragKnowledgeBaseId) {
    frontmatterLines.push(`ragKnowledgeBaseId: "${conv.ragKnowledgeBaseId}"`);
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
  return md
    // `![name](url)` → `![[name]]` (Obsidian embeds by filename)
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '![[$1]]')
    // Drop Slime-only inline markers
    .replace(/\[toolCalls:.*?\]/gs, '')
    .replace(/\[toolCallId:.*?\]/gs, '')
    .replace(/\[sidebar:.*?\]/gs, '')
    .replace(/\[thinking:.*?\]/gs, '')
    .replace(/\[processing:.*?\]/gs, '')
    .replace(/\[coding:.*?\]/gs, '')
    .replace(/\[compareResponses:.*?\]/gs, '')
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

      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      } else if (value.startsWith('[')) {
        // Handle JSON array for models field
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

        // Extract sidebar data if present
        let assistantSidebar: any;
        if (sectionContent.includes('[sidebar:')) {
          const sidebarMatch = sectionContent.match(/\[sidebar:\s*([^\]]+)\]/);
          if (sidebarMatch) {
            const blockType = sidebarMatch[1].trim() as SidebarBlockType;
            const thinkingMatch = sectionContent.includes('[thinking:') ? sectionContent.match(/\[thinking:\s*({[\s\S]*?})\]/s) : null;
            const processingMatch = sectionContent.includes('[processing:') ? sectionContent.match(/\[processing:\s*({[\s\S]*?})\]/s) : null;
            const codingMatch = sectionContent.includes('[coding:') ? sectionContent.match(/\[coding:\s*({[\s\S]*?})\]/s) : null;

            let thinkingObj: any;
            if (thinkingMatch) {
              try { thinkingObj = JSON.parse(thinkingMatch[1].trim()); } catch {}
            }
            let processingObj: any;
            if (processingMatch) {
              try { processingObj = JSON.parse(processingMatch[1].trim()); } catch {}
            }
            let codingObj: any;
            if (codingMatch) {
              try { codingObj = JSON.parse(codingMatch[1].trim()); } catch {}
            }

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
          const toolCallsMatch = sectionContent.match(/\[toolCalls:\s*([\s\S]*?)\](?:\r?\n|$)/);
          if (toolCallsMatch) {
            try {
              const parsed = JSON.parse(toolCallsMatch[1].trim());
              // Ensure it's an array
              toolCalls = Array.isArray(parsed) ? parsed : [parsed];
            } catch {
              // Invalid JSON, ignore
            }
          }
        }

        // Extract toolCallId if present
        let toolCallId: string | undefined;
        if (sectionContent.includes('[toolCallId:')) {
          const toolCallIdMatch = sectionContent.match(/\[toolCallId:\s*([^\]]+)\]/);
          if (toolCallIdMatch) {
            toolCallId = toolCallIdMatch[1].trim();
          }
        }

        // Extract compareResponses if present
        let compareResponses: any;
        if (sectionContent.includes('[compareResponses:')) {
          const compareMatch = sectionContent.match(/\[compareResponses:\s*([\s\S]*?)\](?:\r?\n|$)/);
          if (compareMatch) {
            try {
              compareResponses = JSON.parse(compareMatch[1].trim());
            } catch {
              // ignore
            }
          }
        }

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

        // Remove the sidebar, toolCalls, compareResponses, and toolCallId markers from content
        let cleanContent = contentWithAttachments;
        if (cleanContent.includes('[')) {
          cleanContent = cleanContent
            .replace(/\[(?:sidebar:\s*[^\]]+|thinking:\s*[\s\S]*?|processing:\s*[\s\S]*?|coding:\s*[\s\S]*?|toolCalls:\s*[\s\S]*?|toolCallId:\s*[^\]]+|compareResponses:\s*[\s\S]*?)\](?:\r?\n)?/g, '')
            .trim();
        }

        const parsedTimestamp = match[3] ? new Date(match[3]).getTime() : NaN;
        const msgTimestamp = isNaN(parsedTimestamp)
          ? (frontmatter.createdAt || Date.now())
          : parsedTimestamp;

        messages.push({
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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
export function externalizeAttachments(
  conv: Conversation,
): { conv: Conversation; blobs: AttachmentBlob[] } {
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
      if (att.url && att.url.startsWith('attachments/')) {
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