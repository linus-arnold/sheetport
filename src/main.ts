import { adminQuery } from "./admin";

interface ShopInfo {
  shop: { name: string };
  productsCount: { count: number } | null;
}

async function checkConnection(): Promise<string> {
  if (window.self === window.top) {
    return "Die App läuft außerhalb von Shopify. Öffne sie über „Apps“ in deinem Shopify-Admin.";
  }
  try {
    const { shop, productsCount } = await adminQuery<ShopInfo>(
      "query ShopInfo { shop { name } productsCount(limit: null) { count } }",
    );
    return `Verbunden mit ${shop.name}, ${productsCount?.count ?? 0} Produkte gefunden.`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `Keine Verbindung zum Shop: ${reason}`;
  }
}

document.querySelector("#status")!.textContent = await checkConnection();
