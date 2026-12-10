import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { z } from 'zod'
import { checkPassword, hashPassword, newPassKey } from './auth.js'
import { DAY, PLANS, daysLeft, isActive, isPaused, planOf, schedule, startOfDay } from './domain/gym.js'
import { parsePass, verifyPass } from './domain/pass.js'
import { cashPrice } from './domain/pay.js'
import { medicalStatus } from './domain/profile.js'
import { reducer, isDone, type Action } from './domain/reducer.js'
import type { Account, AppState, GymClass } from './domain/types.js'
import type { Store } from './store.js'

export interface Config {
  jwtSecret: string
  admin: { email: string; password: string }
  origins: (string | RegExp)[]
  /** deja usar "Probar vencimiento" desde la app (demo) */
  allowDemo: boolean
  now?: () => number
}

type Role = 'member' | 'admin'
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: Role }
    user: { sub: string; role: Role }
  }
}

/** Lo que ve el socio de su cuenta (sin la contraseña). */
export const publicAccount = ({ salt: _s, passHash: _p, ...rest }: Account) => rest

/** Aplica una acción del reducer a una sola cuenta. */
function apply(acc: Account, action: Action): Account {
  const s: AppState = { accounts: [acc], sessionId: acc.id, members: [], reminded: [], lastCheckIn: null }
  return reducer(s, action).accounts[0] ?? acc
}

const trimmed = (max: number) => z.string().trim().min(1).max(max)
const phone = z.string().regex(/^\d{10,13}$/)
const NotifSchema = z.object({
  fee: z.boolean(),
  classes: z.boolean(),
  news: z.boolean(),
  feeDays: z.union([z.literal(1), z.literal(3), z.literal(7)]),
  classMins: z.union([z.literal(30), z.literal(60), z.literal(120)]),
  quiet: z.boolean(),
})

/** Acciones que puede mandar un socio. El back pone la hora, los montos y el cupo: no se confía en el celu. */
const MemberAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('class/book'), id: trimmed(40) }),
  z.object({ type: z.literal('class/cancel'), id: trimmed(40) }),
  z.object({ type: z.literal('class/waitlist'), id: trimmed(40) }),
  // demo: tarjeta y Mercado Pago se "cobran" al toque. Con cobro real esto lo confirma el webhook del proveedor.
  z.object({ type: z.literal('fee/pay'), method: z.enum(['card', 'mp']), last4: z.string().regex(/^\d{4}$/).optional() }),
  z.object({ type: z.literal('fee/request'), method: z.enum(['transfer', 'cash']), proof: trimmed(120).optional(), code: trimmed(30).optional() }),
  z.object({ type: z.literal('fee/cancel'), id: trimmed(40) }),
  z.object({ type: z.literal('plan/set'), planId: z.enum(['gym', 'free', 'classes']) }),
  z.object({ type: z.literal('goal/set'), goal: z.number().int().min(1).max(7) }),
  z.object({ type: z.literal('ref/share') }),
  z.object({
    type: z.literal('profile/update'),
    patch: z
      .object({
        name: trimmed(40),
        phone: phone.optional(),
        birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        emergency: z.object({ name: trimmed(40), phone }).optional(),
        medical: z.object({ file: trimmed(120), until: z.number().int() }).optional(),
        notif: NotifSchema,
      })
      .partial()
      .strict(),
  }),
  z.object({ type: z.literal('member/pause'), days: z.union([z.literal(14), z.literal(30), z.literal(60)]) }),
  z.object({ type: z.literal('member/resume') }),
  z.object({ type: z.literal('member/cancel'), reason: trimmed(60) }),
  z.object({ type: z.literal('member/reactivate') }),
  z.object({ type: z.literal('demo/due'), days: z.number().int().min(-60).max(60) }),
])

const Register = z.object({
  name: trimmed(40),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8).max(200),
  planId: z.enum(['gym', 'free', 'classes']),
  ref: z.string().trim().max(40).optional(),
})
const Login = z.object({ email: z.string().trim().toLowerCase().max(120), password: z.string().max(200) })

