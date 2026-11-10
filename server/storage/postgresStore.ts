/**
 * PostgreSQL store (works with Supabase or any PostgreSQL 14+).
 *
 * - Every query is scoped by the owner id where the data is personal.
 * - Read-modify-write operations run in a transaction with SELECT … FOR UPDATE,
 *   so concurrent requests on several Cloud Run instances cannot lose updates.
 * - Session and 2FA challenge tokens are stored only as SHA-256 hashes.
 * - All SQL is schema-qualified (no reliance on search_path), which keeps it
 *   compatible with Supabase transaction/session poolers.
 */
import crypto from 'crypto';
import type pg from 'pg';
import { quoteIdent } from './migrator.ts';
import {
  FAMILY_COLUMNS,
  FEEDBACK_COLUMNS,
  ROOM_COLUMNS,
  SUGGESTION_COLUMNS,
  USER_COLUMNS,
  familyToParams,
  feedbackToParams,
  normalizeUsername,
  placeholders,
  roomToParams,
  rowToFamily,
  rowToFeedback,
  rowToRoom,
  rowToSuggestion,
  rowToUser,
  suggestionToParams,
  userToParams,
} from './rowMapping.ts';
import type {
  AcceptInviteResult,
  ChallengeRecord,
  CreateSuggestionResult,
  CreateUserResult,
  HealthDiaryConsent,
  HealthDiaryRecord,
  ImportReport,
  Mutator,
  SessionRecord,
  Store,
  StoreSnapshot,
  SuggestionLimits,
  StoredConversation,
  StoredFamilyLink,
  StoredFeedback,
  StoredSuggestion,
  StoredUser,
  StoredVideoRoom,
} from './types.ts';
import { emptyImportReport, DELETED_AUTHOR_NAME, FAMILY_INVITE_TTL_MS } from './types.ts';

