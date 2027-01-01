export const APP_ROUTE = {
  home: {
    label: "Inicio",
    path: "/",
  },
  notFound: {
    label: "Página no encontrada",
    path: "/404",
  },
} as const

export const APP_ROUTES = Object.values(APP_ROUTE)

export type AppRoute = (typeof APP_ROUTES)[number]["path"]
