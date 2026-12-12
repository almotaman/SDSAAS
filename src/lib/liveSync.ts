'use client';

import { Channel } from 'appwrite';
import { useEffect, useRef } from 'react';
import { getAppwriteServices } from '@/lib/appwrite';

export type ZahyaLiveTopic =
  | 'providers'
  | 'platform_settings'
  | 'subscription_payments'
  | 'wedding_recommendations'
  | 'wedding_workspaces'
  | 'wedding_rsvps'
  | 'bookings';

const BROADCAST_CHANNEL_NAME = 'zahya-live-sync';

export function notifyZahyaLiveSync(topics: ZahyaLiveTopic | ZahyaLiveTopic[]): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  const list = Array.isArray(topics) ? topics : [topics];
  try {
    const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.postMessage({ topics: list, at: Date.now() });
    channel.close();
  } catch {
    // Ignore environments that restrict BroadcastChannel
  }
}

export function useZahyaLiveSync(options: {
  tables: ZahyaLiveTopic[];
  onSync: () => void;
  enabled?: boolean;
  pollMs?: number;
  rowId?: string;
}): void {
  const { tables, onSync, enabled = true, pollMs = 15_000, rowId } = options;
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;
  const tableKey = tables.join('|');

  useEffect(() => {
    if (!enabled || tables.length === 0) return;
    let active = true;
    let debounceTimer: number | undefined;

    const triggerSync = () => {
      if (!active) return;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        if (active) onSyncRef.current();
      }, 150);
    };

    const unsubscribers: Array<() => void> = [];
    try {
      const { client, databaseId } = getAppwriteServices();
      for (const table of tables) {
        const target =
          rowId && tables.length === 1
            ? Channel.tablesdb(databaseId).table(table).row(rowId)
            : Channel.tablesdb(databaseId).table(table).row();
        try {
          const unsub = client.subscribe(target, triggerSync);
          unsubscribers.push(unsub);
        } catch {
          // Non-fatal: polling + BroadcastChannel remain active
        }
      }
    } catch {
      // Non-fatal if Appwrite Realtime fails to initialize
    }

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        bc.onmessage = (event: MessageEvent<{ topics?: unknown }>) => {
          const incoming = Array.isArray(event.data?.topics) ? event.data.topics : [];
          if (incoming.some((t) => tables.includes(t as ZahyaLiveTopic))) {
            triggerSync();
          }
        };
      } catch {
        bc = null;
      }
    }

    const onVisibleOrFocus = () => {
      if (!document.hidden) triggerSync();
    };
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);

    const intervalId =
      pollMs > 0
        ? window.setInterval(() => {
            if (!document.hidden) triggerSync();
          }, pollMs)
        : undefined;

    return () => {
      active = false;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      unsubscribers.forEach((fn) => {
        try {
          fn();
        } catch {
          // Ignore unsubscribe cleanup error
        }
      });
      bc?.close();
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, pollMs, rowId, tableKey]);
}
