import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: number;
}

export interface ProfileSummary {
  id: string;
  name: string;
  revision: number;
  updatedAt: number;
  byteSize: number;
}

export interface SyncSnapshot {
  revision: number;
  payload: Uint8Array;
  sha256: string;
  byteSize: number;
}

export type PutSyncResult =
  { ok: true; revision: number } | { ok: false; revision: number };

export interface StoreCounts {
  users: number;
  sessions: number;
  profiles: number;
  blobs: number;
}

type Row = Record<string, unknown>;

function userFromRow(row: Row | undefined): UserRecord | undefined {
  if (!row) return undefined;
  return {
    id: String(row.id),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    createdAt: Number(row.created_at),
  };
}

function profileFromRow(row: Row | undefined): ProfileSummary | undefined {
  if (!row) return undefined;
  return {
    id: String(row.id),
    name: String(row.name),
    revision: Number(row.revision),
    updatedAt: Number(row.updated_at),
    byteSize: Number(row.byte_size),
  };
}

export class CloudStore {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string) {
    const target = dbPath === ":memory:" ? dbPath : resolve(dbPath);
    if (target !== ":memory:") mkdirSync(dirname(target), { recursive: true });
    this.db = new DatabaseSync(target);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profile_blobs (
        profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        payload BLOB NOT NULL,
        sha256 TEXT NOT NULL,
        byte_size INTEGER NOT NULL
      );
    `);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failures; the original error is what matters.
      }
      throw error;
    }
  }

  createUser(
    email: string,
    passwordHash: string,
    createdAt: number,
  ): { id: string; email: string; createdAt: number } {
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(id, email, passwordHash, createdAt);
    return { id, email, createdAt };
  }

  createAccount(
    email: string,
    passwordHash: string,
    tokenHash: string,
    createdAt: number,
    expiresAt: number,
  ): { id: string; email: string; createdAt: number } {
    return this.transaction(() => {
      const user = this.createUser(email, passwordHash, createdAt);
      this.createSession(user.id, tokenHash, createdAt, expiresAt);
      return user;
    });
  }

  findUserByEmail(email: string): UserRecord | undefined {
    const row = this.db
      .prepare(
        "SELECT id, email, password_hash, created_at FROM users WHERE email = ?",
      )
      .get(email) as unknown as Row | undefined;
    return userFromRow(row);
  }

  deleteAccount(userId: string): boolean {
    return this.transaction(() => {
      const result = this.db
        .prepare("DELETE FROM users WHERE id = ?")
        .run(userId);
      return Number(result.changes) > 0;
    });
  }

  createSession(
    userId: string,
    tokenHash: string,
    createdAt: number,
    expiresAt: number,
  ): void {
    this.db
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      )
      .run(tokenHash, userId, createdAt, expiresAt);
  }

  sessionUser(tokenHash: string, now: number): UserRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT u.id, u.email, u.password_hash, u.created_at, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as unknown as Row | undefined;
    if (!row) return undefined;
    if (Number(row.expires_at) <= now) {
      this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
      return undefined;
    }
    return userFromRow(row);
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  createProfile(
    userId: string,
    name: string,
    createdAt: number,
  ): ProfileSummary {
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO profiles (id, user_id, name, revision, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)",
      )
      .run(id, userId, name, createdAt, createdAt);
    return { id, name, revision: 0, updatedAt: createdAt, byteSize: 0 };
  }

  listProfiles(userId: string): ProfileSummary[] {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.name, p.revision, p.updated_at, COALESCE(b.byte_size, 0) AS byte_size
         FROM profiles p LEFT JOIN profile_blobs b ON b.profile_id = p.id
         WHERE p.user_id = ?
         ORDER BY p.updated_at DESC, p.created_at DESC, p.id ASC`,
      )
      .all(userId) as unknown as Row[];
    return rows
      .map((row) => profileFromRow(row))
      .filter((profile): profile is ProfileSummary => Boolean(profile));
  }

  getProfile(userId: string, profileId: string): ProfileSummary | undefined {
    const row = this.db
      .prepare(
        `SELECT p.id, p.name, p.revision, p.updated_at, COALESCE(b.byte_size, 0) AS byte_size
         FROM profiles p LEFT JOIN profile_blobs b ON b.profile_id = p.id
         WHERE p.id = ? AND p.user_id = ?`,
      )
      .get(profileId, userId) as unknown as Row | undefined;
    return profileFromRow(row);
  }

  renameProfile(
    userId: string,
    profileId: string,
    name: string,
    updatedAt: number,
  ): boolean {
    const result = this.db
      .prepare(
        "UPDATE profiles SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      )
      .run(name, updatedAt, profileId, userId);
    return Number(result.changes) > 0;
  }

  deleteProfile(userId: string, profileId: string): boolean {
    const result = this.db
      .prepare("DELETE FROM profiles WHERE id = ? AND user_id = ?")
      .run(profileId, userId);
    return Number(result.changes) > 0;
  }

  getSync(userId: string, profileId: string): SyncSnapshot | undefined {
    const row = this.db
      .prepare(
        `SELECT b.revision, b.payload, b.sha256, b.byte_size
         FROM profile_blobs b JOIN profiles p ON p.id = b.profile_id
         WHERE p.id = ? AND p.user_id = ?`,
      )
      .get(profileId, userId) as unknown as Row | undefined;
    if (!row) return undefined;
    const payload = row.payload;
    return {
      revision: Number(row.revision),
      payload: payload instanceof Uint8Array ? payload : new Uint8Array(),
      sha256: String(row.sha256),
      byteSize: Number(row.byte_size),
    };
  }

  putSync(
    userId: string,
    profileId: string,
    baseRevision: number,
    payload: Uint8Array,
    sha256: string,
    byteSize: number,
    updatedAt: number,
  ): PutSyncResult {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db
        .prepare("SELECT revision FROM profiles WHERE id = ? AND user_id = ?")
        .get(profileId, userId) as unknown as Row | undefined;
      if (!row) {
        this.db.exec("ROLLBACK");
        return { ok: false, revision: -1 };
      }
      const current = Number(row.revision);
      if (current !== baseRevision) {
        this.db.exec("ROLLBACK");
        return { ok: false, revision: current };
      }
      const next = baseRevision + 1;
      this.db
        .prepare(
          `INSERT INTO profile_blobs (profile_id, revision, payload, sha256, byte_size)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(profile_id) DO UPDATE SET
             revision = excluded.revision,
             payload = excluded.payload,
             sha256 = excluded.sha256,
             byte_size = excluded.byte_size`,
        )
        .run(profileId, next, payload, sha256, byteSize);
      this.db
        .prepare(
          "UPDATE profiles SET revision = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        )
        .run(next, updatedAt, profileId, userId);
      this.db.exec("COMMIT");
      return { ok: true, revision: next };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failures; the original error is what matters.
      }
      throw error;
    }
  }

  counts(): StoreCounts {
    const count = (table: string) => {
      const row = this.db
        .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
        .get() as unknown as Row | undefined;
      return Number(row?.count ?? 0);
    };
    return {
      users: count("users"),
      sessions: count("sessions"),
      profiles: count("profiles"),
      blobs: count("profile_blobs"),
    };
  }
}