export async function buildServer(store: Store, cfg: Config) {
  const now = cfg.now ?? Date.now
  const app = Fastify({ logger: process.env.NODE_ENV === 'production', trustProxy: true, bodyLimit: 64 * 1024 })
  await app.register(cors, { origin: cfg.origins, methods: ['GET', 'POST', 'PATCH', 'DELETE'] })
  await app.register(jwt, { secret: cfg.jwtSecret, sign: { expiresIn: '30d' } })
  await app.register(rateLimit, { global: false })

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'invalid', issues: err.issues.map((i) => i.path.join('.') + ': ' + i.message) })
    reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: err.statusCode && err.statusCode < 500 ? err.message : 'server' })
  })

  const guard = (role: Role) => async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      await req.jwtVerify()
    } catch {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (req.user.role !== role) return reply.code(403).send({ error: 'forbidden' })
  }
  const member = guard('member')
  const admin = guard('admin')
  const loginLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }

  /** Clases con el cupo real: los anotados "de la grilla" + los socios de la app. */
  async function classes(t: number): Promise<(GymClass & { booked: { id: string; name: string }[] })[]> {
    const accs = await store.all()
    return schedule(t).map((c) => {
      const booked = accs.filter((a) => a.bookings.includes(c.id)).map((a) => ({ id: a.id, name: a.name }))
      return { ...c, taken: Math.min(c.capacity, c.taken + booked.length), booked }
    })
  }

  // ---------- público ----------

  app.get('/health', async () => ({ ok: true }))
  app.get('/plans', async () => PLANS)

  app.post('/auth/register', loginLimit, async (req, reply) => {
    const b = Register.parse(req.body)
    if (await store.byEmail(b.email)) return reply.code(409).send({ error: 'email_taken' })
    const t = now()
    const acc: Account = {
      id: await store.nextId(),
      name: b.name.split(' ')[0]!,
      email: b.email,
      ...(await hashPassword(b.password)),
      passKey: newPassKey(),
      planId: b.planId,
      visits: [],
      payments: [],
      bookings: [],
      waitlist: [],
      weekGoal: 3,
      createdAt: t,
      dueAt: startOfDay(t) + 7 * DAY, // semana de prueba
      ...(b.ref ? { referredBy: b.ref } : {}),
    }
    await store.save(acc)
    return reply.code(201).send({ token: app.jwt.sign({ sub: acc.id, role: 'member' }), account: publicAccount(acc) })
  })

  app.post('/auth/login', loginLimit, async (req, reply) => {
    const b = Login.parse(req.body)
    const acc = await store.byEmail(b.email)
    if (!acc || !(await checkPassword(b.password, acc.salt, acc.passHash))) return reply.code(401).send({ error: 'bad_credentials' })
    if (!acc.passKey) {
      acc.passKey = newPassKey()
      await store.save(acc)
    }
    return { token: app.jwt.sign({ sub: acc.id, role: 'member' }), account: publicAccount(acc) }
  })

  // ---------- socio ----------

  const meOr404 = async (req: FastifyRequest, reply: FastifyReply) => {
    const acc = await store.get(req.user.sub)
    if (!acc) {
      reply.code(404).send({ error: 'not_found' })
      return null
    }
    return acc
  }

  app.get('/me', { preHandler: member }, async (req, reply) => {
    const acc = await meOr404(req, reply)
    return acc && publicAccount(acc)
  })

  app.get('/classes', { preHandler: member }, async () => (await classes(now())).map(({ booked: _b, ...c }) => c))

  app.post('/me/actions', { preHandler: member }, async (req, reply) => {
    const a = MemberAction.parse((req.body as { action?: unknown })?.action)
    const acc = await meOr404(req, reply)
    if (!acc) return
    const t = now()
    let action: Action
    switch (a.type) {
      case 'class/book': {
        const c = (await classes(t)).find((x) => x.id === a.id)
        if (!c || c.start < t || c.locked) return reply.code(409).send({ error: 'class_unavailable' })
        if (c.taken >= c.capacity) return reply.code(409).send({ error: 'class_full' })
        action = { type: 'class/book', id: c.id, capacity: c.capacity, taken: c.taken }
        break
      }
      case 'fee/pay':
        action = { type: 'fee/pay', method: a.method, now: t, amount: planOf(acc.planId).price, ...(a.last4 ? { last4: a.last4 } : {}) }
        break
      case 'fee/request': {
        const price = planOf(acc.planId).price
        action = { type: 'fee/request', method: a.method, now: t, amount: a.method === 'cash' ? cashPrice(price) : price, status: a.method === 'cash' ? 'cash' : 'review', ...(a.proof ? { proof: a.proof } : {}), ...(a.code ? { code: a.code } : {}) }
        break
      }
      case 'member/pause':
      case 'member/cancel':
        action = { ...a, now: t }
        break
      case 'member/resume':
        action = { type: 'member/resume', now: t }
        break
      case 'demo/due':
        if (!cfg.allowDemo) return reply.code(403).send({ error: 'demo_disabled' })
        action = { type: 'demo/due', now: t, days: a.days }
        break
      case 'profile/update': {
        const patch = { ...a.patch }
        action = { type: 'profile/update', patch }
        break
      }
      default:
        action = a as Action
    }
    const next = apply(acc, action)
    await store.save(next)
    return publicAccount(next)
  })

  app.post('/me/password', { preHandler: member }, async (req, reply) => {
    const b = z.object({ current: z.string().max(200), next: z.string().min(8).max(200) }).parse(req.body)
    const acc = await meOr404(req, reply)
    if (!acc) return
    if (!(await checkPassword(b.current, acc.salt, acc.passHash))) return reply.code(401).send({ error: 'bad_credentials' })
    await store.save({ ...acc, ...(await hashPassword(b.next)) })
    return { ok: true }
  })

  app.delete('/me', { preHandler: member }, async (req, reply) => {
    const b = z.object({ password: z.string().max(200) }).parse(req.body)
    const acc = await meOr404(req, reply)
    if (!acc) return
    if (!(await checkPassword(b.password, acc.salt, acc.passHash))) return reply.code(401).send({ error: 'bad_credentials' })
    await store.remove(acc.id)
    return { ok: true }
  })

  // ---------- admin (panel del gimnasio) ----------

  app.post('/admin/login', loginLimit, async (req, reply) => {
    const b = Login.parse(req.body)
    const okEmail = b.email === cfg.admin.email.toLowerCase()
    const okPass = b.password.length === cfg.admin.password.length && b.password === cfg.admin.password
    if (!okEmail || !okPass) return reply.code(401).send({ error: 'bad_credentials' })
    return { token: app.jwt.sign({ sub: 'admin', role: 'admin' }, { expiresIn: '12h' }), email: cfg.admin.email }
  })

  const summary = (a: Account, t: number) => {
    const left = daysLeft(a, t)
    const pending = a.payments.find((p) => !isDone(p)) ?? null
    const monthStart = new Date(new Date(t).getFullYear(), new Date(t).getMonth(), 1).getTime()
    return {
      id: a.id,
      name: a.name,
      email: a.email,
      phone: a.phone ?? null,
      planId: a.planId,
      dueAt: a.dueAt,
      daysLeft: left,
      status: a.cancel ? 'cancel' : isPaused(a, t) ? 'paused' : left < 0 ? 'expired' : left <= 3 ? 'soon' : 'ok',
      lastVisit: a.visits.at(-1) ?? null,
      visitsMonth: a.visits.filter((v) => v >= monthStart).length,
      pending,
      medical: medicalStatus(a.medical, t).kind,
      remindedAt: a.remindedAt ?? null,
      createdAt: a.createdAt,
    }
  }

  app.get('/admin/overview', { preHandler: admin }, async () => {
    const t = now()
    const accs = await store.all()
    const today = startOfDay(t)
    const visitsToday = accs.flatMap((a) => a.visits.filter((v) => v >= today).map((v) => ({ at: v, id: a.id, name: a.name })))
    const inside = visitsToday.filter((v) => t - v.at < 90 * 60e3).sort((a, b) => b.at - a.at)
    const hourly = Array.from({ length: 17 }, (_, i) => {
      const h = i + 7
      const hist = accs.flatMap((a) => a.visits.filter((v) => v < today && v > today - 28 * DAY && new Date(v).getHours() === h)).length
      return { hour: h, today: visitsToday.filter((v) => new Date(v.at).getHours() === h).length, avg: Math.round((hist / 28) * 10) / 10 }
    })
    const d = new Date(t)
    const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
    const prevStart = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()
    const paid = accs.flatMap((a) => a.payments.filter(isDone))
    const sum = (from: number, to: number) => paid.filter((p) => p.at >= from && p.at < to).reduce((s, p) => s + p.amount, 0)
    return {
      inside: inside.length,
      insideList: inside,
      visitsToday: visitsToday.length,
      hourly,
      collectedMonth: sum(monthStart, t + 1),
      collectedPrev: sum(prevStart, monthStart),
      members: accs.length,
      active: accs.filter((a) => isActive(a, t)).length,
      expired: accs.filter((a) => !a.cancel && daysLeft(a, t) < 0).length,
      pending: accs.filter((a) => a.payments.some((p) => !isDone(p))).length,
      newThisMonth: accs.filter((a) => a.createdAt >= monthStart).length,
    }
  })

  app.get('/admin/members', { preHandler: admin }, async () => {
    const t = now()
    return (await store.all()).map((a) => summary(a, t))
  })

  const accOr404 = async (id: string, reply: FastifyReply) => {
    const acc = await store.get(id)
    if (!acc) reply.code(404).send({ error: 'not_found' })
    return acc
  }

  app.get('/admin/members/:id', { preHandler: admin }, async (req, reply) => {
    const acc = await accOr404((req.params as { id: string }).id, reply)
    if (!acc) return
    const { passKey: _k, ...rest } = publicAccount(acc)
    return { ...rest, summary: summary(acc, now()) }
  })

  /** Cobro en el mostrador (efectivo con descuento, transferencia o tarjeta en el posnet). */
  app.post('/admin/members/:id/pay', { preHandler: admin }, async (req, reply) => {
    const b = z.object({ method: z.enum(['cash', 'transfer', 'card']) }).parse(req.body)
    const acc = await accOr404((req.params as { id: string }).id, reply)
    if (!acc) return
    const price = planOf(acc.planId).price
    // si tenía un pendiente (comprobante o efectivo), el cobro lo reemplaza
    const next = apply(acc, { type: 'fee/pay', method: b.method, now: now(), amount: b.method === 'cash' ? cashPrice(price) : price })
    await store.save(next)
    return summary(next, now())
  })

  app.post('/admin/members/:id/payments/:pid/:verdict', { preHandler: admin }, async (req, reply) => {
    const { id, pid, verdict } = req.params as { id: string; pid: string; verdict: string }
    if (verdict !== 'approve' && verdict !== 'reject') return reply.code(404).send({ error: 'not_found' })
    const acc = await accOr404(id, reply)
    if (!acc) return
    if (!acc.payments.some((p) => p.id === pid && !isDone(p))) return reply.code(409).send({ error: 'not_pending' })
    const t = now()
    const s: AppState = { accounts: [acc], sessionId: acc.id, members: [], reminded: [], lastCheckIn: null }
    const next = verdict === 'approve' ? reducer(s, { type: 'fee/approve', accountId: acc.id, id: pid, now: t }).accounts[0]! : apply(acc, { type: 'fee/cancel', id: pid })
    await store.save(next)
    return summary(next, t)
  })

  app.post('/admin/members/:id/remind', { preHandler: admin }, async (req, reply) => {
    const acc = await accOr404((req.params as { id: string }).id, reply)
    if (!acc) return
    const next = { ...acc, remindedAt: now() }
    await store.save(next)
    return summary(next, now())
  })

  /** Puerta: valida el QR (o el número de socio a mano) y registra la visita. */
  app.post('/admin/checkin', { preHandler: admin }, async (req, reply) => {
    const b = z.union([z.object({ qr: z.string().max(200) }), z.object({ memberNo: z.string().regex(/^\d{3,8}$/) })]).parse(req.body)
    const t = now()
    let acc: Account | null
    if ('qr' in b) {
      const p = parsePass(b.qr)
      acc = p ? await store.get(p.id) : null
      if (!acc || !acc.passKey || !verifyPass(b.qr, acc.passKey, t)) return reply.code(200).send({ ok: false, reason: 'invalid' })
    } else {
      acc = await store.get(b.memberNo)
      if (!acc) return { ok: false, reason: 'not_found' }
    }
    const s: AppState = { accounts: [acc], sessionId: acc.id, members: [], reminded: [], lastCheckIn: null }
    const r = reducer(s, { type: 'door/checkin', accountId: acc.id, now: t })
    const next = r.accounts[0]!
    if (next.visits.length !== acc.visits.length) await store.save(next)
    const ok = isActive(acc, t)
    return {
      ok,
      reason: ok ? 'ok' : isPaused(acc, t) ? 'paused' : 'expired',
      already: ok && next.visits.length === acc.visits.length,
      member: summary(next, t),
      visitNumber: next.visits.length,
    }
  })

  app.get('/admin/classes', { preHandler: admin }, async () => classes(now()))

  return app
}