const hashToken = (t: string) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
const isSeed = (id: string) => id.startsWith('sug_seed_');

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  readonly pool: pg.Pool;
  readonly schema: string;
  private readonly s: string;
  private readonly ownsPool: boolean;

  constructor(pool: pg.Pool, schema: string, ownsPool = true) {
    this.pool = pool;
    this.schema = schema;
    this.s = quoteIdent(schema);
    this.ownsPool = ownsPool;
  }

  private t(table: string) {
    return `${this.s}.${table}`;
  }

  /** Runs fn inside a transaction; rolls back on any error. */
  async tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }

  async close() {
    if (this.ownsPool) await this.pool.end();
  }

  async healthCheck() {
    try {
      await this.pool.query(`SELECT 1 FROM ${this.t('schema_migrations')} LIMIT 1`);
      return { ok: true, detail: 'postgres reachable' };
    } catch (err: any) {
      return { ok: false, detail: err?.code ? `postgres error ${err.code}` : 'postgres unreachable' };
    }
  }

  // ---------- users ----------
  async getUserById(id: string) {
    const r = await this.pool.query(`SELECT ${USER_COLUMNS} FROM ${this.t('users')} WHERE id = $1`, [id]);
    return r.rowCount ? rowToUser(r.rows[0]) : null;
  }

  async getUserByUsername(normalizedUsername: string) {
    const r = await this.pool.query(`SELECT ${USER_COLUMNS} FROM ${this.t('users')} WHERE username_normalized = $1`, [
      normalizedUsername,
    ]);
    return r.rowCount ? rowToUser(r.rows[0]) : null;
  }

  async createUser(user: StoredUser): Promise<CreateUserResult> {
    try {
      await this.pool.query(
        `INSERT INTO ${this.t('users')} (${USER_COLUMNS}) VALUES (${placeholders(16)})`,
        userToParams(user)
      );
      return 'ok';
    } catch (err: any) {
      if (err?.code === '23505') {
        return String(err.constraint || '').includes('username') ? 'username_taken' : 'id_taken';
      }
      throw err;
    }
  }

  async updateUser(id: string, mutator: Mutator<StoredUser>) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT ${USER_COLUMNS} FROM ${this.t('users')} WHERE id = $1 FOR UPDATE`, [id]);
      if (!r.rowCount) return null;
      const current = rowToUser(r.rows[0]);
      const copy: StoredUser = structuredClone(current);
      if (mutator(copy) === false) return current;
      if (copy.id !== id) throw new Error('user id cannot change');
      const p = userToParams(copy);
      await c.query(
        `UPDATE ${this.t('users')} SET username = $2, username_normalized = $3, password_hash = $4, salt = $5,
           created_at = $6, two_factor_enabled = $7, two_factor_secret = $8, two_factor_pending_secret = $9,
           two_factor_backup_codes = $10, two_factor_pending_backup_codes = $11, is_admin = $12,
           admin_granted_at = $13, recovered_at = $14, recovery_method = $15, profile = $16, row_updated_at = now()
         WHERE id = $1`,
        p
      );
      return copy;
    });
  }

  async deleteUserCascade(id: string, tombstoneHash: string) {
    await this.tx(async (c) => {
      // Sessions, challenges, conversations, family links, rooms, the health diary and the assistant data are removed
      // by ON DELETE CASCADE; suggestions keep the text with user_id set to NULL.
      // Private tickets go with the account; public suggestions stay without the name and the screenshot (the foreign key
      // then unlinks them from the account).
      await c.query(`DELETE FROM ${this.t('suggestions')} WHERE user_id = $1 AND is_private_ticket IS TRUE`, [id]);
      await c.query(`UPDATE ${this.t('suggestions')} SET author_name = $2, screenshot_data_url = NULL WHERE user_id = $1`, [id, DELETED_AUTHOR_NAME]);
      await c.query(`DELETE FROM ${this.t('users')} WHERE id = $1`, [id]);
      await c.query(
        `INSERT INTO ${this.t('account_tombstones')} (id_hash, deleted_at) VALUES ($1, $2) ON CONFLICT (id_hash) DO NOTHING`,
        [tombstoneHash, Date.now()]
      );
      // The migration quarantine keeps whole records for manual review: those that belong to the deleted
      // account (a conflicting copy of the account, its conversations, family links, rooms, diary) go too.
      await c.query(
        `DELETE FROM ${this.t('migration_quarantine')}
          WHERE raw->>'id' = $1 OR raw->>'userId' = $1 OR raw->>'primaryUserId' = $1
             OR raw->>'helperUserId' = $1 OR raw->>'hostUserId' = $1`,
        [id]
      );
    });
  }

  async isTombstoned(idHash: string) {
    const r = await this.pool.query(`SELECT 1 FROM ${this.t('account_tombstones')} WHERE id_hash = $1`, [idHash]);
    return (r.rowCount ?? 0) > 0;
  }

  async findUserIdsByIdHashes(idHashes: ReadonlySet<string>) {
    if (idHashes.size === 0) return [];
    const r = await this.pool.query(
      `SELECT id FROM ${this.t('users')} WHERE encode(sha256(convert_to(id, 'UTF8')), 'hex') = ANY($1::text[])`,
      [[...idHashes]]
    );
    return r.rows.map((x: { id: string }) => x.id);
  }

  async purgeDeletedLeftovers(deleted: ReadonlyMap<string, number>) {
    // Everything that belongs to an account is removed by ON DELETE CASCADE together with it, so the only thing
    // that can be missing here is the tombstone itself.
    let tombstonesAdded = 0;
    for (const [idHash, at] of deleted) {
      const r = await this.pool.query(
        `INSERT INTO ${this.t('account_tombstones')} (id_hash, deleted_at) VALUES ($1, $2) ON CONFLICT (id_hash) DO NOTHING`,
        [idHash, at || Date.now()]
      );
      tombstonesAdded += r.rowCount ?? 0;
    }
    return { leftovers: 0, tombstonesAdded };
  }

  async userStats() {
    const r = await this.pool.query(
      `SELECT count(*)::int AS total, count(recovered_at)::int AS recovered FROM ${this.t('users')}`
    );
    return { total: r.rows[0].total, recovered: r.rows[0].recovered };
  }

  // ---------- assistant data ----------
  async getAiProfile(userId: string) {
    const r = await this.pool.query(`SELECT data, updated_at FROM ${this.t('ai_profiles')} WHERE user_id = $1`, [userId]);
    return r.rowCount ? { data: r.rows[0].data, updatedAt: Number(r.rows[0].updated_at) } : null;
  }
  async putAiProfile(userId: string, record: { data: unknown; updatedAt: number }, expected: number | null) {
    return this.tx(async (c) => {
      const u = await c.query(`SELECT 1 FROM ${this.t('users')} WHERE id = $1 FOR SHARE`, [userId]);
      if (!u.rowCount) return 'no_user' as const;
      if (expected === null) {
        const ins = await c.query(
          `INSERT INTO ${this.t('ai_profiles')} (user_id, data, updated_at) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO NOTHING`,
          [userId, JSON.stringify(record.data), record.updatedAt]
        );
        return ins.rowCount ? ('ok' as const) : ('conflict' as const);
      }
      const upd = await c.query(
        `UPDATE ${this.t('ai_profiles')} SET data = $2, updated_at = GREATEST($3::bigint, updated_at + 1) WHERE user_id = $1 AND updated_at = $4`,
        [userId, JSON.stringify(record.data), record.updatedAt, expected]
      );
      return upd.rowCount ? ('ok' as const) : ('conflict' as const);
    });
  }
  async deleteAiProfile(userId: string) {
    await this.pool.query(`DELETE FROM ${this.t('ai_profiles')} WHERE user_id = $1`, [userId]);
  }

  // ---------- sessions & challenges ----------
  async createSession(token: string, record: SessionRecord) {
    await this.pool.query(`INSERT INTO ${this.t('sessions')} (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, [
      hashToken(token),
      record.userId,
      record.expiresAt,
    ]);
    // Opportunistic clean-up of expired sessions (cheap, indexed).
    if (Math.random() < 0.05) {
      await this.pool.query(`DELETE FROM ${this.t('sessions')} WHERE expires_at < $1`, [Date.now()]).catch(() => {});
    }
  }
  async getSession(token: string) {
    const r = await this.pool.query(`SELECT user_id, expires_at FROM ${this.t('sessions')} WHERE token_hash = $1`, [
      hashToken(token),
    ]);
    return r.rowCount ? { userId: r.rows[0].user_id, expiresAt: Number(r.rows[0].expires_at) } : null;
  }
  async deleteSession(token: string) {
    await this.pool.query(`DELETE FROM ${this.t('sessions')} WHERE token_hash = $1`, [hashToken(token)]);
  }
  async deleteUserSessions(userId: string, keepToken?: string) {
    const r = keepToken
      ? await this.pool.query(`DELETE FROM ${this.t('sessions')} WHERE user_id = $1 AND token_hash <> $2`, [userId, hashToken(keepToken)])
      : await this.pool.query(`DELETE FROM ${this.t('sessions')} WHERE user_id = $1`, [userId]);
    await this.pool.query(`DELETE FROM ${this.t('auth_challenges')} WHERE user_id = $1`, [userId]);
    return r.rowCount ?? 0;
  }
  async countActiveSessions(now: number) {
    const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${this.t('sessions')} WHERE expires_at > $1`, [now]);
    return r.rows[0].n;
  }
  async createChallenge(token: string, record: ChallengeRecord) {
    await this.pool.query(`DELETE FROM ${this.t('auth_challenges')} WHERE expires_at < $1`, [Date.now()]);
    await this.pool.query(
      `INSERT INTO ${this.t('auth_challenges')} (token_hash, user_id, remember, expires_at, failures) VALUES ($1, $2, $3, $4, $5)`,
      [hashToken(token), record.userId, record.remember, record.expiresAt, record.failures]
    );
  }
  async getChallenge(token: string) {
    const r = await this.pool.query(
      `SELECT user_id, remember, expires_at, failures FROM ${this.t('auth_challenges')} WHERE token_hash = $1`,
      [hashToken(token)]
    );
    if (!r.rowCount) return null;
    const row = r.rows[0];
    return { userId: row.user_id, remember: row.remember, expiresAt: Number(row.expires_at), failures: row.failures };
  }
  async recordChallengeFailure(token: string) {
    const r = await this.pool.query(
      `UPDATE ${this.t('auth_challenges')} SET failures = failures + 1 WHERE token_hash = $1 RETURNING failures`,
      [hashToken(token)]
    );
    return r.rowCount ? r.rows[0].failures : 0;
  }
  async deleteChallenge(token: string) {
    await this.pool.query(`DELETE FROM ${this.t('auth_challenges')} WHERE token_hash = $1`, [hashToken(token)]);
  }

  // ---------- conversations ----------
  async listConversations(userId: string) {
    const r = await this.pool.query(
      `SELECT id, user_id, title, messages, updated_at FROM ${this.t('conversations')} WHERE user_id = $1 ORDER BY updated_at DESC`,
      [userId]
    );
    return r.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      title: row.title,
      messages: row.messages,
      updatedAt: Number(row.updated_at),
    }));
  }
  async upsertConversation(c: StoredConversation) {
    await this.pool.query(
      `INSERT INTO ${this.t('conversations')} (user_id, id, title, messages, updated_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title, messages = EXCLUDED.messages, updated_at = EXCLUDED.updated_at`,
      [c.userId, c.id, c.title, JSON.stringify(c.messages), c.updatedAt]
    );
  }
  async deleteConversation(userId: string, id: string) {
    await this.pool.query(`DELETE FROM ${this.t('conversations')} WHERE user_id = $1 AND id = $2`, [userId, id]);
  }
  async deleteAllConversations(userId: string) {
    await this.pool.query(`DELETE FROM ${this.t('conversations')} WHERE user_id = $1`, [userId]);
  }
  async countConversations() {
    const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${this.t('conversations')}`);
    return r.rows[0].n;
  }

  // ---------- family ----------
  async listFamilyLinksForUser(userId: string) {
    const r = await this.pool.query(
      `SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')}
       WHERE status <> 'revoked' AND (primary_user_id = $1 OR helper_user_id = $1) ORDER BY created_at DESC`,
      [userId]
    );
    return r.rows.map(rowToFamily);
  }
  async getFamilyLink(id: string) {
    const r = await this.pool.query(`SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')} WHERE id = $1`, [id]);
    return r.rowCount ? rowToFamily(r.rows[0]) : null;
  }
  async findPendingInviteByPrimary(userId: string) {
    const r = await this.pool.query(
      `SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')} WHERE primary_user_id = $1 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    return r.rowCount ? rowToFamily(r.rows[0]) : null;
  }
  async createFamilyLink(link: StoredFamilyLink) {
    await this.pool.query(
      `INSERT INTO ${this.t('family_links')} (${FAMILY_COLUMNS}) VALUES (${placeholders(12)})`,
      familyToParams(link)
    );
  }
  async acceptFamilyInvite(code: string, helperId: string, helperUsername: string, now: number): Promise<AcceptInviteResult> {
    return this.tx(async (c) => {
      const r = await c.query(
        `SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')} WHERE upper(invite_code) = $1 AND status = 'pending' FOR UPDATE`,
        [code]
      );
      if (!r.rowCount) return { status: 'not_found' } as const;
      const link = rowToFamily(r.rows[0]);
      if (now - link.createdAt > FAMILY_INVITE_TTL_MS) return { status: 'expired' } as const;
      if (link.primaryUserId === helperId) return { status: 'self_invite' } as const;
      link.helperUserId = helperId;
      link.helperUsername = helperUsername;
      link.status = 'active';
      link.updatedAt = now;
      await c.query(
        `UPDATE ${this.t('family_links')} SET helper_user_id = $2, helper_username = $3, status = 'active', updated_at = $4 WHERE id = $1`,
        [link.id, helperId, helperUsername, now]
      );
      return { status: 'ok', link } as const;
    });
  }
  async updateFamilyLink(id: string, mutator: Mutator<StoredFamilyLink>) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')} WHERE id = $1 FOR UPDATE`, [id]);
      if (!r.rowCount) return null;
      const current = rowToFamily(r.rows[0]);
      const copy = structuredClone(current);
      if (mutator(copy) === false) return current;
      if (copy.id !== id) throw new Error('family link id cannot change');
      await c.query(
        `UPDATE ${this.t('family_links')} SET invite_code = $2, primary_user_id = $3, primary_username = $4,
           helper_user_id = $5, helper_username = $6, helper_role = $7, status = $8, permissions = $9,
           shared_items = $10, created_at = $11, updated_at = $12
         WHERE id = $1`,
        familyToParams(copy)
      );
      return copy;
    });
  }
  async activeCircleUserIds(userId: string) {
    const r = await this.pool.query(
      `SELECT primary_user_id, helper_user_id FROM ${this.t('family_links')}
       WHERE status = 'active' AND (primary_user_id = $1 OR helper_user_id = $1)`,
      [userId]
    );
    const ids = new Set<string>([userId]);
    for (const row of r.rows) {
      if (row.primary_user_id) ids.add(row.primary_user_id);
      if (row.helper_user_id) ids.add(row.helper_user_id);
    }
    return ids;
  }
  async countFamilyLinks() {
    const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${this.t('family_links')}`);
    return r.rows[0].n;
  }

  // ---------- video rooms ----------
  async createVideoRoom(room: StoredVideoRoom) {
    await this.tx(async (c) => {
      await c.query(`INSERT INTO ${this.t('video_rooms')} (${ROOM_COLUMNS}) VALUES (${placeholders(8)})`, roomToParams(room));
      // Keep at most 50 rooms per host (the JSON format kept 100 rooms in total).
      if (room.hostUserId) {
        await c.query(
          `DELETE FROM ${this.t('video_rooms')} WHERE host_user_id = $1 AND id NOT IN (
             SELECT id FROM ${this.t('video_rooms')} WHERE host_user_id = $1 ORDER BY created_at DESC LIMIT 50)`,
          [room.hostUserId]
        );
      }
    });
  }
  async listVideoRoomsByHosts(hostIds: string[], limit: number) {
    if (hostIds.length === 0) return [];
    const r = await this.pool.query(
      `SELECT ${ROOM_COLUMNS} FROM ${this.t('video_rooms')} WHERE host_user_id = ANY($1::text[]) ORDER BY created_at DESC LIMIT $2`,
      [hostIds, limit]
    );
    return r.rows.map(rowToRoom);
  }

  // ---------- suggestions ----------
  async ensureSuggestionsSeeded(defaults: StoredSuggestion[]) {
    await this.tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`vnuchok-seed:${this.schema}`]);
      const n = await c.query(`SELECT count(*)::int AS n FROM ${this.t('suggestions')}`);
      if (n.rows[0].n > 0) return;
      for (const d of defaults) {
        await c.query(
          `INSERT INTO ${this.t('suggestions')} (${SUGGESTION_COLUMNS}) VALUES (${placeholders(15)}) ON CONFLICT (id) DO NOTHING`,
          suggestionToParams(d)
        );
      }
    });
  }
  async listSuggestions() {
    const r = await this.pool.query(`SELECT ${SUGGESTION_COLUMNS} FROM ${this.t('suggestions')} ORDER BY created_at DESC`);
    return r.rows.map(rowToSuggestion);
  }
  async createSuggestion(item: StoredSuggestion, limits: SuggestionLimits): Promise<CreateSuggestionResult> {
    return this.tx(async (c): Promise<CreateSuggestionResult> => {
      // One lock per schema: the quota check and the insert are a single atomic step, so concurrent
      // submissions cannot overshoot a quota. Nothing is deleted to make room.
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`vnuchok-suggestions:${this.schema}`]);
      const counts = await c.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE user_id IS NULL AND id NOT LIKE 'sug\\_seed\\_%')::int AS anonymous,
                count(*) FILTER (WHERE user_id = $1)::int AS own
           FROM ${this.t('suggestions')}`,
        [item.userId ?? null]
      );
      const { total, anonymous, own } = counts.rows[0];
      if (total >= limits.maxTotal) return { status: 'quota_exceeded', scope: 'total' };
      if (item.userId) {
        if (own >= limits.maxPerUser) return { status: 'quota_exceeded', scope: 'user' };
      } else if (anonymous >= limits.maxAnonymous) {
        return { status: 'quota_exceeded', scope: 'anonymous' };
      }
      await c.query(
        `INSERT INTO ${this.t('suggestions')} (${SUGGESTION_COLUMNS}) VALUES (${placeholders(15)})`,
        suggestionToParams(item)
      );
      return { status: 'ok' };
    });
  }
  async updateSuggestion(id: string, mutator: Mutator<StoredSuggestion>) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT ${SUGGESTION_COLUMNS} FROM ${this.t('suggestions')} WHERE id = $1 FOR UPDATE`, [id]);
      if (!r.rowCount) return null;
      const current = rowToSuggestion(r.rows[0]);
      const copy = structuredClone(current);
      if (mutator(copy) === false) return current;
      if (copy.id !== id) throw new Error('suggestion id cannot change');
      await c.query(
        `UPDATE ${this.t('suggestions')} SET category = $2, title = $3, description = $4, rating = $5, author_name = $6,
           user_id = $7, owner_client_token = $8, screenshot_data_url = $9, is_private_ticket = $10, status = $11,
           admin_note = $12, created_at = $13, updated_at = $14, extra = $15
         WHERE id = $1`,
        suggestionToParams(copy)
      );
      return copy;
    });
  }
  async deleteSuggestion(id: string) {
    await this.pool.query(`DELETE FROM ${this.t('suggestions')} WHERE id = $1`, [id]);
  }
  async countSuggestions() {
    const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${this.t('suggestions')}`);
    return r.rows[0].n;
  }

  // ---------- feedback ----------
  async addFeedback(entry: StoredFeedback) {
    await this.pool.query(`INSERT INTO ${this.t('feedback')} (${FEEDBACK_COLUMNS}) VALUES (${placeholders(8)})`, feedbackToParams(entry));
  }
  async feedbackStats() {
    const r = await this.pool.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE helpful IS TRUE)::int AS helpful FROM ${this.t('feedback')}`
    );
    return { total: r.rows[0].total, helpfulCount: r.rows[0].helpful };
  }

  // ---------- health diary ----------
  async getHealthDiary(userId: string) {
    const r = await this.pool.query(`SELECT data, updated_at FROM ${this.t('health_diaries')} WHERE user_id = $1`, [userId]);
    return r.rowCount ? { data: r.rows[0].data, updatedAt: Number(r.rows[0].updated_at) } : null;
  }
  async putHealthDiary(userId: string, record: HealthDiaryRecord) {
    await this.pool.query(
      `INSERT INTO ${this.t('health_diaries')} (user_id, data, updated_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
      [userId, JSON.stringify(record.data), record.updatedAt]
    );
  }
  async deleteHealthDiary(userId: string) {
    await this.pool.query(`DELETE FROM ${this.t('health_diaries')} WHERE user_id = $1`, [userId]);
  }
  // Consent lives in the account profile. All three operations lock the account row first, so a write
  // and a revocation are strictly ordered: a write after the revocation sees no consent and is refused.
  async grantHealthDiaryConsent(userId: string, consent: HealthDiaryConsent) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT profile FROM ${this.t('users')} WHERE id = $1 FOR UPDATE`, [userId]);
      if (!r.rowCount) return false;
      if (r.rows[0].profile?.healthDiaryConsent) return true;
      await c.query(
        `UPDATE ${this.t('users')} SET profile = jsonb_set(profile, '{healthDiaryConsent}', $2::jsonb, true), row_updated_at = now() WHERE id = $1`,
        [userId, JSON.stringify(consent)]
      );
      return true;
    });
  }
  async putHealthDiaryWithConsent(userId: string, record: HealthDiaryRecord) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT profile FROM ${this.t('users')} WHERE id = $1 FOR UPDATE`, [userId]);
      if (!r.rowCount) return 'no_user' as const;
      if (!r.rows[0].profile?.healthDiaryConsent) return 'no_consent' as const;
      await c.query(
        `INSERT INTO ${this.t('health_diaries')} (user_id, data, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [userId, JSON.stringify(record.data), record.updatedAt]
      );
      return 'ok' as const;
    });
  }
  async revokeHealthDiaryConsent(userId: string) {
    return this.tx(async (c) => {
      const r = await c.query(`SELECT 1 FROM ${this.t('users')} WHERE id = $1 FOR UPDATE`, [userId]);
      if (!r.rowCount) return false;
      await c.query(`DELETE FROM ${this.t('health_diaries')} WHERE user_id = $1`, [userId]);
      await c.query(
        `UPDATE ${this.t('users')} SET profile = profile - 'healthDiaryConsent', row_updated_at = now() WHERE id = $1`,
        [userId]
      );
      return true;
    });
  }

  // ---------- backup / restore ----------
  async exportSnapshot(): Promise<StoreSnapshot> {
    // REPEATABLE READ gives one consistent point-in-time view across all tables.
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const q = async (sql: string) => (await c.query(sql)).rows;
      const snapshot: StoreSnapshot = {
        format: 'vnuchok-snapshot',
        version: 1,
        createdAt: Date.now(),
        source: 'postgres',
        users: (await q(`SELECT ${USER_COLUMNS} FROM ${this.t('users')} ORDER BY created_at, id`)).map(rowToUser),
        sessions: (await q(`SELECT token_hash, user_id, expires_at FROM ${this.t('sessions')} ORDER BY token_hash`)).map((r) => ({
          tokenHash: r.token_hash,
          userId: r.user_id,
          expiresAt: Number(r.expires_at),
        })),
        conversations: (
          await q(`SELECT id, user_id, title, messages, updated_at FROM ${this.t('conversations')} ORDER BY user_id, id`)
        ).map((r) => ({ id: r.id, userId: r.user_id, title: r.title, messages: r.messages, updatedAt: Number(r.updated_at) })),
        familyLinks: (await q(`SELECT ${FAMILY_COLUMNS} FROM ${this.t('family_links')} ORDER BY id`)).map(rowToFamily),
        videoRooms: (await q(`SELECT ${ROOM_COLUMNS} FROM ${this.t('video_rooms')} ORDER BY id`)).map(rowToRoom),
        suggestions: (await q(`SELECT ${SUGGESTION_COLUMNS} FROM ${this.t('suggestions')} ORDER BY id`)).map(rowToSuggestion),
        feedback: (await q(`SELECT ${FEEDBACK_COLUMNS} FROM ${this.t('feedback')} ORDER BY id`)).map(rowToFeedback),
        tombstones: (await q(`SELECT id_hash, deleted_at FROM ${this.t('account_tombstones')} ORDER BY id_hash`)).map((r) => ({
          idHash: r.id_hash,
          deletedAt: Number(r.deleted_at),
        })),
        healthDiaries: (await q(`SELECT user_id, data, updated_at FROM ${this.t('health_diaries')} ORDER BY user_id`)).map((r) => ({
          userId: r.user_id,
          data: r.data,
          updatedAt: Number(r.updated_at),
        })),
        aiProfiles: (await q(`SELECT user_id, data, updated_at FROM ${this.t('ai_profiles')} ORDER BY user_id`)).map((r) => ({
          userId: r.user_id,
          data: r.data,
          updatedAt: Number(r.updated_at),
        })),
      };
      await c.query('COMMIT');
      return snapshot;
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }

  async isEmpty() {
    const r = await this.pool.query(
      `SELECT (SELECT count(*) FROM ${this.t('users')})
            + (SELECT count(*) FROM ${this.t('family_links')})
            + (SELECT count(*) FROM ${this.t('video_rooms')})
            + (SELECT count(*) FROM ${this.t('feedback')})
            + (SELECT count(*) FROM ${this.t('suggestions')} WHERE id NOT LIKE 'sug\\_seed\\_%') AS n`
    );
    return Number(r.rows[0].n) === 0;
  }

  async importSnapshot(snapshot: StoreSnapshot): Promise<ImportReport> {
    const report = emptyImportReport();
    await this.tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`vnuchok-restore:${this.schema}`]);
      const n = await c.query(
        `SELECT (SELECT count(*) FROM ${this.t('users')}) + (SELECT count(*) FROM ${this.t('family_links')})
              + (SELECT count(*) FROM ${this.t('suggestions')} WHERE id NOT LIKE 'sug\\_seed\\_%') AS n`
      );
      if (Number(n.rows[0].n) !== 0) throw new Error('target_not_empty');
      await c.query(`DELETE FROM ${this.t('suggestions')}`); // only seed rows can be here
      for (const u of snapshot.users) {
        await c.query(`INSERT INTO ${this.t('users')} (${USER_COLUMNS}) VALUES (${placeholders(16)})`, userToParams(u));
        report.imported.users++;
      }
      for (const s of snapshot.sessions) {
        await c.query(
          `INSERT INTO ${this.t('sessions')} (token_hash, user_id, expires_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [s.tokenHash, s.userId, s.expiresAt]
        );
        report.imported.sessions++;
      }
      for (const cv of snapshot.conversations) {
        await c.query(
          `INSERT INTO ${this.t('conversations')} (user_id, id, title, messages, updated_at) VALUES ($1, $2, $3, $4, $5)`,
          [cv.userId, cv.id, cv.title, JSON.stringify(cv.messages), cv.updatedAt]
        );
        report.imported.conversations++;
      }
      for (const l of snapshot.familyLinks) {
        await c.query(`INSERT INTO ${this.t('family_links')} (${FAMILY_COLUMNS}) VALUES (${placeholders(12)})`, familyToParams(l));
        report.imported.familyLinks++;
      }
      for (const r of snapshot.videoRooms) {
        await c.query(`INSERT INTO ${this.t('video_rooms')} (${ROOM_COLUMNS}) VALUES (${placeholders(8)})`, roomToParams(r));
        report.imported.videoRooms++;
      }
      for (const s of snapshot.suggestions) {
        await c.query(`INSERT INTO ${this.t('suggestions')} (${SUGGESTION_COLUMNS}) VALUES (${placeholders(15)})`, suggestionToParams(s));
        report.imported.suggestions++;
      }
      for (const f of snapshot.feedback) {
        await c.query(`INSERT INTO ${this.t('feedback')} (${FEEDBACK_COLUMNS}) VALUES (${placeholders(8)})`, feedbackToParams(f));
        report.imported.feedback++;
      }
      for (const t of snapshot.tombstones) {
        await c.query(
          `INSERT INTO ${this.t('account_tombstones')} (id_hash, deleted_at) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [t.idHash, t.deletedAt]
        );
        report.imported.tombstones++;
      }
      for (const d of snapshot.healthDiaries) {
        await c.query(`INSERT INTO ${this.t('health_diaries')} (user_id, data, updated_at) VALUES ($1, $2, $3)`, [
          d.userId,
          JSON.stringify(d.data),
          d.updatedAt,
        ]);
        report.imported.healthDiaries++;
      }
      for (const a of snapshot.aiProfiles ?? []) {
        await c.query(`INSERT INTO ${this.t('ai_profiles')} (user_id, data, updated_at) VALUES ($1, $2, $3)`, [a.userId, JSON.stringify(a.data), a.updatedAt]);
        report.imported.aiProfiles++;
      }
    });
    return report;
  }
}

export { normalizeUsername, isSeed };
