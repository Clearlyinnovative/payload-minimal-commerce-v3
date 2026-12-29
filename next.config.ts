// How Next builds and serves the store. The security headers are set in src/proxy.ts, which reads SITE_URL when the store runs.
import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import './src/env' // checks the settings before the app builds or starts

const config: NextConfig = {
  // Without these, `next dev` writes its own AGENTS.md into the project.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Because of src/proxy.ts, Next holds each request body in memory and cuts off what is over this limit, with only a warning in the log.
    // Its default is smaller than some photos.
    proxyClientMaxBodySize: '20mb',
  },
  poweredByHeader: false,
}

export default withPayload(config)
