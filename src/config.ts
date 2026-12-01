import { z } from 'zod'

const optional = (v: unknown) => (v === '' ? undefined : v)

const schema = z.object({
  PORT: z.preprocess(optional, z.coerce.number().int().positive().default(8080)),
  SERVICE_KEY: z.string().min(1),
  XAI_API_KEY: z.string().min(1),
  SEREY_API_URL: z.string().min(1),
  SEREY_API_TOKEN_HEADER: z.preprocess(optional, z.string().default('authorization')),
  SEREY_INTERNAL_PROXY_SECRET: z.preprocess(optional, z.string().optional()),
  DATABASE_URL: z.string().min(1),
  TOOL_APPROVAL_SECRET: z.string().min(32),
  DEFAULT_MODEL: z.preprocess(optional, z.string().default('grok-4.7')),
  DEFAULT_REASONING_EFFORT: z.preprocess(optional, z.enum(['none', 'low', 'medium', 'high']).default('low')),
  DAILY_TOKEN_BUDGET: z.preprocess(optional, z.coerce.number().int().positive().default(260000)),
  SITE_KNOWLEDGE_URL: z.preprocess(optional, z.string().default('https://serey.io/api/help/knowledge')),
  STREAM_SMOOTH_DELAY_MS: z.preprocess(optional, z.coerce.number().int().min(0).default(15)),
})

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high'

export type Config = {
  port: number
  serviceKey: string
  xaiApiKey: string
  sereyApiUrl: string
  sereyApiTokenHeader: string
  sereyInternalProxySecret?: string
  databaseUrl: string
  toolApprovalSecret: string
  defaultModel: string
  defaultReasoningEffort: ReasoningEffort
  dailyTokenBudget: number
  streamSmoothDelayMs: number
  siteKnowledgeUrl: string
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))]
    throw new Error(`Invalid config: ${keys.join(', ')}`)
  }
  const e = parsed.data
  return {
    port: e.PORT,
    serviceKey: e.SERVICE_KEY,
    xaiApiKey: e.XAI_API_KEY,
    sereyApiUrl: e.SEREY_API_URL,
    sereyApiTokenHeader: e.SEREY_API_TOKEN_HEADER,
    sereyInternalProxySecret: e.SEREY_INTERNAL_PROXY_SECRET,
    databaseUrl: e.DATABASE_URL,
    toolApprovalSecret: e.TOOL_APPROVAL_SECRET,
    defaultModel: e.DEFAULT_MODEL,
    defaultReasoningEffort: e.DEFAULT_REASONING_EFFORT,
    dailyTokenBudget: e.DAILY_TOKEN_BUDGET,
    streamSmoothDelayMs: e.STREAM_SMOOTH_DELAY_MS,
    siteKnowledgeUrl: e.SITE_KNOWLEDGE_URL,
  }
}
