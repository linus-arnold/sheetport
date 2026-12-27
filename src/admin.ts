import { t } from "./i18n";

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
      throttleStatus: { currentlyAvailable: number; maximumAvailable: number; restoreRate: number };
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
 * Shopify gibt jeder App ein Punktekonto, das sich laufend auffüllt. Alle
 * Anfragen teilen es sich, darum wird hier gemeinsam Buch geführt und gewartet,
 * bevor das Konto leer ist.
 */
const budget = { available: Infinity, maximum: Infinity, restoreRate: 0, updatedAt: 0 };
/** Was eine Abfrage beim letzten Mal gekostet hat */
const knownCosts = new Map<string, number>();
let resumeAt = 0;
let lastSuccess = 0;

async function waitForBudget(query: string): Promise<void> {
  for (;;) {
    const now = Date.now();
    if (now < resumeAt) {
      await sleep(resumeAt - now);
      continue;
    }
    const refilled = ((now - budget.updatedAt) / 1000) * budget.restoreRate;
    budget.available = Math.min(budget.maximum, budget.available + refilled);
    budget.updatedAt = now;
    const missing = (knownCosts.get(query) ?? 0) - budget.available;
    if (missing <= 0) {
      budget.available -= knownCosts.get(query) ?? 0;
      return;
    }
    await sleep(Math.ceil((missing / budget.restoreRate) * 1000));
  }
}

function updateBudget(query: string, { extensions }: GraphQLResponse<unknown>): void {
  const cost = extensions?.cost;
  if (!cost) return;
  knownCosts.set(query, cost.requestedQueryCost);
  budget.available = cost.throttleStatus.currentlyAvailable;
  budget.maximum = cost.throttleStatus.maximumAvailable;
  budget.restoreRate = cost.throttleStatus.restoreRate;
  budget.updatedAt = Date.now();
}

/** Wurde trotzdem gedrosselt, halten alle Anfragen kurz an. */
function pause(): void {
  resumeAt = Math.max(resumeAt, Date.now() + 2000);
}

/** Fragt die Admin-API ab und wartet, wenn Shopify die Anfragen drosselt. */
export function adminQuery<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  return request(query, variables, true);
}

/**
 * Schreibt. Nach einem Verbindungsfehler ist offen, ob Shopify den Befehl ausgeführt hat;
 * ein zweiter Versuch könnte z. B. ein Produkt doppelt anlegen. Gedrosselte Befehle hat
 * Shopify dagegen sicher nicht ausgeführt, die werden wiederholt.
 */
export function adminMutation<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  if (import.meta.env.MODE === "development") {
    // Der Demo-Shop gehört Shopify und ist nur zum Lesen da.
    return Promise.reject(new AdminError("Writing is disabled in the demo shop"));
  }
  return request(query, variables, false);
}

async function request<T>(
  query: string,
  variables: Record<string, unknown>,
  canRepeat: boolean,
): Promise<T> {
  const started = Date.now();
  let failures = 0;
  for (;;) {
    await waitForBudget(query);
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const stalled = Date.now() - Math.max(started, lastSuccess) > MAX_STALL_MS;
    if (response.status === 429 && !stalled) {
      pause();
      continue;
    }
    if (!response.ok) {
      // Ohne Rechte hilft kein neuer Versuch.
      const denied = response.status === 401 || response.status === 403;
      if (canRepeat && !denied && ++failures < MAX_FAILURES) {
        await sleep(1000 * failures);
        continue;
      }
      throw new AdminError(t().httpError(response.status));
    }
    const body = (await response.json()) as GraphQLResponse<T> | GraphQLError[];
    // Der Demo-Shop meldet Fehler als nackte Liste.
    const result: GraphQLResponse<T> = Array.isArray(body) ? { errors: body } : body;
    updateBudget(query, result);
    if (result.errors?.length) {
      const throttled = result.errors.some(
        ({ message, extensions }) => extensions?.code === "THROTTLED" || message === "Throttled",
      );
      if (throttled && !stalled) {
        pause();
        continue;
      }
      throw new AdminError(
        throttled ? t().overloaded : result.errors.map((error) => error.message).join("; "),
        result.errors[0]?.extensions?.code,
      );
    }
    if (!result.data) {
      throw new AdminError(t().noData);
    }
    lastSuccess = Date.now();
    return result.data;
  }
}
