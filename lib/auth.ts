import 'server-only';

import bcrypt from 'bcryptjs';
import Database from 'better-sqlite3';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { Pool } from 'pg';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cookies } from 'next/headers';
import { productPhotoLink, storageKeys, type SharedRowSnapshotKey } from '@/lib/storage';
import { mutateSharedRowWithStore, photoDigest, reconcileAmbiguousSnapshotWrite, SharedDashboardConflictError, SharedRowMutationError, withPhotoLinks, type SharedRowOperation } from '@/lib/shared-row-mutation';
import { accountRoleFromMetadata, isUserRole, metadataForRole, type AccountRole, type UserRole } from '@/lib/roles';
export { SharedDashboardConflictError } from '@/lib/shared-row-mutation';

export type AppUser = { id: string; email: string; name: string; role: UserRole };
export type Retailer = { id: string; email: string; name: string; phone: string; /** What they add to the retailer price, by product code. */ amounts: Record<string, number> };
export type Account = { id: string; email: string; name: string; role: AccountRole; createdBy?: string; phone?: string; active?: boolean };
export type StorageMode = 'supabase' | 'sqlite';
export const SESSION_COOKIE = 'ellextstore_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

type UserRow = AppUser & { password_hash: string; supabase_user_id: string | null; created_at: string };
type SessionRow = { id: string; email: string; name: string; role: UserRole; expires_at: number };

