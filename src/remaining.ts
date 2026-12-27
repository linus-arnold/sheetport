const RECENT = 20;
const NEEDED = 5;

/**
 * Schätzt die restliche Zeit in Millisekunden. Es zählt nur das Tempo der letzten
 * Produkte, weil einzelne mit vielen Varianten oder Bildern weit länger dauern.
 */
export function remainingTime(total: number, now: () => number = () => performance.now()) {
  const times = [now()];
  return {
    /** Nach jedem fertigen Produkt aufrufen; `null`, solange die Schätzung zu ungenau wäre. */
    finished(done: number): number | null {
      times.push(now());
      if (times.length > RECENT + 1) times.shift();
      const measured = times.length - 1;
      if (measured < NEEDED) return null;
      return ((times.at(-1)! - times[0]!) / measured) * (total - done);
    },
  };
}
