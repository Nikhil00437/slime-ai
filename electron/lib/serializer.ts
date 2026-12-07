/**
 * Electron Vault serializer — re-exports the single source of truth
 * (`src/api/conversation/serializer.ts`) so the web and desktop Vaults
 * never drift. The on-disk format is identical in both apps.
 */

export {
  conversationToMarkdown,
  markdownToConversation,
  conversationFileName,
  isSafeConversationId,
  formatDate,
  FORMAT_VERSION,
} from '../../src/api/conversation/serializer';
