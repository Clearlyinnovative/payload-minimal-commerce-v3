// `npm run demo:reset`: deletes every order and restores the samples. Does nothing unless DEMO_MODE is true.
import config from '@payload-config'
import { getPayload } from 'payload'
import { resetDemo } from './store/demo'

// `payload run` stops as soon as this file has loaded, so everything is awaited here.
const payload = await getPayload({ config })
const done = await resetDemo(payload)
payload.logger.info(done ? 'The demo was reset.' : 'DEMO_MODE is not true, so nothing changed.')
