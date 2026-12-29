import { execFileSync } from 'node:child_process'
import { testEnv } from './env'

/** Empties the test database and runs your migrations on it. */
export default function setup(): void {
  execFileSync('npx', ['payload', 'migrate:fresh', '--force-accept-warning'], { env: { ...process.env, ...testEnv }, stdio: ['ignore', 'ignore', 'inherit'] })
}