const globalForDb = globalThis as typeof globalThis & { ellextDb?: Database.Database; ellextExpensePool?: Pool; ellextExpenseSchema?: Promise<boolean>; ellextSharedDashboardSchema?: Promise<boolean> };
function db(): Database.Database {
  if (globalForDb.ellextDb) return globalForDb.ellextDb;
  // Vercel's deployed function bundle is read-only. Keep the SQLite fallback
  // in its writable temp area; local development continues to use ./data.
  const directory = process.env.ELLEXTSTORE_DB_DIR?.trim()
    || (process.env.VERCEL ? path.join(tmpdir(), 'ellextstore') : path.join(process.cwd(), 'data'));
  mkdirSync(directory, { recursive: true });
  const database = new Database(path.join(directory, 'ellextstore.sqlite'));
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('super_admin','admin')),
      password_hash TEXT NOT NULL, supabase_user_id TEXT UNIQUE, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS currency_rows (id TEXT PRIMARY KEY, row_date TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Ring', usd REAL NOT NULL CHECK(usd >= 0), product_count INTEGER NOT NULL CHECK(product_count >= 0), active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS product_increases (source_id TEXT PRIMARY KEY REFERENCES currency_rows(id) ON DELETE CASCADE, selling_price_inr REAL NOT NULL CHECK(selling_price_inr >= 0), locked INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS selling_entries (source_id TEXT PRIMARY KEY REFERENCES currency_rows(id) ON DELETE CASCADE, sold_count INTEGER NOT NULL DEFAULT 0 CHECK(sold_count >= 0), unit_expense REAL NOT NULL DEFAULT 0 CHECK(unit_expense >= 0), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS company_expenses (id TEXT PRIMARY KEY, amount_inr REAL NOT NULL CHECK(amount_inr > 0), category TEXT NOT NULL DEFAULT 'Other', note TEXT NOT NULL, expense_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS product_requests (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted','Under review','Fulfilled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS member_invitations (email TEXT PRIMARY KEY COLLATE NOCASE, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Accepted','Expired')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS product_categories (name TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS company_expenses (id TEXT PRIMARY KEY, amount_inr REAL NOT NULL CHECK(amount_inr > 0), note TEXT NOT NULL, expense_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS expense_ledger (id TEXT PRIMARY KEY, amount_inr REAL NOT NULL CHECK(amount_inr > 0), category TEXT NOT NULL DEFAULT 'Other', note TEXT NOT NULL, expense_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS dashboard_snapshots (user_id TEXT NOT NULL, storage_key TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,storage_key));
    CREATE TABLE IF NOT EXISTS dashboard_shared_state (storage_key TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `);
  if (!database.prepare('PRAGMA table_info(currency_rows)').all().some(column => (column as { name?: string }).name === 'category')) {
    database.exec("ALTER TABLE currency_rows ADD COLUMN category TEXT NOT NULL DEFAULT 'Ring'");
  }
  if (!database.prepare('PRAGMA table_info(selling_entries)').all().some(column => (column as { name?: string }).name === 'unit_expense')) {
    database.exec('ALTER TABLE selling_entries ADD COLUMN unit_expense REAL NOT NULL DEFAULT 0');
  }
  if (!database.prepare('PRAGMA table_info(expense_ledger)').all().some(column => (column as { name?: string }).name === 'created_by')) {
    database.exec("ALTER TABLE expense_ledger ADD COLUMN created_by TEXT NOT NULL DEFAULT ''");
  }
  globalForDb.ellextDb = database;
  return database;
}

function supabaseUrl() { return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || ''; }
function anonKey() { return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || ''; }
function adminKey() { return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ''; }
const supabaseFetch: typeof fetch = (input, init = {}) => fetch(input, {
  ...init,
  // Next.js would otherwise keep old answers: a switched-off retailer's shop would stay open.
  cache: 'no-store',
  // A cold Supabase Data API request measured 7.46s; warm reads are ~2.4–2.7s.
  // Keep a bounded margin for cold starts without allowing an unbounded wait.
  signal: init.signal ?? AbortSignal.timeout(8000),
});
// retry is off: the library repeats a timed-out read 3 more times, which turned the 8 s limit into 39 s.
export function getSupabase(): SupabaseClient | null {
  if (!supabaseUrl() || !anonKey()) return null;
  return createClient(supabaseUrl(), anonKey(), { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: supabaseFetch }, db: { retry: false } });
}
export function getSupabaseAdmin(): SupabaseClient | null {
  if (!supabaseUrl() || !adminKey()) return null;
  return createClient(supabaseUrl(), adminKey(), { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: supabaseFetch }, db: { retry: false } });
}

export function isSupabaseConfigured() { return Boolean(supabaseUrl() && anonKey() && adminKey()); }
export async function getStorageMode(): Promise<StorageMode> {
  if (!isSupabaseConfigured()) return 'sqlite';
  try {
    const response = await fetch(`${supabaseUrl().replace(/\/$/, '')}/auth/v1/health`, {
      headers: { apikey: anonKey() }, cache: 'no-store', signal: AbortSignal.timeout(1800),
    });
    return response.ok ? 'supabase' : 'sqlite';
  } catch { return 'sqlite'; }
}
async function getCompanyDataStorageMode(): Promise<StorageMode> {
  // Supabase is authoritative whenever configured. Avoid an extra REST health
  // request on every read; attempt the actual database operation directly.
  if (isSupabaseConfigured()) return 'supabase';
  if (process.env.VERCEL) throw new Error('Supabase shared storage is not configured for this deployment.');
  return 'sqlite';
}
/** A retailer's name and phone are in app_metadata, which only the server can change; a signed-in account can edit its own user_metadata. */
const retailerFrom = (user: User): Retailer => ({ id: user.id, email: user.email || '', name: String(user.app_metadata.name ?? ''), phone: String(user.app_metadata.phone ?? ''), amounts: (user.app_metadata.amounts ?? {}) as Record<string, number> });
const accountDetails = ({ amounts: _amounts, ...details }: Retailer) => details;
/** Changes with every password change. A cookie with an older one is refused, which signs out every other device. */
const passwordStamp = (user: User) => user.app_metadata.password_changed_at as number | undefined;
const isActiveRetailer = (user: User) => user.app_metadata?.role === 'retailer' && user.app_metadata.disabled !== true;

async function listSupabaseUsers(): Promise<Account[]> {
  const client = getSupabaseAdmin();
  if (!client) return [];
  const users: Array<Account & { createdAt: string }> = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    users.push(...data.users.flatMap((user) => {
      const role = accountRoleFromMetadata(user.app_metadata);
      if (!role) return [];
      const createdBy = typeof user.app_metadata.created_by === 'string' ? user.app_metadata.created_by : undefined;
      const account = role === 'retailer' ? { ...accountDetails(retailerFrom(user)), active: isActiveRetailer(user) } : { id: user.id, email: user.email || '', name: user.user_metadata?.name || user.email || 'User' };
      return [{ ...account, role, createdBy, createdAt: user.created_at }];
    }));
    if (data.users.length < 1000) return users.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(({ createdAt: _createdAt, ...account }) => account);
  }
}
export async function hasSuperAdmin() {
  if (getSupabaseAdmin()) return (await listSupabaseUsers()).some((user) => user.role === 'super_admin');
  return Boolean(db().prepare("SELECT 1 FROM users WHERE role='super_admin' LIMIT 1").get());
}
/** Every account, retailers included, newest first. */
export async function listAccounts(): Promise<Account[]> {
  if (getSupabaseAdmin()) return listSupabaseUsers();
  return db().prepare('SELECT id,email,name,role FROM users ORDER BY created_at DESC').all() as AppUser[];
}

async function createRemoteUser<Role extends AccountRole>(email: string, password: string, name: string, role: Role, details: Record<string, string> = {}) {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { ...metadataForRole(role), ...details }, user_metadata: { name },
  });
  if (error) throw new Error(error.message);
  return { id: data.user.id, email: data.user.email || email, name, role };
}

function insertUser(email: string, name: string, role: UserRole, password: string, supabaseUserId: string | null): AppUser {
  const user: AppUser = { id: randomUUID(), email: email.trim().toLowerCase(), name: name.trim(), role };
  db().prepare(`INSERT INTO users(id,email,name,role,password_hash,supabase_user_id,created_at)
    VALUES(@id,@email,@name,@role,@passwordHash,@supabaseUserId,@createdAt)`).run({
    ...user, passwordHash: bcrypt.hashSync(password, 12), supabaseUserId, createdAt: new Date().toISOString(),
  });
  return user;
}

export async function createFirstSuperAdmin(email: string, name: string, password: string) {
  // On a public site the first visitor could claim this account. Every Vercel deployment, preview or live, is a production build.
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') throw new Error('First-time setup is turned off on this site. Create the Super Admin from the development computer.');
  if (await hasSuperAdmin()) throw new Error('Super Admin setup is already complete. Sign in instead.');
  const remoteUser = await createRemoteUser(email, password, name, 'super_admin');
  if (remoteUser) return remoteUser;
  if (process.env.VERCEL) throw new Error('Configure Supabase before creating dashboard accounts on Vercel.');
  return insertUser(email, name, 'super_admin', password, null);
}

const createdBy = (actor: AppUser) => ({ created_by: actor.name, created_by_id: actor.id });

export async function createAdmin(email: string, name: string, password: string, role: UserRole, actor: AppUser) {
  const remoteUser = await createRemoteUser(email, password, name, role, createdBy(actor));
  if (remoteUser) return remoteUser;
  if (process.env.VERCEL) throw new Error('Configure Supabase before creating dashboard accounts on Vercel.');
  // shortcut: the local test database has no Gateway Admin role; add it there if you ever need one without Supabase.
  if (role === 'gateway_admin') throw new Error('Connect Supabase before creating a Gateway Admin.');
  return insertUser(email, name, role, password, null);
}

export async function createRetailer(email: string, name: string, phone: string, password: string, actor: AppUser) {
  const retailer = await createRemoteUser(email, password, name, 'retailer', { name, phone, ...createdBy(actor) });
  if (!retailer) throw new Error('Connect Supabase before creating a retailer account.');
  return { ...retailer, phone };
}

/** Any retailer, switched on or not. Null when the account is missing or is not a retailer. */
export async function getRetailer(id: string): Promise<(Retailer & { active: boolean; passwordStamp?: number }) | null> {
  const admin = getSupabaseAdmin()?.auth.admin;
  if (!admin) return null;
  const { data, error } = await admin.getUserById(id);
  if (error && error.status !== 404) throw new Error('The account could not be checked.');
  return data.user?.app_metadata?.role === 'retailer' ? { ...retailerFrom(data.user), active: isActiveRetailer(data.user), passwordStamp: passwordStamp(data.user) } : null;
}

// shortcut: amounts are kept on the account, and two saves at the same moment keep only the last. Move them to a table for hundreds of products.
export async function setRetailerAmount(id: string, code: string, amountInr: number) {
  const admin = getSupabaseAdmin()?.auth.admin;
  const retailer = await getRetailer(id);
  if (!admin || !retailer) throw new Error('The retailer was not found.');
  const { error } = await admin.updateUserById(id, { app_metadata: { amounts: { ...retailer.amounts, [code]: amountInr } } });
  if (error) throw new Error(error.message);
}

/** False when the account is missing or is not a retailer, so this can never switch off a staff account. */
export async function setRetailerActive(id: string, active: boolean) {
  const admin = getSupabaseAdmin()?.auth.admin;
  if (!admin) throw new Error('Supabase is not configured.');
  const { data, error } = await admin.getUserById(id);
  if (error && error.status !== 404) throw new Error(error.message);
  if (data.user?.app_metadata?.role !== 'retailer') return false;
  const { error: saveError } = await admin.updateUserById(id, { app_metadata: { disabled: !active } });
  if (saveError) throw new Error(saveError.message);
  return true;
}

/** Returns why it was refused, or null once changed. This device stays signed in and every other one is signed out. */
export async function changeRetailerPassword(retailer: Retailer, current: string, next: string): Promise<string | null> {
  const admin = getSupabaseAdmin()?.auth.admin;
  const remote = getSupabase();
  if (!admin || !remote) throw new Error('Supabase is not configured.');
  const { data, error } = await remote.auth.signInWithPassword({ email: retailer.email, password: current });
  if (error?.code === 'invalid_credentials') return 'Your current password is not correct.';
  if (error?.status === 429) return 'Too many tries. Wait a few minutes and try again.';
  if (error || data.user?.id !== retailer.id) throw new Error(error?.message || 'The account could not be checked.');
  const stamp = Date.now();
  const { error: saveError } = await admin.updateUserById(retailer.id, { password: next, app_metadata: { password_changed_at: stamp } });
  if (saveError?.code === 'weak_password') return 'This password is too easy to guess. Choose a different one.';
  if (saveError) throw new Error(saveError.message);
  setSignedSession({ ...accountDetails(retailer), role: 'retailer' }, stamp);
  return null;
}

export function generateTemporaryPassword() { return `${randomBytes(12).toString('base64url')}A9!`; }

export async function signIn(email: string, password: string): Promise<{ user: AppUser | Account; mode: StorageMode }> {
  const normalizedEmail = email.trim().toLowerCase();
  const remote = getSupabase();
  if (remote) {
    try {
      const { data, error } = await remote.auth.signInWithPassword({ email: normalizedEmail, password });
      if (!error && data.user && data.session) {
        const role = accountRoleFromMetadata(data.user.app_metadata);
        if (role === 'retailer') {
          if (!isActiveRetailer(data.user)) throw new Error('This retailer account is switched off. Contact EllextStore.');
          const retailer = { ...accountDetails(retailerFrom(data.user)), role };
          setSignedSession(retailer, passwordStamp(data.user));
          return { user: retailer, mode: 'supabase' };
        }
        if (!role) throw new Error('This account does not have dashboard access. Ask the Super Admin to create an Admin account.');
        const user: AppUser = { id: data.user.id, email: data.user.email || normalizedEmail, name: data.user.user_metadata?.name || data.user.email || normalizedEmail, role };
        setSignedSession(user);
        return { user, mode: 'supabase' };
      }
      if (process.env.VERCEL) throw new Error(error?.message || 'Unable to sign in.');
    } catch (error) {
      if (process.env.VERCEL) throw error;
    }
  }
  const row = db().prepare('SELECT * FROM users WHERE email=?').get(normalizedEmail) as UserRow | undefined;
  if (!row || !bcrypt.compareSync(password, row.password_hash)) throw new Error('Email or password is incorrect.');
  const rawToken = randomBytes(32).toString('base64url');
  db().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db().prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(hashToken(rawToken), row.id, Date.now() + SESSION_MAX_AGE * 1000, new Date().toISOString());
  cookies().set(SESSION_COOKIE, rawToken, sessionCookieOptions());
  return { user: { id: row.id, email: row.email, name: row.name, role: row.role }, mode: 'sqlite' };
}

function hashToken(value: string) { return createHash('sha256').update(value).digest('hex'); }
function sessionCookieOptions() { return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: SESSION_MAX_AGE }; }
function sessionSigningKey() { return process.env.ELLEXTSTORE_SESSION_SECRET || adminKey(); }
function signedSession(payload: string) { return createHmac('sha256', sessionSigningKey()).update(payload).digest('base64url'); }
function setSignedSession(user: AppUser | Account, stamp?: number) {
  const payload = Buffer.from(JSON.stringify({ ...user, passwordStamp: stamp, exp: Date.now() + SESSION_MAX_AGE * 1000 })).toString('base64url');
  cookies().set(SESSION_COOKIE, `v1.${payload}.${signedSession(payload)}`, sessionCookieOptions());
}
/** The account in a correctly signed cookie that has not expired. */
function readSignedSession(token: string): (Account & { passwordStamp?: number }) | null {
  const [, payload, signature] = token.split('.');
  if (!payload || !signature || !sessionSigningKey()) return null;
  const expected = Buffer.from(signedSession(payload));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Account & { exp?: number; passwordStamp?: number };
    return session.exp && session.exp > Date.now() ? session : null;
  } catch { return null; }
}

/** The signed-in retailer, looked up on every request so switching one off works at once. Staff are never returned. */
export async function getCurrentRetailer(): Promise<Retailer | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const session = token?.startsWith('v1.') ? readSignedSession(token) : null;
  const found = session?.role === 'retailer' ? await getRetailer(session.id) : null;
  if (!found?.active || found.passwordStamp !== session?.passwordStamp) return null;
  const { active: _active, passwordStamp: _stamp, ...retailer } = found;
  return retailer;
}

/** The signed-in staff member. A retailer is never returned, so staff pages and APIs refuse one. */
export async function getCurrentUser(): Promise<AppUser | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  if (token.startsWith('v1.')) {
    const session = readSignedSession(token);
    return session && isUserRole(session.role) ? { id: session.id, email: session.email, name: session.name, role: session.role } : null;
  }
  const row = db().prepare(`SELECT u.id,u.email,u.name,u.role,s.expires_at FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(hashToken(token)) as SessionRow | undefined;
  if (!row || row.expires_at <= Date.now()) {
    if (row) db().prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}
export function clearSession(token: string | undefined) {
  if (token && !token.startsWith('v1.')) db().prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
  cookies().delete(SESSION_COOKIE);
}
export function getAuthDataStore() { return db(); }

async function ensureSharedDashboardTable(pool: Pool): Promise<boolean> {
  if (!globalForDb.ellextSharedDashboardSchema) {
    globalForDb.ellextSharedDashboardSchema = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS public.dashboard_shared_state (
        storage_key text PRIMARY KEY CHECK (storage_key IN (
          'ellextstore:v1:currency-rows', 'ellextstore:v1:currency-rate',
          'ellextstore:v1:product-increases', 'ellextstore:v1:selling-entries',
          'ellextstore:v1:product-categories'
        )),
        payload jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
      await pool.query('ALTER TABLE public.dashboard_shared_state ENABLE ROW LEVEL SECURITY');
      await pool.query('REVOKE ALL ON public.dashboard_shared_state FROM anon, authenticated');
      await pool.query('GRANT ALL ON public.dashboard_shared_state TO service_role');
      await pool.query("NOTIFY pgrst, 'reload schema'");
      return true;
    })().catch(() => false);
  }
  const ready = await globalForDb.ellextSharedDashboardSchema;
  if (!ready) globalForDb.ellextSharedDashboardSchema = undefined;
  return ready;
}

type SharedDashboardSnapshot = { value: unknown | null; revision: string | null; storageMode: StorageMode };

function readLocalSharedDashboardValue(storageKey: string): { value: unknown; revision: string } | null {
  const record = db().prepare('SELECT payload,updated_at FROM dashboard_shared_state WHERE storage_key=?').get(storageKey) as { payload: string; updated_at: string } | undefined;
  if (!record) return null;
  try { return { value: JSON.parse(record.payload) as unknown, revision: record.updated_at }; }
  catch { return null; }
}

function sharedDashboardApiError(action: string, error: { message: string; code?: string }): Error {
  if (error.code === 'PGRST205' || /could not find the table.*dashboard_shared_state|dashboard_shared_state.*schema cache/i.test(error.message)) {
    return new Error(`Supabase is missing public.dashboard_shared_state. Automatic table creation needs a working SUPABASE_DB_URL; otherwise apply supabase/migrations/001_dashboard_schema.sql in the Supabase SQL Editor and refresh the API schema cache.`);
  }
  return new Error(`Unable to ${action} shared dashboard data: ${error.message}`);
}

function isAmbiguousTransportFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'TimeoutError' || error.name === 'AbortError'
    || /fetch failed|network|timed? out|aborted|connection terminated/i.test(error.message);
}

export type SupabaseDiagnostics = {
  auth: 'connected' | 'failed' | 'not_configured';
  restApi: 'connected' | 'failed' | 'not_configured';
  database: 'connected' | 'failed' | 'not_configured';
  schema: 'ready' | 'missing' | 'unavailable' | 'not_configured';
  sharedTable: 'available' | 'missing' | 'unavailable' | 'not_configured';
  permissions: 'valid' | 'failed' | 'unknown' | 'not_configured';
  error?: string;
};

function safeConnectionError(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const candidate = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof candidate.code === 'string' && /^[A-Z0-9_]+$/.test(candidate.code)) return candidate.code;
    current = candidate.cause;
  }
  return 'Connection failed';
}

