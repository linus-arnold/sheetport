const API_VERSION = "2026-10";

interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string }[];
}

/**
 * Fragt die Admin-API direkt aus dem Browser ab. App Bridge fängt
 * `shopify:`-URLs ab und meldet die Anfrage an, darum gibt es hier kein Token.
 */
export async function adminQuery<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const response = await fetch(`shopify:admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) {
    throw new Error(`Shopify antwortet mit HTTP ${response.status}`);
  }
  const { data, errors } = (await response.json()) as GraphQLResponse<T>;
  if (errors?.length) {
    throw new Error(errors.map((error) => error.message).join("; "));
  }
  if (!data) {
    throw new Error("Shopify hat keine Daten geliefert");
  }
  return data;
}
