// `npm run seed`: creates the sample products or puts them back.
import config from '@payload-config'
import { getPayload } from 'payload'
import { seedProducts } from './store/demo'

// `payload run` stops as soon as this file has loaded, so everything is awaited here.
const payload = await getPayload({ config })
await seedProducts(payload)
payload.logger.info('The sample products are in place.')
