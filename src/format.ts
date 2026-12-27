export type Cell = string | number | boolean | null;

/** `2026-12-27 17:45:08 +0100` in der Zeitzone des Shops */
export function dateFormatter(timeZone: string): (iso: string | null) => string | null {
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  });
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  return (iso) => {
    if (!iso) return null;
    const date = new Date(iso);
    const zone = offset.formatToParts(date).find((part) => part.type === "timeZoneName")!.value;
    return `${local.format(date)} ${zone.replace("GMT", "").replace(":", "") || "+0000"}`;
  };
}

export const amount = (value: string | null | undefined): number | null =>
  value == null ? null : Number(value);

export const numericId = (gid: string): string => gid.slice(gid.lastIndexOf("/") + 1);
