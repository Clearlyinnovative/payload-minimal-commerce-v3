// The logins of the people who run the store, and who counts as one.
// What must stay true: nobody makes an admin over the web unless they are one already, passwords have a minimum length,
// and the last admin can't be deleted (at its next restart the store would be closed until somebody ran admin:create again).
import { APIError, ValidationError, type CollectionConfig, type PayloadRequest } from 'payload'
import { env } from '../env'
import { takeTurn } from '../store/db'

/** The fewest characters an admin's password may have. */
export const MIN_PASSWORD_LENGTH = 12

/** True only for a signed-in admin. Every access rule asks this, so a login added later gets nothing by accident. */
export const isAdmin = ({ req }: { req: PayloadRequest }): boolean => req.user?.collection === 'admins'

/** The admins. The first one is made only by `npm run admin:create`. */
export const admins: CollectionConfig = {
  slug: 'admins',
  // `secure`: over HTTPS the browser never sends the login cookie unencrypted. Plain http://localhost needs it off.
  auth: { cookies: { secure: env.SITE_URL.startsWith('https:'), sameSite: 'Lax' } },
  admin: { useAsTitle: 'email' },
  access: { admin: isAdmin, create: isAdmin, read: isAdmin, update: isAdmin, delete: isAdmin, unlock: isAdmin },
  hooks: {
    // This runs for every way of writing an admin, which the access rules and field checks don't:
    // Payload's first-register endpoint skips access rules while there is no admin, and a password reset skips most field checks.
    beforeOperation: [
      ({ args, operation, req }) => {
        // Payload marks a call to its Local API `local` (admin:create, the seed, the tests) and an HTTP request `REST`.
        // So first-register stays closed even with no admin, such as after someone empties the table while the site is open,
        // even where src/proxy.ts doesn't run, and however many requests arrive at once.
        if (operation === 'create' && req.payloadAPI !== 'local' && !isAdmin({ req })) throw new APIError('Only an admin can create an admin.', 403)
        // Logging in is no way of writing an admin. A short password there is just a wrong one.
        if (operation === 'login') return args
        const password: unknown = 'data' in args && args.data && 'password' in args.data ? args.data.password : undefined
        if (typeof password === 'string' && password !== '' && password.length < MIN_PASSWORD_LENGTH) {
          throw new ValidationError({ errors: [{ path: 'password', message: `The password needs at least ${MIN_PASSWORD_LENGTH} characters.` }] })
        }
        return args
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        // Deleting several admins at once runs these hooks side by side in one transaction, where the lock can't separate them.
        // So each one first writes down its id, and then counts the admins that nobody in this request is deleting.
        const noted = req.context['leavingAdmins']
        const leaving = noted instanceof Set ? noted : new Set<unknown>()
        req.context['leavingAdmins'] = leaving.add(id)
        await takeTurn(req.payload, req, 'admins')
        const { totalDocs } = await req.payload.count({ collection: 'admins', where: { id: { not_in: [...leaving] } }, req })
        if (totalDocs === 0) throw new APIError('This is the last admin. Create another one before deleting it.', 409, null, true)
      },
    ],
  },
  fields: [],
}