export async function getSupabaseDiagnostics(): Promise<SupabaseDiagnostics> {
  if (!isSupabaseConfigured()) return {
    auth: 'not_configured', restApi: 'not_configured', database: 'not_configured',
    schema: 'not_configured', sharedTable: 'not_configured', permissions: 'not_configured',
    error: 'Supabase URL, public key, or server service role key is not configured.',
  };

  const root = supabaseUrl().replace(/\/$/, '');
  const result: SupabaseDiagnostics = {
    auth: 'failed', restApi: 'failed', database: 'not_configured',
    schema: 'unavailable', sharedTable: 'unavailable', permissions: 'unknown',
  };
  const authRequest = fetch(`${root}/auth/v1/health`, {
    headers: { apikey: anonKey() }, cache: 'no-store', signal: AbortSignal.timeout(2500),
  }).then(response => { result.auth = response.ok ? 'connected' : 'failed'; })
    .catch(error => { result.auth = 'failed'; result.error ||= `Auth: ${safeConnectionError(error)}`; });
  const restRequest = fetch(`${root}/rest/v1/`, {
    headers: { apikey: adminKey(), Authorization: `Bearer ${adminKey()}` },
    cache: 'no-store', signal: AbortSignal.timeout(2500),
  }).then(response => { result.restApi = response.ok ? 'connected' : 'failed'; })
    .catch(error => { result.restApi = 'failed'; result.error ||= `REST API: ${safeConnectionError(error)}`; });
  const databaseRequest = (async () => {
    try {
      const pool = expensePool();
      if (!pool) return;
      const connection = await pool.query('SELECT 1 AS connected');
      if (connection.rows[0]?.connected === 1) result.database = 'connected';
      const inspection = await pool.query(`SELECT to_regclass('public.dashboard_shared_state') AS table_name`);
      if (!inspection.rows[0]?.table_name) {
        result.schema = 'missing'; result.sharedTable = 'missing'; result.permissions = 'unknown';
      } else {
        result.schema = 'ready';
        const access = await pool.query(`SELECT
          has_table_privilege('service_role', 'public.dashboard_shared_state', 'SELECT')
          AND has_table_privilege('service_role', 'public.dashboard_shared_state', 'INSERT')
          AND has_table_privilege('service_role', 'public.dashboard_shared_state', 'UPDATE')
          AND has_table_privilege('service_role', 'public.dashboard_shared_state', 'DELETE') AS allowed`);
        result.permissions = access.rows[0]?.allowed ? 'valid' : 'failed';
        if (result.permissions === 'valid') result.sharedTable = 'available';
      }
    } catch (error) {
      result.database = 'failed'; result.error ||= `PostgreSQL: ${safeConnectionError(error)}`;
    }
  })();
  await Promise.all([authRequest, restRequest, databaseRequest]);

  // Check PostgREST independently: the service-role grant is what the server
  // routes use, while anonymous/authenticated browser roles remain revoked.
  const client = getSupabaseAdmin();
  if (!client) result.permissions = 'unknown';
  else {
    const { error } = await client.from('dashboard_shared_state').select('storage_key').limit(0);
    if (!error) {
      if (result.schema === 'unavailable') result.schema = 'ready';
      result.sharedTable = 'available';
      if (result.permissions === 'unknown') result.permissions = 'valid';
    } else if (error.code === 'PGRST205' || /could not find the table.*dashboard_shared_state|dashboard_shared_state.*schema cache/i.test(error.message)) {
      result.schema = 'missing'; result.sharedTable = 'missing';
      result.error ||= 'Supabase does not expose public.dashboard_shared_state to PostgREST. Apply the dashboard schema migration and reload the API schema cache.';
    } else if (error.code === '42501' || /permission denied|not allowed/i.test(error.message)) {
      result.schema = 'ready'; result.sharedTable = 'unavailable'; result.permissions = 'failed';
      result.error ||= 'The service role cannot read public.dashboard_shared_state. Check the migration grants.';
    } else if (result.error === undefined) {
      result.error = `PostgREST table check: ${error.code || 'request failed'}`;
    }
  }
  return result;
}

