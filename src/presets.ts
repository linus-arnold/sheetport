import { type Filter, NO_FILTER } from "./filter";
import type { FileFormat } from "./file";

export interface Preset {
  headers: string[];
  filter: Filter;
  format: FileFormat;
}

const KEY = "sheetport.presets";

export function loadPresets(): Record<string, Preset> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Preset>;
    for (const preset of Object.values(saved)) preset.filter = { ...NO_FILTER, ...preset.filter };
    return saved;
  } catch {
    // Browser kann Speicher in eingebetteten Seiten sperren.
    return {};
  }
}

export function savePresets(presets: Record<string, Preset>): void {
  localStorage.setItem(KEY, JSON.stringify(presets));
}
