import type { Sheet } from "./file";
import { t } from "./i18n";
import type { EntryPreview } from "./preview";
import type { ImportTable } from "./read-file";

/** Ergebnis eines geschriebenen Produkts */
export interface Outcome {
  error: string | null;
  /** Hinweise aus der Kontrolle nach dem Import */
  notes: string[];
}

/** Heißen wie bei Matrixify; ein späterer Import überspringt sie. */
const RESULT = "Import Result";
const COMMENT = "Import Comment";

function resultOf({ action, plan }: EntryPreview<unknown>, outcome: Outcome | undefined): string {
  if (outcome?.error) return t().import.failedShort;
  if (outcome) return action === "delete" ? t().import.deleted : t().import.done;
  // Geplant, aber vorher angehalten
  return plan ? t().import.notProcessed : t().import.actions[action];
}

/** Die importierte Datei, ergänzt um Ergebnis und Hinweise */
export function resultSheet(
  { headers, rows }: Pick<ImportTable, "headers" | "rows">,
  products: EntryPreview<unknown>[],
  outcomes: ReadonlyMap<number, Outcome>,
): Sheet {
  const results = new Map<number, [string, string | null]>();
  for (const product of products) {
    const outcome = outcomes.get(product.rows[0]!);
    const comment = [
      ...product.errors,
      ...(outcome?.error ? [outcome.error] : []),
      ...product.warnings,
      ...(outcome?.notes ?? []),
    ].join("\n");
    for (const row of product.rows) {
      results.set(row, [resultOf(product, outcome), comment || null]);
    }
  }
  const kept = headers.flatMap((header, index) =>
    header && header !== RESULT && header !== COMMENT ? [index] : [],
  );
  const width = kept.length + 2;
  // Leere Zeilen bleiben stehen, damit die Zeilennummern in den Hinweisen stimmen.
  const lines = Array.from({ length: (rows.at(-1)?.number ?? 1) - 1 }, () =>
    Array<string | null>(width).fill(null),
  ) as Sheet["rows"];
  for (const { number, cells } of rows) {
    lines[number - 2] = [
      ...kept.map((index) => cells[index] ?? null),
      ...(results.get(number) ?? [null, null]),
    ];
  }
  return { headers: [...kept.map((index) => headers[index]!), RESULT, COMMENT], rows: lines };
}