export async function checkSharedDashboardTable(): Promise<{ ready: boolean; error?: string }> {
  const diagnostics = await getSupabaseDiagnostics();
  if (diagnostics.sharedTable === 'available' && diagnostics.permissions === 'valid') return { ready: true };
  if (diagnostics.error) return { ready: false, error: diagnostics.error };
  return { ready: false, error: 'Supabase shared dashboard table is unavailable or its permissions could not be verified.' };
}

export async function readSharedDashboardValues(requestKeys: string[], requestId?: string): Promise<Record<string, SharedDashboardSnapshot>> {
  const storageMode = await getCompanyDataStorageMode();
  if (storageMode === 'supabase') {
    const client = getSupabaseAdmin();
    if (!client) throw new Error('Supabase service key is not configured.');
    const startedAt = performance.now();
    try {
      const { data, error } = await client.from('dashboard_shared_state').select('storage_key,payload,updated_at').in('storage_key', requestKeys).limit(requestKeys.length);
      if (error) throw sharedDashboardApiError('load', error);
      const records = new Map((data ?? []).map(row => [row.storage_key, row]));
      const snapshots = Object.fromEntries(requestKeys.map(key => {
        const row = records.get(key);
        return [key, { value: row?.payload ?? null, revision: row?.updated_at ?? null, storageMode }];
      }));
      const snapshotsMetrics = (data ?? []).map(row => ({ key: row.storage_key, snapshotBytes: Buffer.byteLength(JSON.stringify(row.payload)), recordCount: Array.isArray(row.payload) ? row.payload.length : null }));
      console.info(JSON.stringify({ event: 'shared_dashboard_query', requestId: requestId ?? null, provider: 'supabase-rest', durationMs: Math.round(performance.now() - startedAt), status: 'ok', keyCount: requestKeys.length, snapshotsMetrics }));
      return snapshots;
    } catch (error) {
      const category = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : error instanceof Error && 'code' in error && (error as Error & {code?:string}).code === 'ENOTFOUND' ? 'dns' : 'request_failed';
      console.error(JSON.stringify({ event: 'shared_dashboard_query', requestId: requestId ?? null, provider: 'supabase-rest', durationMs: Math.round(performance.now() - startedAt), status: 'error', category, keyCount: requestKeys.length }));
      throw error;
    }
  }
  return Object.fromEntries(requestKeys.map(key => {
    const local = readLocalSharedDashboardValue(key);
    return [key, { value: local?.value ?? null, revision: local?.revision ?? null, storageMode }];
  }));
}

