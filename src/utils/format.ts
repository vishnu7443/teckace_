/**
 * Formats an environment label for display in non-authoritative status badges.
 */
export function formatEnvironmentLabel(envName: string): string {
  return envName.trim().toUpperCase();
}

/**
 * Formats remaining competition milliseconds as `HH:MM:SS` or `MM:SS` for display only.
 */
export function formatDurationRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (val: number): string => String(val).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}
