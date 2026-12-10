import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { passToken } from '../src/domain/pass.js'
import { DAY, startOfDay } from '../src/domain/gym.js'
import { seed } from '../src/seed.js'
import { buildServer } from '../src/server.js'
import { MemoryStore } from '../src/store.js'

let t = new Date(2026, 11, 9, 19, 0).getTime()
const cfg = { jwtSecret: 'x'.repeat(40), admin: { email: 'admin@fierro.gym', password: 'clave-admin' }, origins: ['https://gym.test'], allowDemo: true, now: () => t }
let app: Awaited<ReturnType<typeof buildServer>>
let store: MemoryStore

beforeEach(async () => {
  t = new Date(2026, 11, 9, 19, 0).getTime()
  store = new MemoryStore()
  await seed(store, t)
  app = await buildServer(store, cfg)
})
afterEach(() => app.close())

const post = (url: string, body: unknown, token?: string) => app.inject({ method: 'POST', url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} })
const get = (url: string, token?: string) => app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} })
const memberToken = async (email = 'sofi@fierro.gym', password = 'fierro123') => (await post('/auth/login', { email, password })).json().token as string
const adminToken = async () => (await post('/admin/login', { email: 'admin@fierro.gym', password: 'clave-admin' })).json().token as string

describe('socios', () => {
  it('se registra, entra y no ve datos secretos', async () => {
    const r = await post('/auth/register', { name: 'Ana Paz', email: 'Ana@Mail.com', password: 'segura123', planId: 'gym', ref: 'sofi' })
    expect(r.statusCode).toBe(201)
    const { token, account } = r.json()
    expect(account.email).toBe('ana@mail.com')
    expect(account.salt).toBeUndefined()
    expect(account.passHash).toBeUndefined()
    expect(account.passKey).toBeTruthy()
    expect(account.referredBy).toBe('sofi')
    expect(Number(account.id)).toBeGreaterThan(1000)
    expect((await get('/me', token)).json().name).toBe('Ana')
    expect((await post('/auth/register', { name: 'Otra', email: 'ana@mail.com', password: 'segura123', planId: 'gym' })).statusCode).toBe(409)
    expect((await post('/auth/login', { email: 'ana@mail.com', password: 'mala-clave' })).statusCode).toBe(401)
  })

  it('el socio no puede usar rutas del admin ni mandar acciones peligrosas', async () => {
    const token = await memberToken()
    expect((await get('/admin/members', token)).statusCode).toBe(403)
    expect((await get('/admin/members')).statusCode).toBe(401)
    expect((await post('/me/actions', { action: { type: 'fee/approve', accountId: '1042', id: 'x' } }, token)).statusCode).toBe(400)
    // no puede meterse campos raros (ej. correrse el vencimiento)
    expect((await post('/me/actions', { action: { type: 'profile/update', patch: { dueAt: 99999999999999 } } }, token)).statusCode).toBe(400)
  })

  it('el monto lo pone el back y el comprobante queda pendiente hasta que el gym lo aprueba', async () => {
    const token = await memberToken()
    const before = (await get('/me', token)).json()
    const r = await post('/me/actions', { action: { type: 'fee/request', method: 'cash', code: 'FG-1' } }, token)
    const acc = r.json()
    expect(acc.payments[0].status).toBe('cash')
    expect(acc.payments[0].amount).toBe(37800) // 42000 - 10%
    expect(acc.dueAt).toBe(before.dueAt)

    const admin = await adminToken()
    const ok = await post(`/admin/members/1042/payments/${acc.payments[0].id}/approve`, {}, admin)
    expect(ok.statusCode).toBe(200)
    expect((await get('/me', token)).json().dueAt).toBeGreaterThan(before.dueAt)
  })

  it('reservar usa el cupo real', async () => {
    const token = await memberToken()
    const cls = (await get('/classes', token)).json() as { id: string; start: number; locked: boolean; taken: number; capacity: number }[]
    const c = cls.find((x) => x.start > t && !x.locked && x.taken < x.capacity)!
    const acc = (await post('/me/actions', { action: { type: 'class/book', id: c.id } }, token)).json()
    expect(acc.bookings).toContain(c.id)
    const admin = await adminToken()
    const ac = ((await get('/admin/classes', admin)).json() as { id: string; booked: { name: string }[] }[]).find((x) => x.id === c.id)!
    expect(ac.booked.map((b) => b.name)).toContain('Sofi')
    expect((await post('/me/actions', { action: { type: 'class/book', id: 'no-existe' } }, token)).statusCode).toBe(409)
  })
})

describe('admin', () => {
  it('login con credenciales del gym', async () => {
    expect((await post('/admin/login', { email: 'admin@fierro.gym', password: 'otra' })).statusCode).toBe(401)
    expect(await adminToken()).toBeTruthy()
  })

  it('resumen y lista de socios', async () => {
    const admin = await adminToken()
    const o = (await get('/admin/overview', admin)).json()
    expect(o.members).toBe(13)
    expect(o.pending).toBe(2)
    expect(o.inside).toBeGreaterThan(0)
    const list = (await get('/admin/members', admin)).json() as { id: string; status: string }[]
    expect(list.find((m) => m.id === '1009')!.status).toBe('paused')
    expect(list.find((m) => m.id === '1007')!.status).toBe('expired')
  })

  it('puerta: QR firmado entra, QR falso o viejo no', async () => {
    const admin = await adminToken()
    const key = (await store.get('1042'))!.passKey!
    const good = await post('/admin/checkin', { qr: `fierro://pase/${passToken('1042', key, t)}` }, admin)
    expect(good.json()).toMatchObject({ ok: true, reason: 'ok' })
    expect((await post('/admin/checkin', { qr: passToken('1042', 'clave-falsa', t) }, admin)).json()).toMatchObject({ ok: false, reason: 'invalid' })
    expect((await post('/admin/checkin', { qr: passToken('1042', key, t - 5 * 60e3) }, admin)).json()).toMatchObject({ ok: false, reason: 'invalid' })
    // a mano por número de socio, vencido
    expect((await post('/admin/checkin', { memberNo: '1007' }, admin)).json()).toMatchObject({ ok: false, reason: 'expired' })
    expect((await post('/admin/checkin', { memberNo: '1009' }, admin)).json()).toMatchObject({ ok: false, reason: 'paused' })
  })

  it('cobro en efectivo en el mostrador extiende la cuota', async () => {
    const admin = await adminToken()
    const r = (await post('/admin/members/1007/pay', { method: 'cash' }, admin)).json()
    expect(r.status).not.toBe('expired')
    expect(r.dueAt).toBeGreaterThan(startOfDay(t) + 20 * DAY)
  })

  it('CORS solo para las webs del gym', async () => {
    const ok = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'https://gym.test', 'access-control-request-method': 'GET' } })
    expect(ok.headers['access-control-allow-origin']).toBe('https://gym.test')
    const bad = await app.inject({ method: 'OPTIONS', url: '/health', headers: { origin: 'https://otro.com', 'access-control-request-method': 'GET' } })
    expect(bad.headers['access-control-allow-origin']).toBeUndefined()
  })
})
