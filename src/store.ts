/**
 * Dónde se guardan los socios.
 * - PgStore: producción (DATABASE_URL, Postgres de Northflank). Tabla "accounts": una fila por socio,
 *   con el email aparte (único) y el resto en JSONB.
 * - MemoryStore: tests y desarrollo local sin base (opcional: lo guarda en un JSON).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import pg from 'pg'
import type { Account } from './domain/types.js'

export interface Store {
  get(id: string): Promise<Account | null>
  byEmail(email: string): Promise<Account | null>
  all(): Promise<Account[]>
  save(acc: Account): Promise<void>
  remove(id: string): Promise<void>
  /** próximo número de socio (1001, 1002…) */
  nextId(): Promise<string>
  close(): Promise<void>
}

export class MemoryStore implements Store {
  private map = new Map<string, Account>()
  constructor(private file?: string) {
    if (file) {
      try {
        for (const a of JSON.parse(readFileSync(file, 'utf8')) as Account[]) this.map.set(a.id, a)
      } catch {
        /* primera vez: no hay archivo */
      }
    }
  }
  private flush() {
    if (!this.file) return
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify([...this.map.values()]))
  }
  async get(id: string) {
    return structuredClone(this.map.get(id) ?? null)
  }
  async byEmail(email: string) {
    const e = email.toLowerCase()
    return structuredClone([...this.map.values()].find((a) => a.email === e) ?? null)
  }
  async all() {
    return structuredClone([...this.map.values()])
  }
  async save(acc: Account) {
    this.map.set(acc.id, structuredClone(acc))
    this.flush()
  }
  async remove(id: string) {
    this.map.delete(id)
    this.flush()
  }
  async nextId() {
    const max = Math.max(1000, ...[...this.map.keys()].map(Number).filter(Number.isFinite))
    return String(max + 1)
  }
  async close() {}
}

export class PgStore implements Store {
  private constructor(private pool: pg.Pool) {}

  static async connect(url: string) {
    // TLS: si la dirección lo pide (sslmode=…) o PGSSL=true. Se saca sslmode de la URL porque pg lo
    // interpretaría como "verificar el certificado" y el de la base gestionada es propio.
    const wantsTls = /[?&]sslmode=(require|verify-ca|verify-full|prefer)/.test(url) || process.env.PGSSL === 'true'
    const clean = url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '')
    const pool = new pg.Pool({ connectionString: clean, ssl: wantsTls ? { rejectUnauthorized: false } : undefined, max: 5 })
    await pool.query(`
      create table if not exists accounts (
        id    text primary key,
        email text not null unique,
        data  jsonb not null,
        updated_at timestamptz not null default now()
      );
      create sequence if not exists member_seq start 1001;
    `)
    // el contador sigue después del socio más alto que ya exista
    await pool.query(`select setval('member_seq', greatest((select coalesce(max(id::int), 1000) from accounts where id ~ '^[0-9]+$'), (select last_value from member_seq)))`)
    return new PgStore(pool)
  }
  private row(r: { data: Account } | undefined): Account | null {
    return r ? r.data : null
  }
  async get(id: string) {
    return this.row((await this.pool.query<{ data: Account }>('select data from accounts where id = $1', [id])).rows[0])
  }
  async byEmail(email: string) {
    return this.row((await this.pool.query<{ data: Account }>('select data from accounts where email = $1', [email.toLowerCase()])).rows[0])
  }
  async all() {
    return (await this.pool.query<{ data: Account }>('select data from accounts order by id')).rows.map((r) => r.data)
  }
  async save(acc: Account) {
    await this.pool.query(
      `insert into accounts (id, email, data) values ($1, $2, $3)
       on conflict (id) do update set email = excluded.email, data = excluded.data, updated_at = now()`,
      [acc.id, acc.email.toLowerCase(), acc],
    )
  }
  async remove(id: string) {
    await this.pool.query('delete from accounts where id = $1', [id])
  }
  async nextId() {
    // nunca repite: va después del contador y del socio más alto guardado
    const q = `select setval('member_seq', greatest(nextval('member_seq'), (select coalesce(max(id::int), 1000) from accounts where id ~ '^[0-9]+$') + 1)) as n`
    return String((await this.pool.query<{ n: string }>(q)).rows[0]!.n)
  }
  async close() {
    await this.pool.end()
  }
}
