import { dashboard } from './dashboard/pack.ts'
import { domains } from './domains/pack.ts'
import { migration } from './migration/pack.ts'
import { support } from './support/pack.ts'
import { writing } from './writing/pack.ts'
import type { Pack } from './types.ts'

export const packs: Pack[] = [support, dashboard, domains, migration, writing]