export async function readSharedDashboardValue(storageKey: string, requestId?: string): Promise<SharedDashboardSnapshot> {
  return (await readSharedDashboardValues([storageKey], requestId))[storageKey];
}

// A busy database was measured taking 3-5 s for product reads that normally take under 0.1 s; the pool's 4 s limit is too short for that.
function readProducts(pool: Pool, text: string, values: string[]) {
  const query = { text, values, query_timeout: 8000 };
  return pool.query(query);
}

/** One read for the public shop. It has no fallback: the Data API could only answer with the full staff data. */
export async function queryShopProducts<Row>(text: string): Promise<Row[]> {
  const pool = await getCompanyDataStorageMode() === 'supabase' ? expensePool() : null;
  if (!pool) throw new Error('The shop needs SUPABASE_DB_URL.');
  return (await readProducts(pool, text, [])).rows as Row[];
}

function linkPhotos(snapshots: Record<string, SharedDashboardSnapshot>): Record<string, SharedDashboardSnapshot> {
  const products = snapshots[storageKeys.currencyRows];
  return products ? { ...snapshots, [storageKeys.currencyRows]: { ...products, value: withPhotoLinks(products.value) } } : snapshots;
}

/**
 * Shared data for the browser, with each stored photo replaced by its link.
 * With photos the product list passes Vercel's 4.5 MB response limit, so Postgres
 * swaps them before sending. Saves must keep using readSharedDashboardValue.
 */
export async function readSharedDashboardForBrowser(requestKeys: string[], requestId?: string): Promise<Record<string, SharedDashboardSnapshot>> {
  const storageMode = await getCompanyDataStorageMode();
  const pool = storageMode === 'supabase' && requestKeys.includes(storageKeys.currencyRows) ? expensePool() : null;
  if (!pool) return linkPhotos(await readSharedDashboardValues(requestKeys, requestId));
  const readProductList = async (): Promise<Record<string, SharedDashboardSnapshot>> => {
    const startedAt = performance.now();
    try {
      // to_jsonb writes the time exactly as the Data API does, so revisions stay comparable.
      const { rows: [row] } = await readProducts(pool, `
        SELECT to_jsonb(updated_at) #>> '{}' AS revision, (
          SELECT COALESCE(jsonb_agg(CASE WHEN item->>'image' LIKE 'data:%'
            THEN jsonb_set(item, '{image}', to_jsonb($2::text || encode(sha256(convert_to(item->>'image', 'UTF8')), 'hex')))
            ELSE item END ORDER BY position), '[]'::jsonb)
          FROM jsonb_array_elements(payload) WITH ORDINALITY AS list(item, position)
        ) AS payload
        FROM public.dashboard_shared_state WHERE storage_key = $1`, [storageKeys.currencyRows, productPhotoLink]);
      console.info(JSON.stringify({ event: 'shared_dashboard_products_query', requestId: requestId ?? null, provider: 'supabase-postgres', status: 'ok', durationMs: Math.round(performance.now() - startedAt) }));
      return { [storageKeys.currencyRows]: { value: row?.payload ?? null, revision: row?.revision ?? null, storageMode } };
    } catch (error) {
      console.warn(JSON.stringify({ event: 'shared_dashboard_products_query', requestId: requestId ?? null, provider: 'supabase-postgres', status: 'error', category: safeConnectionError(error), durationMs: Math.round(performance.now() - startedAt) }));
      return linkPhotos(await readSharedDashboardValues([storageKeys.currencyRows], requestId));
    }
  };
  const otherKeys = requestKeys.filter(key => key !== storageKeys.currencyRows);
  const [products, others] = await Promise.all([readProductList(), otherKeys.length ? readSharedDashboardValues(otherKeys, requestId) : {}]);
  return { ...others, ...products };
}

