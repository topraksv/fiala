/** How `src/kit/db/client.ts` replaces a corrupt copy; null deletes it (FAMILY "A corrupt database is rebuilt, not moved aside"). */
export const setAsideCorrupt: (() => Promise<void>) | null = null;
