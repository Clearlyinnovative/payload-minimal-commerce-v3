// `npm run admin:create`: asks for an email and a password (twice) and makes the first admin. This is the only way to make it.
// What must stay true: the password is never shown, logged or taken from the command line, where other people could read it.
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { getPayload, ValidationError } from 'payload'
import { MIN_PASSWORD_LENGTH } from './collections/admins'
import config from './payload.config'
import { createFirstAdmin, hasAdmin } from './setup/first-admin'
import { cutValues } from './setup/logging'

/**
 * Asks for the email, the password and the password again, because a typo would lock the owner out. Neither password is echoed.
 * Piped input answers the same three questions, one per line. A missing line is an empty answer.
 */
async function ask(): Promise<{ email: string; password: string; again: string }> {
  let hidden = false
  // Everything readline would echo goes through here, so that it can be dropped.
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk)
      done()
    },
  })
  const input = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY, historySize: 0 })
  const lines = input[Symbol.asyncIterator]()
  // Hidden from the moment the email is entered: pasted text reaches readline before the next question is printed.
  input.once('line', () => (hidden = true))
  process.stdout.write('Email: ')
  const email = await lines.next()
  process.stdout.write(`Password (at least ${MIN_PASSWORD_LENGTH} characters, not shown): `)
  const password = await lines.next()
  process.stdout.write('\nPassword again (not shown): ')
  const again = await lines.next()
  input.close()
  process.stdout.write('\n')
  return { email: email.value?.trim() ?? '', password: password.value ?? '', again: again.value ?? '' }
}

/** Does the work and returns the message to end with. Throws what the database or Payload throws. */
async function run(): Promise<{ ok: boolean; message: string }> {
  const payload = await getPayload({ config })
  const exists = { ok: false, message: 'An admin already exists, so nothing was changed. Add more admins in the admin panel.' }
  if (await hasAdmin(payload)) return exists
  const answers = await ask()
  if (!answers.email || answers.password.length < MIN_PASSWORD_LENGTH) return { ok: false, message: `Nothing was created. An email and a password of at least ${MIN_PASSWORD_LENGTH} characters are needed.` }
  if (answers.again !== answers.password) return { ok: false, message: 'Nothing was created. The two passwords differ.' }
  return (await createFirstAdmin(payload, { email: answers.email, password: answers.password })) ? { ok: true, message: 'The admin was created. The store is open.' } : exists
}

// `payload run` stops as soon as this file has loaded, so everything is awaited here. It exits with 0 unless the script exits first.
try {
  const { ok, message } = await run()
  console.log(message)
  if (!ok) process.exit(1)
} catch (error) {
  // A database error's message lists the values that were sent, the email among them, so only its cause is shown.
  const cause = error instanceof Error ? cutValues(error.cause) : undefined
  const reason = error instanceof ValidationError ? error.data.errors.map((e) => e.message) : [cause instanceof Error ? cause.message : 'Check the database settings in .env and run the migrations.']
  console.error('Nothing was created.', ...reason)
  process.exit(1)
}