let photoQueue: Promise<unknown> = Promise.resolve();
let fallbackPhotos = new Map<string, string>();
let photosPausedUntil = 0;

/** One stored photo by its SHA-256. Photos wait their turn, so a page of them cannot use up the two database connections. */
export function readSharedProductPhoto(digest: string): Promise<string | null> {
  const read = photoQueue.then(async () => {
    const kept = fallbackPhotos.get(digest);
    if (kept) return kept;
    if (Date.now() < photosPausedUntil) throw new Error('Product photos are unavailable for a moment.');
    const pool = await getCompanyDataStorageMode() === 'supabase' ? expensePool() : null;
    try {
      if (pool) {
        const { rows } = await readProducts(pool, `SELECT item->>'image' AS image
          FROM public.dashboard_shared_state, jsonb_array_elements(payload) AS item
          WHERE storage_key = $1 AND item->>'image' LIKE 'data:%' AND encode(sha256(convert_to(item->>'image', 'UTF8')), 'hex') = $2 LIMIT 1`, [storageKeys.currencyRows, digest]);
        return (rows[0]?.image as string | undefined) ?? null;
      }
      // Only for setups without Postgres: the whole list is far too large to be a fallback for one failed photo.
      const { value } = await readSharedDashboardValue(storageKeys.currencyRows);
      fallbackPhotos = new Map((Array.isArray(value) ? value : []).filter(row => typeof row?.image === 'string' && row.image.startsWith('data:')).map(row => [photoDigest(row.image), row.image]));
      return fallbackPhotos.get(digest) ?? null;
    } catch (error) {
      // Waiting photos must not each repeat a slow failure while the database is down.
      photosPausedUntil = Date.now() + 30_000;
      console.warn(JSON.stringify({ event: 'shared_dashboard_photo_query', provider: pool ? 'supabase-postgres' : 'full-list', status: 'error', category: safeConnectionError(error) }));
      throw error;
    }
  });
  photoQueue = read.catch(() => {});
  return read;
}

/**
 * Read the compact dashboard summary directly from Postgres. The currency
 * snapshot can contain multi-megabyte base64 images; the dashboard charts and
 * logs only need product metadata, so omit those fields from this response.
 * This is read-only and intentionally does not replace or cache the snapshots.
 */
export async function readSharedDashboardOverview(requestId?: string): Promise<Record<string, SharedDashboardSnapshot>> {
  const storageMode = await getCompanyDataStorageMode();
  if (storageMode !== 'supabase') throw new Error('Supabase shared storage is not configured.');
  const pool = expensePool();
  if (!pool) {
    const startedAt = performance.now();
    const snapshots = await readSharedDashboardValues([storageKeys.currencyRows, storageKeys.productIncreases, storageKeys.sellingEntries], requestId);
    console.info(JSON.stringify({ event: 'shared_dashboard_overview_query', requestId: requestId ?? null, provider: 'supabase-rest-fallback', status: 'ok', reason: 'postgres_not_configured', durationMs: Math.round(performance.now() - startedAt) }));
    return linkPhotos(snapshots);
  }

  const startedAt = performance.now();
  let rows: Array<{ storage_key: string; payload: unknown; updated_at: Date | string; stored_jsonb_bytes: number; record_count: number | null }>;
  try {
    const result = await pool.query(`
      SELECT storage_key,
        pg_column_size(payload) AS stored_jsonb_bytes,
        CASE WHEN jsonb_typeof(payload) = 'array' THEN jsonb_array_length(payload) ELSE NULL END AS record_count,
        CASE WHEN storage_key = 'ellextstore:v1:currency-rows' THEN (
          SELECT COALESCE(jsonb_agg(item - 'image'), '[]'::jsonb)
          FROM jsonb_array_elements(payload) AS item
        ) ELSE payload END AS payload,
        updated_at
      FROM public.dashboard_shared_state
      WHERE storage_key IN (
        'ellextstore:v1:currency-rows',
        'ellextstore:v1:product-increases',
        'ellextstore:v1:selling-entries'
      )`);
    rows = result.rows;
  } catch (postgresError) {
    console.warn(JSON.stringify({ event: 'shared_dashboard_overview_query', requestId: requestId ?? null, provider: 'supabase-postgres', status: 'error', category: safeConnectionError(postgresError), durationMs: Math.round(performance.now() - startedAt) }));
    // The Data API remains a valid shared-data path when the pooler is
    // temporarily unreachable. It may transfer image blobs, but avoids
    // incorrectly showing browser-only data while Supabase REST is available.
    try {
      const snapshots = await readSharedDashboardValues([storageKeys.currencyRows, storageKeys.productIncreases, storageKeys.sellingEntries], requestId);
      console.info(JSON.stringify({ event: 'shared_dashboard_overview_query', requestId: requestId ?? null, provider: 'supabase-rest-fallback', status: 'ok', durationMs: Math.round(performance.now() - startedAt) }));
      return linkPhotos(snapshots);
    } catch (restError) {
      console.error(JSON.stringify({ event: 'shared_dashboard_overview_query', requestId: requestId ?? null, provider: 'supabase-rest-fallback', status: 'error', category: safeConnectionError(restError), durationMs: Math.round(performance.now() - startedAt) }));
      throw new Error(`Supabase PostgreSQL connection failed (${safeConnectionError(postgresError)}), and the Supabase REST fallback failed (${safeConnectionError(restError)}).`);
    }
  }
  const records = new Map(rows.map((row) => [row.storage_key, row]));
  const keys = [storageKeys.currencyRows, storageKeys.productIncreases, storageKeys.sellingEntries];
  const snapshots = Object.fromEntries(keys.map(key => {
    const row = records.get(key);
    return [key, { value: row?.payload ?? null, revision: row?.updated_at ? new Date(row.updated_at).toISOString() : null, storageMode }];
  }));
  const bytes = Buffer.byteLength(JSON.stringify(snapshots));
  console.info(JSON.stringify({ event: 'shared_dashboard_overview_query', requestId: requestId ?? null, provider: 'supabase-postgres', durationMs: Math.round(performance.now() - startedAt), jsonbProjection: 'currency-images-omitted', responseBytes: bytes, snapshotMetrics: rows.map(row => ({ key: row.storage_key, storedJsonbBytes: row.stored_jsonb_bytes, recordCount: row.record_count })), status: 'ok' }));
  return snapshots;
}

