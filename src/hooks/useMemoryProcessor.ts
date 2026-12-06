import { useEffect, useRef } from 'react';
import {
  loadMemorySettings,
  startMemoryProcessor,
  stopMemoryProcessor,
  type MemorySettings,
} from '../api/memory';
import type { Conversation } from '../types';

/**
 * Starts the background memory processor while the app is mounted.
 *
 * The processor needs a snapshot of the current conversations. The getter is
 * kept in a ref so the running processor always reads the latest state without
 * restarting on every conversation change.
 *
 * The settings are compared by value, not identity: the processor restarts when
 * enabled/interval/model/provider/base URL/API key change, and only then. The
 * latest settings live in a ref so the effect does not need to depend on the
 * settings object identity (which changes on every render when read from
 * storage).
 */
function settingsKey(settings: MemorySettings): string {
  return JSON.stringify([
    settings.enabled,
    settings.intervalMinutes,
    settings.modelId,
    settings.provider,
    settings.baseUrl,
    settings.apiKey ?? '',
  ]);
}

export function useMemoryProcessor(
  getConversations: () => Conversation[],
  settings: MemorySettings = loadMemorySettings()
) {
  const getterRef = useRef(getConversations);
  const settingsRef = useRef(settings);
  const processedKeyRef = useRef<string | null>(null);
  const key = settingsKey(settings);

  useEffect(() => {
    getterRef.current = getConversations;
  }, [getConversations]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (processedKeyRef.current === key) return;
    processedKeyRef.current = key;
    startMemoryProcessor(() => getterRef.current(), settingsRef.current);
    return () => stopMemoryProcessor();
  }, [key]);
}