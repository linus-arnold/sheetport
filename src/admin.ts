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

/** So oft wird eine Anfrage nach einem Serverfehler wiederholt. */
const MAX_FAILURES = 5;
/** Erst wenn Shopify so lange gar nichts mehr beantwortet, gilt die Drosselung als Fehler. */
const MAX_STALL_MS = 3 * 60_000;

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

/**
 * Alle Anfragen teilen sich dasselbe Punktekonto bei Shopify. Darum warten sie
 * auch gemeinsam: Wird eine gedrosselt, halten die anderen ebenfalls an.
 */
let resumeAt = 0;
let lastSuccess = 0;

async function waitForBudget(): Promise<void> {
  while (Date.now() < resumeAt) await sleep(resumeAt - Date.now());
}

function pause(response: GraphQLResponse<unknown>): void {
  const cost = response.extensions?.cost;
  const missing = cost ? cost.requestedQueryCost - cost.throttleStatus.currentlyAvailable : 0;
  const seconds = cost ? missing / cost.throttleStatus.restoreRate : 2;
  resumeAt = Math.max(resumeAt, Date.now() + 1000 * Math.max(1, seconds));
}

/** Fragt die Admin-API ab und wartet, wenn Shopify die Anfragen drosselt. */
export async function adminQuery<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const started = Date.now();
  let failures = 0;
  for (;;) {
    await waitForBudget();
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const stalled = Date.now() - Math.max(started, lastSuccess) > MAX_STALL_MS;
    if (response.status === 429 && !stalled) {
      pause({});
      continue;
    }
    if (!response.ok) {
      if (response.status >= 500 && ++failures < MAX_FAILURES) {
        await sleep(1000 * failures);
        continue;
      }
      throw new AdminError(`Shopify antwortet mit HTTP ${response.status}`);
    }
    const body = (await response.json()) as GraphQLResponse<T> | GraphQLError[];
    // Der Demo-Shop meldet Fehler als nackte Liste.
    const result: GraphQLResponse<T> = Array.isArray(body) ? { errors: body } : body;
    if (result.errors?.length) {
      const throttled = result.errors.some(
        ({ message, extensions }) => extensions?.code === "THROTTLED" || message === "Throttled",
      );
      if (throttled && !stalled) {
        pause(result);
        continue;
      }
      throw new AdminError(
        throttled
          ? "Shopify ist gerade überlastet und nimmt keine Abfragen an. Bitte versuche es in ein paar Minuten noch einmal."
          : result.errors.map((error) => error.message).join("; "),
        result.errors[0]?.extensions?.code,
      );
    }
    if (!result.data) {
      throw new AdminError("Shopify hat keine Daten geliefert");
    }
    lastSuccess = Date.now();
    return result.data;
  }
}
