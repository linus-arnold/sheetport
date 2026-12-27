export interface Filter {
  status: string;
  vendor: string;
  type: string;
  tag: string;
  collectionId: string;
}

export const NO_FILTER: Filter = { status: "", vendor: "", type: "", tag: "", collectionId: "" };

const quote = (value: string) => `"${value.replace(/[\\"]/g, "\\$&")}"`;

/** Übersetzt den Filter in die Suchsprache der Admin-API. */
export function toSearchQuery(filter: Filter): string {
  const terms: string[] = [];
  if (filter.status) terms.push(`status:${filter.status}`);
  if (filter.vendor) terms.push(`vendor:${quote(filter.vendor)}`);
  if (filter.type) terms.push(`product_type:${quote(filter.type)}`);
  if (filter.tag) terms.push(`tag:${quote(filter.tag)}`);
  if (filter.collectionId) terms.push(`collection_id:${filter.collectionId.split("/").pop()}`);
  return terms.join(" AND ");
}
