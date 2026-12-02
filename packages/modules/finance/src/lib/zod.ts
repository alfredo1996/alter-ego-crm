// ponytail: a copy of apps/web/src/lib/zod.ts and packages/modules/rent/src/lib/zod.ts; a package never imports the app or another module. Keep the three in step.
import { z } from "zod"

// zod probes `Function("")` on its first parse to see if it may JIT; under our CSP that
// reports a script-src 'unsafe-eval' violation on every page. Jitless parses the same.
// Every file in this package imports `z` from here (ESLint enforces it), so this runs before any parse.
z.config({ jitless: true })

export { z }
