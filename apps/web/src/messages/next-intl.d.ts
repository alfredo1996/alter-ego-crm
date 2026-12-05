import type { catalogs } from "./index"

// next-intl's typed messages: `t("settings.profle.title")` fails `tsc`. The English catalogs are the shape.
declare module "next-intl" {
  interface AppConfig {
    Messages: (typeof catalogs)["en"]
  }
}
