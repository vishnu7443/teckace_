import { useCallback, useEffect, useRef, useState } from 'react';

/** Default lifetime (5 seconds) for transient confirmation/action toasts. */
export const DEFAULT_TOAST_DISMISS_MS = 5000;

const pendingRouteToasts = new Map<string, string>();

/**
 * Queues a one-shot toast message across an in-app navigation without persisting it in URL or history state.
 */
export function queueRouteToast(routeKey: string, message: string): void {
  pendingRouteToasts.set(routeKey, message);
}

/**
 * Reads and clears a queued one-shot toast message for `routeKey`.
 */
export function consumeRouteToast(routeKey: string): string | null {
  const msg = pendingRouteToasts.get(routeKey) ?? null;
  if (msg !== null) {
    pendingRouteToasts.delete(routeKey);
  }
  return msg;
}

/**
 * Automatically calls `onDismiss` after `durationMs` while `isActive` is true.
 * Resets cleanly whenever `resetKey` changes or on unmount.
 */
export function useAutoDismiss(
  isActive: boolean,
  onDismiss: () => void,
  durationMs: number = DEFAULT_TOAST_DISMISS_MS,
  resetKey?: unknown,
): void {
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!isActive || durationMs <= 0) {
      return;
    }
    const timerId = window.setTimeout(() => {
      onDismissRef.current();
    }, durationMs);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [isActive, durationMs, resetKey]);
}

/**
 * Manages transient toast/feedback state that automatically clears after
 * `durationMs` (5 seconds by default), resetting cleanly on repeated updates.
 */
export function useTransientNotice<T>(
  durationMs: number = DEFAULT_TOAST_DISMISS_MS,
): readonly [T | null, (next: T | null) => void] {
  const [entry, setEntry] = useState<{ value: T; seq: number } | null>(null);
  const seqRef = useRef(0);

  const setNotice = useCallback((next: T | null) => {
    if (next === null) {
      setEntry(null);
      return;
    }
    seqRef.current += 1;
    setEntry({ value: next, seq: seqRef.current });
  }, []);

  const clearNotice = useCallback(() => {
    setEntry(null);
  }, []);

  useAutoDismiss(entry !== null, clearNotice, durationMs, entry?.seq);

  return [entry ? entry.value : null, setNotice] as const;
}
