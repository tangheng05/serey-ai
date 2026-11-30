import { z } from 'zod'

const MAX_TEXT = 4000

const textPart = z.object({ type: z.literal('text'), text: z.string() })

const userMessage = z
  .object({ id: z.string().min(1).max(100), role: z.literal('user'), parts: z.array(textPart).min(1) })
  .refine((m) => m.parts.reduce((n, p) => n + p.text.length, 0) <= MAX_TEXT, 'message too long')

// Longer drafts are cut, not rejected.
const draft = z.object({
  title: z.string().transform((s) => s.slice(0, 300)),
  text: z.string().transform((s) => s.slice(0, 8000)),
})

const approvalResponse = z.object({
  id: z.string().min(1).max(200),
  approved: z.boolean(),
  reason: z.string().max(500).optional(),
})

const chatRequest = z
  .object({
    id: z.uuid(),
    message: userMessage.optional(),
    approvals: z.array(approvalResponse).min(1).max(20).optional(),
    page: z.string().max(300).regex(/^\/[\w\-./]*$/),
    section: z.string().regex(/^[A-Z_]{1,64}$/).optional(),
    communityId: z.number().int().positive().optional(),
    lang: z.enum(['en', 'kh', 'nl']),
    draft: draft.optional(),
  })
  .refine((b) => (b.message === undefined) !== (b.approvals === undefined), 'send a message or approvals')

export type ChatRequest = z.infer<typeof chatRequest>
export type ApprovalResponse = z.infer<typeof approvalResponse>

export function parseChatRequest(body: unknown): ChatRequest | null {
  const parsed = chatRequest.safeParse(body)
  return parsed.success ? parsed.data : null
}
