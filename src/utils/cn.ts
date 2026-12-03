/**
 * Concatenates truthy CSS class tokens into a normalized space-delimited string.
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
