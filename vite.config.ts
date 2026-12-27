import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages liefert die App unter /<repository>/ aus. Der Pfad muss absolut
  // sein, weil index.html die Adresse der Seite auf „/“ umschreibt.
  base: process.env.BASE_PATH ?? "/",
  server: {
    proxy: {
      // Öffentlicher Demo-Shop der Shopify-Doku, nur für `npm run dev`.
      "/demo-admin": {
        target: "https://shopify.dev",
        changeOrigin: true,
        rewrite: () => "/admin-graphql-direct-proxy/2027-01",
      },
    },
  },
});
