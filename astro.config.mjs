// @ts-check
import { defineConfig } from "astro/config"
import vercel from "@astrojs/vercel"
import sitemap from "@astrojs/sitemap"

export default defineConfig({
  site: "https://www.dresan.dev",
  output: "server",
  adapter: vercel(),
  integrations: [
    sitemap({
      filter: (page) => !/\/og\/?$/.test(page),
      i18n: {
        defaultLocale: "es",
        locales: {
          es: "es-CO",
          en: "en-US",
        },
      },
    }),
  ],
  redirects: {
    "/": {
      status: 301,
      destination: "/es/",
    },
  },
  i18n: {
    defaultLocale: "es",
    locales: ["es", "en"],
    routing: {
      prefixDefaultLocale: true,
    },
  },
})
