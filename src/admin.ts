export const API_VERSION = "2027-01";

/**
 * In Shopify fängt App Bridge `shopify:`-URLs ab und meldet die Anfrage an,
 * darum gibt es hier kein Token. `npm run dev` fragt stattdessen den
 * öffentlichen Demo-Shop der Shopify-Doku ab (Proxy in vite.config.ts).
 */
const ENDPOINT =
  import.meta.env.MODE === "development"
    ? "/demo-admin"
    : `shopify:admin/api/${API_VERSION}/graphql.json`;

const MAX_ATTEMPTS = 8;

interface GraphQLError {
  message: string;
  extensions?: { code?: string };
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[];
  extensions?: {
    cost?: {
      requestedQueryCost: number;
      throttleStatus: { currentlyAvailable: number; restoreRate: number };
    };
  };
}

export class AdminError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sekunden, bis Shopify genug Abfragepunkte nachgefüllt hat. */
function secondsToWait(response: GraphQLResponse<unknown>): number {
  const cost = response.extensions?.cost;
  if (!cost) return 2;
  const { currentlyAvailable, restoreRate } = cost.throttleStatus;
  return Math.max(1, (cost.requestedQueryCost - currentlyAvailable) / restoreRate);
}

/** Fragt die Admin-API ab und wartet, wenn Shopify die Anfragen drosselt. */
export async function adminQuery<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const mayRetry = attempt < MAX_ATTEMPTS;
    if (!response.ok) {
      if (mayRetry && (response.status === 429 || response.status >= 500)) {
        await sleep(1000 * attempt);
        continue;
      }
      throw new AdminError(`Shopify antwortet mit HTTP ${response.status}`);
    }
    const body = (await response.json()) as GraphQLResponse<T> | GraphQLError[];
    // Der Demo-Shop meldet Fehler als nackte Liste.
    const result: GraphQLResponse<T> = Array.isArray(body) ? { errors: body } : body;
    if (result.errors?.length) {
      const code = result.errors[0]?.extensions?.code;
      if (mayRetry && code === "THROTTLED") {
        await sleep(1000 * secondsToWait(result));
        continue;
      }
      throw new AdminError(result.errors.map((error) => error.message).join("; "), code);
    }
    if (!result.data) {
      throw new AdminError("Shopify hat keine Daten geliefert");
    }
    return result.data;
  }
}
