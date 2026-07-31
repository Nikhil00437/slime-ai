import type { Conversation, ChatMessage, ProviderType } from '../../src/types';

/**
 * Pure (browser-free) Conversation <-> Markdown (de)serialization used by the
 * Electron Vault. Mirrors the on-disk format of the web Vault so chats stay
 * portable between the two apps, but contains no File System Access / DOM
 * dependencies so it can run in the Node main process and under vitest.
 */

function formatTimestamp(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toISOString().split('T')[0];
}

export function conversationToMarkdown(conv: Conversation): string {
  const frontmatterLines = [
    `id: "${conv.id}"`,
    `title: "${conv.title}"`,
    `model: "${conv.modelId}"`,
    `provider: "${conv.provider}"`,
    `createdAt: ${conv.createdAt}`,
    `updatedAt: ${conv.updatedAt}`,
  ];

  if (conv.memoryEnabled !== undefined) {
    frontmatterLines.push(`memoryEnabled: ${conv.memoryEnabled}`);
  }

  const lines: string[] = ['---', ...frontmatterLines, '---', ''];

  for (const msg of conv.messages) {
    const role =
      msg.role === 'user'
        ? 'User'
        : msg.role === 'tool'
          ? 'Tool'
          : msg.model
            ? `Assistant: ${msg.model}`
            : 'Assistant';
    const time = formatTimestamp(msg.timestamp);
    lines.push(`## ${role} (${time})`);
    lines.push('');

    if (msg.toolCalls && msg.toolCalls.length > 0) {
      lines.push(`[toolCalls: ${JSON.stringify(msg.toolCalls)}]`);
      lines.push('');
    }

    lines.push(msg.content);
    lines.push('');
  }

  return lines.join('\n');
}

export function markdownToConversation(
  content: string,
  fileName: string,
): Conversation | null {
  try {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    if (!frontmatterMatch) return null;

    const frontmatter: Record<string, string | number | boolean> = {};
    for (const line of frontmatterMatch[1].split('\n')) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const key = line.slice(0, colonIdx).trim();
      let value = line.slice(colonIdx + 1).trim();
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      } else if (!isNaN(Number(value))) {
        frontmatter[key] = Number(value);
        continue;
      }
      frontmatter[key] = value;
    }

    const body = content.slice(frontmatterMatch[0].length);
    const messages: ChatMessage[] = [];
    const sections = body.split(/^##\s+/m).filter(Boolean);

    for (const section of sections) {
      const match = section.match(
        /^(User|Tool|Assistant:\s*(.+?)|Assistant)\s*\(([^)]+)\)\n([\s\S]*)$/,
      );
      if (!match) continue;

      const headerRole = match[1];
      let role: 'user' | 'assistant' | 'tool';
      let parsedModel = '';

      if (headerRole.toLowerCase() === 'user') role = 'user';
      else if (headerRole.toLowerCase() === 'tool') role = 'tool';
      else {
        role = 'assistant';
        if (match[2]) parsedModel = match[2].trim();
      }

      const sectionContent = match[4].trim();

      let toolCalls: ChatMessage['toolCalls'];
      const toolCallsMatch = sectionContent.match(/\[toolCalls:\s*(\{.*?\}|\[.*?\])\]/s);
      if (toolCallsMatch) {
        try {
          const parsed = JSON.parse(toolCallsMatch[1]);
          toolCalls = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          /* ignore malformed tool calls */
        }
      }

      const cleanContent = sectionContent
        .replace(/\[toolCalls:\s*(\{.*?\}|\[.*?\])\]/gs, '')
        .trim();

      messages.push({
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        role,
        content: cleanContent,
        model: parsedModel || String(frontmatter.model || ''),
        provider: (frontmatter.provider as ProviderType) || 'ollama',
        timestamp: new Date(match[3]).getTime(),
        toolCalls,
      });
    }

    if (messages.length === 0) return null;

    return {
      id: String(frontmatter.id || fileName.replace('.md', '')),
      title: String(frontmatter.title || 'Untitled'),
      messages,
      createdAt: Number(frontmatter.createdAt) || Date.now(),
      updatedAt: Number(frontmatter.updatedAt) || Date.now(),
      modelId: String(frontmatter.model || ''),
      provider: (frontmatter.provider as ProviderType) || 'ollama',
      memoryEnabled: String(frontmatter.memoryEnabled) === 'true',
    };
  } catch {
    return null;
  }
}

export function conversationFileName(conv: Conversation): string {
  return `${formatDate(conv.createdAt)}-${conv.id}.md`;
}