export async function writeSharedDashboardValue(storageKey: string, payload: unknown, expectedRevision: string | null, requestId?: string): Promise<{ storageMode: StorageMode; revision: string }> {
  const serialized = JSON.stringify(payload);
  const storageMode = await getCompanyDataStorageMode();
  const revision = new Date().toISOString();
  const startedAt = performance.now();
  const operation = expectedRevision === null ? 'insert' : 'conditional_update';
  if (storageMode === 'supabase') {
    const client = getSupabaseAdmin();
    if (!client) throw new Error('Supabase service key is not configured.');
    try {
      const query = expectedRevision === null
        ? client.from('dashboard_shared_state').insert({ storage_key: storageKey, payload, updated_at: revision }).select('updated_at').maybeSingle()
        : client.from('dashboard_shared_state').update({ payload, updated_at: revision }).eq('storage_key', storageKey).eq('updated_at', expectedRevision).select('updated_at').maybeSingle();
      const { data, error } = await query;
      if (error?.code === '23505') throw new SharedDashboardConflictError('Shared data changed in another session. Refresh this page and retry your edit.');
      // Raised by the stock check in 005_order_stock.sql.
      if (error?.code === 'EX001') throw new SharedRowMutationError(`That is ${error.details} more than you have left, counting online orders, manual sales and retailer sales. Nothing was saved.`, 'snapshot_integrity', 422, undefined, undefined, 'not_enough_stock');
      if (error?.code === 'EX003') throw new SharedRowMutationError('This product has sales or orders, so it cannot be deleted. Archive it instead. Nothing was changed.', 'snapshot_integrity', 422, undefined, undefined, 'product_has_sales');
      if (error) throw sharedDashboardApiError('save', error);
      if (!data) throw new SharedDashboardConflictError('Shared data changed in another session. Refresh this page and retry your edit.');
      const savedRevision = data.updated_at;
      console.info(JSON.stringify({ event: 'shared_dashboard_write', requestId: requestId ?? null, provider: 'supabase-rest', key: storageKey, operation, expectedRevision, revision: savedRevision, payloadBytes: Buffer.byteLength(serialized), recordCount: Array.isArray(payload) ? payload.length : null, durationMs: Math.round(performance.now() - startedAt), status: 'committed' }));
      return { storageMode, revision: savedRevision };
    } catch (error) {
      // A timed-out HTTP response does not prove that PostgREST rolled back.
      // Read the authoritative row before telling the user the write failed.
      // This is read-only and never retries or overwrites a newer revision.
      if (isAmbiguousTransportFailure(error)) {
        try {
          const reconciled = await reconcileAmbiguousSnapshotWrite({
            serializedPayload: serialized,
            expectedRevision,
            readCurrent: async () => {
              const { data: current, error: readError } = await client.from('dashboard_shared_state')
                .select('payload,updated_at').eq('storage_key', storageKey).maybeSingle();
              if (readError || !current) return null;
              return { payload: current.payload, revision: current.updated_at };
            },
          });
          if (reconciled) {
            console.info(JSON.stringify({ event: 'shared_dashboard_write', requestId: requestId ?? null, provider: 'supabase-rest', key: storageKey, operation, expectedRevision, revision: reconciled.revision, payloadBytes: Buffer.byteLength(serialized), recordCount: Array.isArray(payload) ? payload.length : null, durationMs: Math.round(performance.now() - startedAt), status: 'confirmed_after_ambiguous_response' }));
            return { storageMode, revision: reconciled.revision };
          }
        } catch (reconciliationError) {
          if (reconciliationError instanceof SharedDashboardConflictError) throw reconciliationError;
          // Keep the original write error if the verification read is also unavailable.
        }
      }
      const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
      const status = error instanceof SharedDashboardConflictError ? 'conflict' : 'error';
      console.error(JSON.stringify({ event: 'shared_dashboard_write', requestId: requestId ?? null, provider: 'supabase-rest', key: storageKey, operation, expectedRevision, payloadBytes: Buffer.byteLength(serialized), durationMs: Math.round(performance.now() - startedAt), status, code: code || null, category: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : code === '42501' ? 'permission_denied' : code === '23505' ? 'duplicate_revision' : 'request_failed' }));
      throw error;
    }
  }
  const localResult = expectedRevision === null
    ? db().prepare(`INSERT INTO dashboard_shared_state(storage_key,payload,updated_at) VALUES(?,?,?) ON CONFLICT(storage_key) DO NOTHING`).run(storageKey, serialized, revision)
    : db().prepare(`UPDATE dashboard_shared_state SET payload=?,updated_at=? WHERE storage_key=? AND updated_at=?`).run(serialized, revision, storageKey, expectedRevision);
  if (localResult.changes === 0) throw new SharedDashboardConflictError('Shared data changed in another session. Refresh this page and retry your edit.');
  return { storageMode, revision };
}

/** Apply one authenticated row delta, retaining unrelated legacy rows verbatim. */
export async function mutateSharedDashboardRow(input: {
  key: SharedRowSnapshotKey;
  operation: SharedRowOperation;
  id: string;
  row?: unknown;
  baseRow: unknown | null;
  baseImageDigest?: string | null;
  expectedRevision: string | null;
  requestId?: string;
}): Promise<{ storageMode: StorageMode; revision: string; merged: boolean; attempts: number; preservedLegacyRecordCount: number; snapshotBytes: number; recordCount: number }> {
  const { key, operation, id, row, baseRow, expectedRevision, requestId } = input;
  const startedAt = performance.now();
  const result = await mutateSharedRowWithStore(input, {
    read: (storageKey, idForLog) => readSharedDashboardValue(storageKey, idForLog),
    write: (storageKey, rows, revision, idForLog) => writeSharedDashboardValue(storageKey, rows, revision, idForLog),
  });
  const inputBytes = Buffer.byteLength(JSON.stringify({ key, operation, id, row, baseRow, expectedRevision }));
  console.info(JSON.stringify({
    event: 'shared_dashboard_row_write', requestId: requestId ?? null, key, operation,
    payloadBytes: inputBytes, snapshotBytes: result.snapshotBytes, recordCount: result.recordCount,
    preservedLegacyRecordCount: result.preservedLegacyRecordCount, durationMs: Math.round(performance.now() - startedAt),
    attempts: result.attempts, status: 'committed', merged: result.merged, revision: result.revision,
  }));
  return result;
}


