import { dashboard } from './dashboard/pack.ts'
import { domains } from './domains/pack.ts'
import { support } from './support/pack.ts'
import type { Pack } from './types.ts'

export const packs: Pack[] = [support, dashboard, domains]
