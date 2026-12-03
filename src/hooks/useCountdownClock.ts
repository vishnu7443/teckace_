import { useEffect, useState } from 'react';

/**
 * Presentation-only countdown ticker anchored to the server-provided `remainingMs`
 * snapshot and its arrival timestamp (`receivedAtMs`). Never grants authority.
 */
export function useCountdownClock(
  serverRemainingMs: number | null | undefined,
  receivedAtMs: number,
  isFrozen: boolean,
): number | null {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const shouldTick =
    !isFrozen &&
    serverRemainingMs !== null &&
    serverRemainingMs !== undefined &&
    serverRemainingMs > 0;

  useEffect(() => {
    if (!shouldTick) {
      return;
    }

    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [shouldTick]);

  if (serverRemainingMs === null || serverRemainingMs === undefined) {
    return null;
  }

  if (isFrozen || serverRemainingMs <= 0) {
    return serverRemainingMs;
  }

  const elapsed = Math.max(0, nowMs - receivedAtMs);
  return Math.max(0, serverRemainingMs - elapsed);
}
