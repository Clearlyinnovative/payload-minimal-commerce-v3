// Payload's settings: the collections, the database, the address the admin trusts and what may be logged.
import { postgresAdapter } from '@payloadcms/db-postgres'
import { s3Storage } from '@payloadcms/storage-s3'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildConfig, defaultLoggerOptions } from 'payload'
import sharp from 'sharp'
import { admins, isAdmin } from './collections/admins'
import { media } from './collections/media'
import { env } from './env'
import { logOptions } from './setup/logging'
import { orders } from './store/orders'
import { products } from './store/products'
import { variants } from './store/variants'

const src = path.dirname(fileURLToPath(import.meta.url))

/** The configuration that the site, the admin and every npm script start Payload with. */
export default buildConfig({
  secret: env.PAYLOAD_SECRET,
  // Payload also adds this to its CSRF list, so a login cookie sent by another site is ignored. The admin must be opened at this address.
  serverURL: env.SITE_URL,
  // Payload's usual readable log, with email addresses and the values of failed queries cut out of every line.
  logger: { options: logOptions, destination: defaultLoggerOptions },
  // `defaultOGImageType: 'off'`: otherwise anyone can have /api/og draw a picture with any text, from the store's own address.
  admin: { user: admins.slug, importMap: { baseDir: src }, meta: { defaultOGImageType: 'off' } },
  collections: [products, variants, orders, media, admins],
  // `push: false`: the database changes only through migrations.
  // `read committed`: a buyer who waited for a lock must count the sales made meanwhile. Under a stricter level it would
  // count the stock as it was before the wait and sell the last item twice. It is Postgres's usual default, but a host can change that.
  db: postgresAdapter({ idType: 'uuidv7', pool: { connectionString: env.DATABASE_URL }, transactionOptions: { isolationLevel: 'read committed' }, push: false, migrationDir: path.join(src, 'migrations') }),
  // Used only when S3_BUCKET is set. `clientUploads`: the browser sends a photo straight to the bucket, because Vercel refuses requests over 4.5 MB.
  plugins: [
    s3Storage({
      enabled: Boolean(env.S3_BUCKET),
      alwaysInsertFields: true, // its database columns exist with or without a bucket, so every store has the same tables
      bucket: env.S3_BUCKET ?? '',
      collections: { media: true },
      clientUploads: { access: ({ req }) => isAdmin({ req }) },
      config: {
        ...(env.AWS_ENDPOINT_URL_S3 && { endpoint: env.AWS_ENDPOINT_URL_S3 }),
        ...(env.AWS_REGION && { region: env.AWS_REGION }),
        ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY && { credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } }),
        forcePathStyle: true, // the bucket's name goes in the path, which Neon needs and the others accept
      },
    }),
  ],
  graphQL: { disable: true },
  sharp,
  typescript: { outputFile: path.join(src, 'payload-types.ts') },
})
