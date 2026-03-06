/**
 * Escape special characters in ILIKE patterns to prevent SQL wildcard injection.
 * PostgreSQL ILIKE treats '%' and '_' as wildcards. User input containing these
 * characters could match unintended rows if not escaped.
 */
export function escapeIlike(input: string): string {
  return input
    .replace(/\\/g, '\\\\')  // Escape backslashes first
    .replace(/%/g, '\\%')    // Escape percent (match-any)
    .replace(/_/g, '\\_');   // Escape underscore (match-one)
}
