import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../packs/types.ts'
import { logAction } from '../db/action-log.ts'
import { addNote, forgetNotes, MAX_NOTE_CHARS, replaceNote } from '../db/user-memory.ts'
import { flatten } from '../agent/instructions.ts'
import { redact } from '../packs/market/redact.ts'

const LONG_NUMBER = /\p{Nd}(?:[\s.-]?\p{Nd}){11,}/u

function refusal(note: string): string | null {
  if (!note) return 'empty note'
  if (note.length > MAX_NOTE_CHARS) return `note is over ${MAX_NOTE_CHARS} characters; shorten it`
  if (redact(note).includes('[removed]') || LONG_NUMBER.test(note)) return 'contact or payment details are never saved'
  return null
}

export function memoryTools(ctx: ToolContext): ToolSet {
  if (ctx.identity.kind !== 'user') return {}
  const { username } = ctx.identity
  const log = (name: string, input: unknown, output: unknown) =>
    logAction(ctx.db, { conversationId: ctx.conversationId, owner: ctx.owner, tool: name, input, output }).catch(() =>
      console.warn(JSON.stringify({ evt: 'action_log_failed', tool: name })),
    )

  return {
    remember: tool({
      description:
        'Save one short fact or preference the user stated about themselves, in their words. Use `replaces` with the id of the note it corrects.',
      inputSchema: z.object({
        note: z.string(),
        replaces: z.number().int().optional().describe('Id of an existing note this one replaces.'),
      }),
      execute: async ({ note: raw, replaces }) => {
        const note = flatten(raw)
        const reason = refusal(note)
        let output: { saved: true; id: number } | { saved: false; reason: string }
        if (reason) output = { saved: false, reason }
        else if (replaces !== undefined) {
          const n = await replaceNote(ctx.db, username, replaces, note)
          output = n ? { saved: true, id: n.id } : { saved: false, reason: 'no such note' }
        } else {
          const n = await addNote(ctx.db, username, note)
          output = n === 'full' ? { saved: false, reason: 'memory is full; ask which note to forget or replace' } : { saved: true, id: n.id }
        }
        await log('remember', { length: note.length, replaces }, output)
        return output
      },
    }),
    forget: tool({
      description: 'Forget the given notes about the user by id, or all of them.',
      inputSchema: z
        .object({ ids: z.array(z.number().int()).min(1).optional(), all: z.literal(true).optional() })
        .refine((v) => (v.ids === undefined) !== (v.all === undefined), 'give exactly one of ids or all'),
      execute: async ({ ids, all }) => {
        const forgotten = await forgetNotes(ctx.db, username, all ? { all: true } : { ids: ids! })
        const output = ids && !forgotten ? { forgotten, reason: 'no such note' } : { forgotten }
        await log('forget', { ids, all }, output)
        return output
      },
    }),
  }
}
