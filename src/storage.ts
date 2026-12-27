import type { FileFormat } from "./file";
import type { Filter } from "./filter";
import type { AreaKey } from "./i18n";

/** Was man vor einem Export einstellt */
export interface ExportChoice {
  headers: string[];
  filters: Filter[];
  format: FileFormat;
  /** Name der Vorlage, solange nichts daran geändert wurde */
  preset?: string;
}

export interface Preset {
  name: string;
  choice: ExportChoice;
}

/** Produkte und Kollektionen merken sich ihre Auswahl getrennt. */
export const storageId = (shopId: string, area: AreaKey): string =>
  area === "products" ? shopId : `${area}.${shopId}`;

/** Alle Shops teilen sich im Browser denselben Speicher, darum gehört die Shop-ID in den Namen. */
const keyOf = (kind: "export" | "presets", shopId: string) => `sheetport.${kind}.${shopId}`;

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    // Gesperrter Speicher oder kaputter Eintrag
    return null;
  }
}

/** `false`, wenn der Browser das Speichern nicht erlaubt */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const isText = (value: unknown): value is string => typeof value === "string";

function toChoice(value: unknown): ExportChoice | null {
  const { headers, filters, format, preset } = (value ?? {}) as Partial<ExportChoice>;
  if (!Array.isArray(headers) || !headers.every(isText) || !Array.isArray(filters)) return null;
  const valid = filters.every(
    (filter) => isText(filter?.header) && isText(filter.condition) && isText(filter.value),
  );
  if (!valid) return null;
  return {
    headers,
    filters,
    format: format === "csv" ? "csv" : "xlsx",
    ...(isText(preset) ? { preset } : {}),
  };
}

const AREA_KEY = "sheetport.area";

export const loadArea = (): AreaKey =>
  read(AREA_KEY) === "collections" ? "collections" : "products";

export const saveArea = (area: AreaKey): boolean => write(AREA_KEY, area);

export const loadLatest = (shopId: string): ExportChoice | null =>
  toChoice(read(keyOf("export", shopId)));

export const saveLatest = (shopId: string, choice: ExportChoice): boolean =>
  write(keyOf("export", shopId), choice);

export function loadPresets(shopId: string): Preset[] {
  const saved = read(keyOf("presets", shopId));
  return (Array.isArray(saved) ? saved : []).flatMap((entry: Partial<Preset> | null) => {
    const choice = toChoice(entry?.choice);
    return choice && isText(entry?.name) ? [{ name: entry.name, choice }] : [];
  });
}

/** Eine Vorlage mit demselben Namen wird ersetzt. */
export function savePreset(shopId: string, { name, choice }: Preset): boolean {
  const { headers, filters, format } = choice;
  const others = loadPresets(shopId).filter((preset) => preset.name !== name);
  const presets = [...others, { name, choice: { headers, filters, format } }];
  presets.sort((a, b) => a.name.localeCompare(b.name));
  return write(keyOf("presets", shopId), presets);
}

export const deletePreset = (shopId: string, name: string): boolean =>
  write(
    keyOf("presets", shopId),
    loadPresets(shopId).filter((preset) => preset.name !== name),
  );
