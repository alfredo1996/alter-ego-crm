// ponytail: a copy of packages/modules/finance/src/lib/zod.ts; a module never imports another module. Keep them in step.
import { z } from "zod"

// zod probes `Function("")` on its first parse; under our CSP that reports an 'unsafe-eval' violation.
// Every file in this package imports `z` from here (ESLint enforces it), so this runs before any parse.
z.config({ jitless: true })

export { z }
