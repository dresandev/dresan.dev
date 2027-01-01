import { type AppRoute } from "@/constants/app-routes"

export const createCanonical = (path: AppRoute, locale: string, hostUrl?: URL) =>
  `${new URL(`/${locale}${path}`, hostUrl)}`
