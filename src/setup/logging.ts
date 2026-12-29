// Keeps personal data and secrets out of the log. Two things would write them there: with no email service Payload logs who a message
// was for, and a failed database query carries every value it was sent with (email, address, password hash, reset token, return code).
// What must stay true: every line of Payload's logger passes through `logOptions`. Lines written with `console`, by this project,
// Next or Payload, don't pass through it.
import type { Config } from 'payload'

// The part before "@" may take a backslash with it, such as the one in "\n", so that a cut line stays valid JSON.
// A "/" ends a match, so package paths like node_modules/@payloadcms stay readable.
// The "@" part is optional, so that every word is matched and passed only once. If it were required, each letter of a long word
// would be tried as a start, and one request with a very long word in it could keep the server busy for minutes.
const wordOrAddress = /[^\s"'@/,;:()<>[\]{}][^\s"@/,;:()<>[\]{}]*(@[\p{L}\p{N}.-]+\.\p{L}{2,})?/gu

/** Replaces ordinary email addresses with "[email]". Rare forms, such as a quoted name or one without a dot after the "@", get through. */
export const hideEmails = (line: string): string => line.replace(wordOrAddress, (word, domain?: string) => (domain ? '[email]' : word))

// Drizzle ends a failed query's message with "params:" and the values. A value may hold any text, a line that looks like
// the end included, so in plain text everything after "params:" goes.
function cutText(text: string): string {
  const query = text.indexOf('Failed query: ')
  const values = query < 0 ? -1 : text.indexOf('\nparams: ', query)
  return values < 0 ? text : `${text.slice(0, values)}\nparams: [cut]`
}

// Postgres quotes the bad value in messages of its "data exception" class, whose codes start with 22.
function cutMessage(error: Error): string {
  const fromPostgres = 'severity' in error && 'code' in error && String(error.code).startsWith('22')
  return fromPostgres ? error.message.replace(/"[\s\S]*"/, '"[cut]"') : cutText(error.message)
}

/** A copy of the error with the same class and stack, the database's code, and without the values. The error itself is not changed. */
function cutError(error: Error, done: Map<object, unknown>): Error {
  const copy: Error = Object.create(Object.getPrototypeOf(error), Object.getOwnPropertyDescriptors(error))
  done.set(error, copy)
  // `params` lists the values. The other two are Postgres's own copies of them: a whole row, or the statement with them filled in.
  for (const key of ['params', 'detail', 'where', 'internalQuery']) Reflect.deleteProperty(copy, key)
  for (const key of Object.keys(copy)) Reflect.set(copy, key, cutValues(Reflect.get(copy, key), done))
  // These can be hidden from `Object.keys`, and the logger still reads them.
  for (const key of ['cause', 'errors']) if (key in error) Object.defineProperty(copy, key, { value: cutValues(Reflect.get(error, key), done), writable: true, configurable: true })
  const message = cutMessage(error)
  // Drizzle keeps the database's error code on the cause, and the logger writes a cause's message and stack only.
  const cause: unknown = Reflect.get(error, 'cause')
  if (!('code' in copy) && cause instanceof Error && 'code' in cause) Reflect.set(copy, 'code', cause.code)
  // The stack starts with the message, values and all, so the same text is swapped there.
  const stack = message === error.message ? error.stack : error.stack?.split(error.message).join(message)
  Object.defineProperty(copy, 'message', { value: message, writable: true, configurable: true })
  Object.defineProperty(copy, 'stack', { value: stack, writable: true, configurable: true })
  return copy
}

/** Returns what was given, with the values of any failed query cut out of it: text, errors and what they hold, lists and plain objects. */
export function cutValues(value: unknown, done: Map<object, unknown> = new Map()): unknown {
  if (typeof value === 'string') return cutText(value)
  if (typeof value !== 'object' || value === null) return value
  if (done.has(value)) return done.get(value)
  if (value instanceof Error) return cutError(value, done)
  const plain = Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
  // Other objects, such as dates and requests, are passed on as they are.
  if (!plain) return value
  const copy: object = Array.isArray(value) ? [] : {}
  done.set(value, copy)
  for (const [key, inner] of Object.entries(value)) Reflect.set(copy, key, cutValues(inner, done))
  return copy
}

/** The logger settings for payload.config.ts. Values are cut from what is logged, then addresses from the finished line. */
export const logOptions: Extract<NonNullable<Config['logger']>, { options: unknown }>['options'] = {
  hooks: {
    logMethod(args, method) {
      // Cut before the logger reads the arguments: it copies an error's message into the line's `msg` by itself.
      Reflect.apply(method, this, args.map((arg) => cutValues(arg)))
    },
    streamWrite: hideEmails,
  },
}
