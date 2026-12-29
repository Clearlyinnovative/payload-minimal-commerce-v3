// Photos.
import type { CollectionConfig } from 'payload'
import { takeTurn } from '../store/db'
import { isAdmin } from './admins'

// Files are saved in ./media. Hosts such as Vercel lose them, so a live site needs a storage adapter.
/** Product photos. Anyone may see them; only admins add, change or delete them. */
export const media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Photo', plural: 'Photos' },
  access: { read: () => true, create: isAdmin, update: isAdmin, delete: isAdmin },
  upload: { mimeTypes: ['image/png', 'image/jpeg', 'image/webp'] },
  // Deleting a photo also writes to the products and variants that show it, so it takes their turns, like any other
  // change to them. Otherwise it could get in the way of a sale or a save, and Postgres would end one of the two.
  hooks: {
    beforeDelete: [
      async ({ req }) => {
        await takeTurn(req.payload, req, 'products')
        await takeTurn(req.payload, req, 'variants')
      },
    ],
  },
  fields: [{ name: 'alt', type: 'text', required: true }],
}
