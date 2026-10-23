import {
  randomBytes,
  randomUUID,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { Pool, type PoolClient } from "pg";
export interface PlayerRecord {
  id: string;
  data: unknown;
}
export interface Snapshot {
  version: 1;
  world: unknown;
  players: Record<string, unknown>;
}
export interface Database {
  readonly queryMs?: number;
  lockWorld?(world: string): Promise<void>;
  guest(): Promise<{ token: string }>;
  authenticate(token: string): Promise<string | null>;
  load(world: string, metadata: unknown): Promise<Snapshot | null>;
  save(world: string, metadata: unknown, snapshot: Snapshot): Promise<void>;
  close(): Promise<void>;
}
const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export class PostgresDatabase implements Database {
  readonly pool: Pool;
  private lock?: PoolClient;
  queryMs = 0;
  private playerHashes = new Map<string, string>();
  constructor(url: string) {
    this.pool = new Pool({
      connectionString: url,
      max: 4,
      connectionTimeoutMillis: 5000,
    });
  }
  async lockWorld(world: string): Promise<void> {
    const client = await this.pool.connect();
    const r = await client.query(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [`terra-world:${world}`],
    );
    if (!r.rows[0].locked) {
      client.release();
      throw new Error("Another server process already owns this world");
    }
    this.lock = client;
  }
  async migrate(): Promise<void> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(7416020)");
      await c.query(`CREATE TABLE IF NOT EXISTS terra_schema(version integer PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS terra_guests(id uuid PRIMARY KEY, credential_hash text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS terra_worlds(id text PRIMARY KEY, metadata jsonb NOT NULL, snapshot jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS terra_players(world_id text NOT NULL REFERENCES terra_worlds(id), player_id uuid NOT NULL REFERENCES terra_guests(id), state jsonb NOT NULL, PRIMARY KEY(world_id,player_id));
        INSERT INTO terra_schema(version) VALUES(1) ON CONFLICT DO NOTHING;`);
      const versions = await c.query(
        "SELECT max(version) AS version FROM terra_schema",
      );
      if (versions.rows[0].version !== 1)
        throw new Error("Unsupported server database version");
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async guest(): Promise<{ token: string }> {
    const token = randomBytes(32).toString("base64url");
    await this.pool.query(
      "INSERT INTO terra_guests(id,credential_hash) VALUES($1,$2)",
      [randomUUID(), tokenHash(token)],
    );
    return { token };
  }
  async authenticate(token: string): Promise<string | null> {
    const r = await this.pool.query(
      "SELECT id FROM terra_guests WHERE credential_hash=$1",
      [tokenHash(token)],
    );
    return r.rows[0]?.id ?? null;
  }
  async load(world: string, metadata: unknown): Promise<Snapshot | null> {
    const r = await this.pool.query(
      "SELECT metadata,snapshot FROM terra_worlds WHERE id=$1",
      [world],
    );
    if (!r.rowCount) return null;
    if (
      JSON.stringify(r.rows[0].metadata) !==
      JSON.stringify(JSON.parse(JSON.stringify(metadata)))
    ) {
      // jsonb key order differs; compare parsed canonical values below.
      const equal = (a: unknown, b: unknown): boolean => {
        if (JSON.stringify(a) === JSON.stringify(b)) return true;
        if (!a || !b || typeof a !== "object" || typeof b !== "object")
          return false;
        const aa = a as Record<string, unknown>,
          bb = b as Record<string, unknown>;
        return (
          Object.keys(aa).length === Object.keys(bb).length &&
          Object.keys(aa).every((k) => equal(aa[k], bb[k]))
        );
      };
      if (!equal(r.rows[0].metadata, metadata))
        throw new Error(
          "Saved server world metadata/content differs; use original configuration or a new WORLD_ID",
        );
    }
    const players = await this.pool.query(
      "SELECT player_id,state FROM terra_players WHERE world_id=$1",
      [world],
    );
    for (const p of players.rows)
      this.playerHashes.set(`${world}:${p.player_id}`, JSON.stringify(p.state));
    return {
      version: 1,
      world: r.rows[0].snapshot,
      players: Object.fromEntries(
        players.rows.map((p) => [p.player_id, p.state]),
      ),
    };
  }
  async save(world: string, metadata: unknown, s: Snapshot): Promise<void> {
    const start = performance.now(),
      c = await this.pool.connect();
    const changed: Record<string, unknown> = {},
      hashes = new Map<string, string>();
    for (const [id, state] of Object.entries(s.players)) {
      const key = `${world}:${id}`,
        hash = JSON.stringify(state);
      if (this.playerHashes.get(key) !== hash) {
        changed[id] = state;
        hashes.set(key, hash);
      }
    }
    try {
      await c.query("BEGIN");
      await c.query(
        "INSERT INTO terra_worlds(id,metadata,snapshot) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET snapshot=$3,updated_at=now()",
        [world, metadata, s.world],
      );
      if (Object.keys(changed).length)
        await c.query(
          "INSERT INTO terra_players(world_id,player_id,state) SELECT $1,key::uuid,value FROM jsonb_each($2::jsonb) ON CONFLICT(world_id,player_id) DO UPDATE SET state=EXCLUDED.state WHERE terra_players.state IS DISTINCT FROM EXCLUDED.state",
          [world, changed],
        );
      await c.query("COMMIT");
      for (const [key, hash] of hashes) this.playerHashes.set(key, hash);
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
      this.queryMs = performance.now() - start;
    }
  }
  async close(): Promise<void> {
    if (this.lock) {
      await this.lock.query("SELECT pg_advisory_unlock_all()");
      this.lock.release();
      this.lock = undefined;
    }
    await this.pool.end();
  }
}
/** Explicitly ephemeral adapter for integration tests and opt-in development. */
export class MemoryDatabase implements Database {
  private identities = new Map<string, string>();
  private worlds = new Map<string, { metadata: string; snapshot: Snapshot }>();
  async guest() {
    const token = randomBytes(32).toString("base64url");
    this.identities.set(tokenHash(token), randomUUID());
    return { token };
  }
  async authenticate(token: string) {
    return this.identities.get(tokenHash(token)) ?? null;
  }
  async load(world: string, metadata: unknown) {
    const v = this.worlds.get(world);
    if (v && v.metadata !== JSON.stringify(metadata))
      throw new Error("World metadata mismatch");
    return v ? structuredClone(v.snapshot) : null;
  }
  async save(world: string, metadata: unknown, snapshot: Snapshot) {
    this.worlds.set(world, {
      metadata: JSON.stringify(metadata),
      snapshot: structuredClone(snapshot),
    });
  }
  async close() {}
}
export function secretMatches(actual: string, expected: string): boolean {
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
