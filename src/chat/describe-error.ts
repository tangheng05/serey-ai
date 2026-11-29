import { InvalidToolInputError, JSONParseError, TypeValidationError } from 'ai'

const MAX = 200

// These errors quote the values they rejected (messages, tool input, model output), so only their name is kept.
const quotesValues = (err: unknown) =>
  TypeValidationError.isInstance(err) || InvalidToolInputError.isInstance(err) || JSONParseError.isInstance(err)

export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return 'non-error thrown'
  const cause = err.cause instanceof Error ? ` (cause: ${err.cause.name})` : ''
  if (quotesValues(err) || quotesValues(err.cause)) return `${err.name}${cause}`
  return `${err.name}: ${err.message.slice(0, MAX)}${cause}`
}
