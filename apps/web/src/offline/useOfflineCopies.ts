import { useCallback, useEffect, useRef, useState } from "react";

import {
  acquireOfflineAudioUrl,
  listOfflineAudioIds,
  offlineAudioUrl,
  releaseOfflineAudioUrl,
  removeOfflineAudio,
  saveOfflineAudio,
  type OfflineAudioLease,
  type OfflineAudioSource,
} from "./mediaStore";
import { subscribeNetworkStatus } from "./network";

export interface OfflineAudioOrigin {
  readonly kind: OfflineAudioSource;
  mediaUrl(fileId: string): string;
}

export interface UseOfflineCopiesOptions {
  readonly scope: string;
  readonly source: OfflineAudioOrigin;
}

export interface OfflineCopies {
  readonly acquireOfflineUrl: (fileId: string) => Promise<OfflineAudioLease | null>;
  readonly ensureOfflineCopies: (fileIds: readonly string[]) => void;
  readonly offlineIds: ReadonlySet<string>;
  readonly online: boolean;
  readonly releaseOfflineUrl: (fileId: string) => void;
  readonly removeOfflineCopy: (fileId: string) => Promise<void>;
  readonly resolveOfflineUrl: (fileId: string) => Promise<string | null>;
  readonly saveOfflineCopy: (fileId: string) => Promise<void>;
}

/**
 * Offline Copies for one player instance. `scope` is empty outside the browser, which disables
 * every operation so server rendering stays pure. The server does not expose the organization ID
 * to player clients, so token-source copies record a null organization; host scoping plus
 * source-scoped purge on sign-out keep them correctly isolated.
 */
export function useOfflineCopies({ scope, source }: UseOfflineCopiesOptions): OfflineCopies {
  const [offlineIds, setOfflineIds] = useState<ReadonlySet<string>>(new Set());
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const refreshVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    const ids = await listOfflineAudioIds(scope);
    if (version === refreshVersion.current) setOfflineIds(ids);
  }, [scope]);
  const generation = useRef(0);
  const inFlight = useRef(new Set<string>());
  const urls = useRef<Record<string, string>>({});

  useEffect(
    () => () => {
      generation.current += 1;
      refreshVersion.current += 1;
      for (const fileId of Object.keys(urls.current)) {
        releaseOfflineAudioUrl(scope, fileId);
      }
      urls.current = {};
    },
    [scope, source.kind],
  );

  const desiredFileIdsRef = useRef<readonly string[]>([]);
  const ensureOfflineCopiesRef = useRef<((fileIds: readonly string[]) => void) | undefined>(
    undefined,
  );

  useEffect(() => {
    if (!scope) return;
    void refresh().catch(() => undefined);
  }, [scope, refresh]);

  useEffect(() => {
    const handleNetworkChange = (): void => {
      const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
      setOnline(isOnline);
      if (isOnline && desiredFileIdsRef.current.length > 0) {
        ensureOfflineCopiesRef.current?.(desiredFileIdsRef.current);
      }
    };
    handleNetworkChange();
    return subscribeNetworkStatus(handleNetworkChange);
  }, []);

  const resolveOfflineUrl = useCallback(
    async (fileId: string): Promise<string | null> => {
      const cached = urls.current[fileId];
      if (cached) return cached;
      if (!scope) return null;
      const url = await offlineAudioUrl(scope, fileId);
      if (url) urls.current[fileId] = url;
      return url;
    },
    [scope],
  );

  const saveOfflineCopy = useCallback(
    async (fileId: string): Promise<void> => {
      if (!scope) throw new Error("Offline storage is unavailable.");
      if (urls.current[fileId]) {
        releaseOfflineAudioUrl(scope, fileId);
        urls.current = Object.fromEntries(
          Object.entries(urls.current).filter(([key]) => key !== fileId),
        );
      }
      await saveOfflineAudio(scope, fileId, source.mediaUrl(fileId), { source: source.kind });
      await refresh();
    },
    [scope, source, refresh],
  );

  const ensureOfflineCopies = useCallback(
    (fileIds: readonly string[]) => {
      const batch = generation.current;
      desiredFileIdsRef.current = fileIds;
      if (!scope) return;
      void (async (): Promise<void> => {
        try {
          const known = new Set(await listOfflineAudioIds(scope));
          for (const fileId of fileIds) {
            if (batch !== generation.current) break;
            if (typeof navigator !== "undefined" && !navigator.onLine) break;
            if (known.has(fileId) || inFlight.current.has(fileId)) continue;
            inFlight.current.add(fileId);
            try {
              if (urls.current[fileId]) {
                releaseOfflineAudioUrl(scope, fileId);
                urls.current = Object.fromEntries(
                  Object.entries(urls.current).filter(([key]) => key !== fileId),
                );
              }
              await saveOfflineAudio(scope, fileId, source.mediaUrl(fileId), {
                source: source.kind,
              });
              if (batch !== generation.current) break;
              await refresh();
            } catch {
              // Background best-effort: a failed copy stays streamable while online.
            } finally {
              inFlight.current.delete(fileId);
            }
          }
        } catch {
          // Storage may be unavailable (private mode); streaming still works online.
        }
      })();
    },
    [scope, source, refresh],
  );

  useEffect(() => {
    ensureOfflineCopiesRef.current = ensureOfflineCopies;
  }, [ensureOfflineCopies]);

  const removeOfflineCopy = useCallback(
    async (fileId: string): Promise<void> => {
      if (!scope) return;
      await removeOfflineAudio(scope, fileId);
      urls.current = Object.fromEntries(
        Object.entries(urls.current).filter(([key]) => key !== fileId),
      );
      await refresh();
    },
    [scope, refresh],
  );

  const acquireOfflineUrl = useCallback(
    async (fileId: string): Promise<OfflineAudioLease | null> => {
      if (!scope) return null;
      return acquireOfflineAudioUrl(scope, fileId);
    },
    [scope],
  );

  const releaseOfflineUrl = useCallback(
    (fileId: string): void => {
      if (!scope) return;
      releaseOfflineAudioUrl(scope, fileId);
    },
    [scope],
  );

  return {
    acquireOfflineUrl,
    ensureOfflineCopies,
    offlineIds,
    online,
    releaseOfflineUrl,
    removeOfflineCopy,
    resolveOfflineUrl,
    saveOfflineCopy,
  };
}