export type LedgerRecord = { id: string; amount: number; category: string; note: string; date: string; createdBy: string };
/** Supabase's shared pooler holds one of about 15 places per open connection on port 5432, which a few Vercel copies use up. Port 6543 holds a place only during a query. */
export function serverlessDatabaseUrl(value: string): string {
  const url = new URL(value);
  if (url.hostname.endsWith('.pooler.supabase.com') && url.port === '5432') url.port = '6543';
  return url.href;
}
function expensePool(): Pool | null {
  const configured = process.env.SUPABASE_DB_URL?.trim();
  if (!configured) return null;
  const connectionString = serverlessDatabaseUrl(configured);
  if (!globalForDb.ellextExpensePool) {
    const databaseHost = new URL(connectionString).hostname;
    const ssl = ['localhost', '127.0.0.1', '::1'].includes(databaseHost) ? false : { rejectUnauthorized: false };
    globalForDb.ellextExpensePool = new Pool({ connectionString, ssl, max: 2, connectionTimeoutMillis: 3500, query_timeout: 4000 });
  }
  return globalForDb.ellextExpensePool;
}
async function ensureExpenseTable(pool: Pool): Promise<boolean> {
  if (!globalForDb.ellextExpenseSchema) {
    globalForDb.ellextExpenseSchema = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS public.expense_ledger (
        id text PRIMARY KEY,
        amount_inr numeric(14,2) NOT NULL CHECK (amount_inr > 0),
        category text NOT NULL DEFAULT 'Other',
        note text NOT NULL,
        expense_date timestamptz NOT NULL DEFAULT now(),
        created_by text NOT NULL DEFAULT ''
      )`);
      await pool.query("ALTER TABLE public.expense_ledger ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT ''");
      await pool.query('ALTER TABLE public.expense_ledger ENABLE ROW LEVEL SECURITY');
      await pool.query('REVOKE ALL ON public.expense_ledger FROM anon, authenticated');
      await pool.query('GRANT ALL ON public.expense_ledger TO service_role');
      await pool.query("NOTIFY pgrst, 'reload schema'");
      return true;
    })().catch(() => false);
  }
  const ready = await globalForDb.ellextExpenseSchema;
  if (!ready) globalForDb.ellextExpenseSchema = undefined;
  return ready;
}
export async function readExpenseLedger(): Promise<LedgerRecord[]> {
  const storageMode = await getCompanyDataStorageMode();
  const pool = expensePool();
  if (storageMode === 'supabase' && pool && await ensureExpenseTable(pool)) {
    try {
      const { rows } = await pool.query('SELECT id,amount_inr,category,note,expense_date,created_by FROM public.expense_ledger ORDER BY expense_date DESC');
      return rows.map(row => ({ id: row.id, amount: Number(row.amount_inr), category: row.category, note: row.note, date: new Date(row.expense_date).toISOString(), createdBy: row.created_by ?? '' }));
    } catch { /* Fall through to the Supabase REST and SQLite stores. */ }
  }
  if (storageMode === 'supabase') {
    const client = getSupabaseAdmin();
    if (!client) throw new Error('Supabase service key is not configured.');
    const { data, error } = await client.from('expense_ledger').select('id,amount_inr,category,note,expense_date,created_by').order('expense_date', { ascending: false });
    if (error) throw new Error(`Unable to load Expense Ledger: ${error.message}`);
    const entries = (data ?? []).map(row => ({ id: row.id, amount: Number(row.amount_inr), category: row.category, note: row.note, date: row.expense_date, createdBy: row.created_by ?? '' }));
    if (!process.env.VERCEL) {
      const write = db().prepare(`INSERT INTO expense_ledger(id,amount_inr,category,note,expense_date,created_by) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET amount_inr=excluded.amount_inr,category=excluded.category,note=excluded.note,expense_date=excluded.expense_date,created_by=excluded.created_by`);
      const sync = db().transaction((rows: LedgerRecord[]) => rows.forEach(row => write.run(row.id,row.amount,row.category,row.note,row.date,row.createdBy)));
      sync(entries);
    }
    return entries;
  }
  return db().prepare('SELECT id,amount_inr as amount,category,note,expense_date as date,created_by as createdBy FROM expense_ledger ORDER BY expense_date DESC').all() as LedgerRecord[];
}
export async function addExpenseLedgerRecord(record: LedgerRecord) {
  const storageMode = await getCompanyDataStorageMode();
  const pool = expensePool();
  if (storageMode === 'supabase' && pool && await ensureExpenseTable(pool)) {
    try {
      await pool.query(`INSERT INTO public.expense_ledger(id,amount_inr,category,note,expense_date,created_by) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(id) DO UPDATE SET amount_inr=EXCLUDED.amount_inr,category=EXCLUDED.category,note=EXCLUDED.note,expense_date=EXCLUDED.expense_date,created_by=EXCLUDED.created_by`, [record.id, record.amount, record.category, record.note, record.date, record.createdBy]);
      return;
    } catch { /* Fall through to the Supabase REST and SQLite stores. */ }
  }
  if (storageMode === 'supabase') {
    const client = getSupabaseAdmin();
    if (!client) throw new Error('Supabase service key is not configured.');
    const { error } = await client.from('expense_ledger').upsert({ id: record.id, amount_inr: record.amount, category: record.category, note: record.note, expense_date: record.date, created_by: record.createdBy }, { onConflict: 'id' });
    if (error) throw new Error(`Unable to save Expense Ledger entry: ${error.message}`);
  }
  if (process.env.VERCEL && storageMode === 'supabase') return;
  db().prepare(`INSERT INTO expense_ledger(id,amount_inr,category,note,expense_date,created_by) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET amount_inr=excluded.amount_inr,category=excluded.category,note=excluded.note,expense_date=excluded.expense_date,created_by=excluded.created_by`).run(record.id, record.amount, record.category, record.note, record.date, record.createdBy);
}
export async function deleteExpenseLedgerRecord(id: string) {
  const storageMode = await getCompanyDataStorageMode();
  const pool = expensePool();
  if (storageMode === 'supabase' && pool && await ensureExpenseTable(pool)) {
    try { await pool.query('DELETE FROM public.expense_ledger WHERE id=$1', [id]); return; }
    catch { /* Fall through to the Supabase REST and SQLite stores. */ }
  }
  if (storageMode === 'supabase') {
    const client = getSupabaseAdmin();
    if (!client) throw new Error('Supabase service key is not configured.');
    const { error } = await client.from('expense_ledger').delete().eq('id', id);
    if (error) throw new Error(`Unable to remove Expense Ledger entry: ${error.message}`);
  }
  if (process.env.VERCEL && storageMode === 'supabase') return;
  db().prepare('DELETE FROM expense_ledger WHERE id=?').run(id);
}
