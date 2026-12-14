/**
 * Shared extract entity ceiling for PDF underlay extraction (spec.md §7.5b).
 *
 * Kept in its own leaf module so `underlayCommands.ts` can reference the cap
 * without pulling the full PDF geometry extractor (`pdfImport.ts`) into the
 * startup bundle.
 */
export const DEFAULT_EXTRACT_CAP = 5_000;
