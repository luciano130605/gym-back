import { seed } from './seed.js'
import { buildServer } from './server.js'
import { MemoryStore, PgStore, type Store } from './store.js'

const env = process.env
const prod = env.NODE_ENV === 'production'

function required(name: string, devDefault: string) {
  const v = env[name]
  if (v) return v
  if (prod) throw new Error(`Falta la variable ${name}`)
  return devDefault
}

const store: Store = env.DATABASE_URL ? await PgStore.connect(env.DATABASE_URL) : new MemoryStore(env.DATA_FILE)
if (env.SEED !== 'false' && (await seed(store))) console.log('Base vacía: cargué socios de ejemplo')

// orígenes que pueden llamar a la API (las dos webs) + localhost en desarrollo
const origins: (string | RegExp)[] = (env.CORS_ORIGINS ?? 'https://gym.lucianodelapena.com,https://admin.gym.lucianodelapena.com')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
if (!prod) origins.push(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/)
if (env.AMPLIFY_PREVIEWS !== 'false') origins.push(/^https:\/\/[a-z0-9-]+\.[a-z0-9]+\.amplifyapp\.com$/)

const app = await buildServer(store, {
  jwtSecret: required('JWT_SECRET', 'dev-secret-no-usar-en-produccion-1234567890'),
  admin: { email: required('ADMIN_EMAIL', 'admin@fierro.gym'), password: required('ADMIN_PASSWORD', 'fierro-admin') },
  origins,
  allowDemo: env.ALLOW_DEMO !== 'false',
})

const port = Number(env.PORT ?? 8080)
await app.listen({ port, host: '0.0.0.0' })
console.log(`gym-back escuchando en :${port} (${env.DATABASE_URL ? 'Postgres' : 'memoria'})`)

for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.on(sig, async () => {
    await app.close()
    await store.close()
    process.exit(0)
  })
