// `npm run orders:check`: settles overdue pending orders with Stripe. For a scheduler: it exits by itself, with 1 if anything failed.
import config from '@payload-config'
import { getPayload } from 'payload'
import { checkOrders, errorKind } from './store/buy'

// `payload run` stops as soon as this file has loaded, so everything is awaited here. An error that
// reaches it is printed whole, and can hold personal data: so failures are caught and end the process here.
try {
  if (await checkOrders(await getPayload({ config }))) process.exit(1)
} catch (error) {
  console.error(`orders:check failed: ${errorKind(error)}`)
  process.exit(1)
}
