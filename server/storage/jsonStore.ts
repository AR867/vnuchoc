/**
 * JSON-file store — the original storage format of «Внучок», kept file-compatible.
 *
 * Suitable for development, tests and single-instance deployments with a persistent
 * volume (VNUCHOK_DATA_DIR). Not suitable for several instances writing at once.
 *
 * Every read-modify-write runs synchronously inside one call, so within one Node.js
 * process it cannot interleave with another request (no lost updates). Files are
 * written atomically (temp file + fsync + rename) with mode 0600.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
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
  TombstoneRecord,
} from './types.ts';
import { emptyImportReport, DELETED_AUTHOR_NAME, FAMILY_INVITE_TTL_MS } from './types.ts';

export class StorageCorruptedError extends Error {
  constructor(file: string) {
    super(`Storage file ${path.basename(file)} is unreadable; refusing to continue to avoid overwriting data.`);
  }
}

const normalize = (s: unknown) =>
  String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');

export const sha256Hex = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');

const isSeedSuggestion = (s: StoredSuggestion) => typeof s.id === 'string' && s.id.startsWith('sug_seed_');

export class JsonStore implements Store {
  readonly kind = 'json' as const;
  private readonly dir: string;
  private sessions = new Map<string, SessionRecord>();
  private challenges = new Map<string, ChallengeRecord>();

  constructor(dir: string) {
    this.dir = dir;
    this.loadSessions();
  }

  // ---------- file helpers ----------
  private file(name: string) {
    return path.join(this.dir, name);
  }

  /** Reads a JSON file. Missing → fallback. Unparseable → throws (never treated as empty). */
  private read<T>(name: string, fallback: T, validate: (v: unknown) => boolean): T {
    const full = this.file(name);
    if (!fs.existsSync(full)) return fallback;
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(full, 'utf-8'));
    } catch {
      throw new StorageCorruptedError(full);
    }
    if (!validate(parsed)) throw new StorageCorruptedError(full);
    return parsed as T;
  }

  private write(name: string, value: unknown) {
    const full = this.file(name);
    const tmp = `${full}.${process.pid}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeSync(fd, JSON.stringify(value, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, full);
  }

  private isObj = (v: unknown) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  private isArr = (v: unknown) => Array.isArray(v);

  private users(): Record<string, StoredUser> {
    return this.read<Record<string, StoredUser>>('users.json', {}, this.isObj);
  }
  private saveUsers(users: Record<string, StoredUser>) {
    this.write('users.json', users);
  }
  private conversations(): StoredConversation[] {
    return this.read<StoredConversation[]>('conversations.json', [], this.isArr);
  }
  private family(): StoredFamilyLink[] {
    return this.read<StoredFamilyLink[]>('family.json', [], this.isArr);
  }
  private rooms(): StoredVideoRoom[] {
    return this.read<StoredVideoRoom[]>('video_rooms.json', [], this.isArr);
  }
  private suggestions(): StoredSuggestion[] {
    return this.read<StoredSuggestion[]>('suggestions.json', [], this.isArr);
  }
  private feedback(): StoredFeedback[] {
    return this.read<StoredFeedback[]>('feedback.json', [], this.isArr);
  }
  private tombstones(): TombstoneRecord[] {
    return this.read<TombstoneRecord[]>('account_tombstones.json', [], this.isArr);
  }
  private diaries(): Record<string, HealthDiaryRecord> {
    return this.read<Record<string, HealthDiaryRecord>>('health_diaries.json', {}, this.isObj);
  }
  private aiProfiles(): Record<string, { data: unknown; updatedAt: number }> {
    return this.read<Record<string, { data: unknown; updatedAt: number }>>('ai_profiles.json', {}, this.isObj);
  }

  private loadSessions() {
    const raw = this.read<Record<string, SessionRecord>>('sessions.json', {}, this.isObj);
    const now = Date.now();
    for (const [token, entry] of Object.entries(raw)) {
      if (entry && entry.userId && entry.expiresAt > now) this.sessions.set(token, entry);
    }
  }
  private saveSessions() {
    const now = Date.now();
    const out: Record<string, SessionRecord> = {};
    for (const [t, e] of this.sessions) {
      if (e.expiresAt > now) out[t] = e;
      else this.sessions.delete(t);
    }
    this.write('sessions.json', out);
  }

  // ---------- lifecycle ----------
  async close() {}

  async healthCheck() {
    try {
      fs.accessSync(this.dir, fs.constants.R_OK | fs.constants.W_OK);
      this.users();
      return { ok: true, detail: 'json storage readable' };
    } catch (err: any) {
      return { ok: false, detail: err instanceof StorageCorruptedError ? 'corrupted file' : 'directory not accessible' };
    }
  }

  // ---------- users ----------
  async getUserById(id: string) {
    const u = this.users()[id];
    return u && typeof u === 'object' ? u : null;
  }

  async getUserByUsername(normalizedUsername: string) {
    // First match in file order — the same rule the server has always used.
    return Object.values(this.users()).find((u) => normalize(u?.username) === normalizedUsername) || null;
  }

  async createUser(user: StoredUser): Promise<CreateUserResult> {
    const users = this.users();
    if (Object.prototype.hasOwnProperty.call(users, user.id)) return 'id_taken';
    const n = normalize(user.username);
    if (Object.values(users).some((u) => normalize(u?.username) === n)) return 'username_taken';
    users[user.id] = user;
    this.saveUsers(users);
    return 'ok';
  }

  async updateUser(id: string, mutator: Mutator<StoredUser>) {
    const users = this.users();
    const current = users[id];
    if (!current) return null;
    const copy: StoredUser = structuredClone(current);
    if (mutator(copy) === false) return current;
    users[id] = copy;
    this.saveUsers(users);
    return copy;
  }

  async deleteUserCascade(id: string, tombstoneHash: string) {
    const users = this.users();
    delete users[id];
    this.saveUsers(users);
    const t = this.tombstones();
    t.push({ idHash: tombstoneHash, deletedAt: Date.now() });
    this.write('account_tombstones.json', t.slice(-50000));
    this.write('video_rooms.json', this.rooms().filter((r) => r.hostUserId !== id));
    this.anonymizeTickets((uid) => uid === id);
    this.write('conversations.json', this.conversations().filter((c) => c.userId !== id));
    this.write('family.json', this.family().filter((l) => l.primaryUserId !== id && l.helperUserId !== id));
    const diaries = this.diaries();
    if (diaries[id]) {
      delete diaries[id];
      this.write('health_diaries.json', diaries);
    }
    const ai = this.aiProfiles();
    if (ai[id]) {
      delete ai[id];
      this.write('ai_profiles.json', ai);
    }
    for (const [t2, s] of this.sessions) if (s.userId === id) this.sessions.delete(t2);
    for (const [t3, c] of this.challenges) if (c.userId === id) this.challenges.delete(t3);
    this.saveSessions();
  }

  async isTombstoned(idHash: string) {
    return this.tombstones().some((t) => t.idHash === idHash);
  }

  /** Private tickets of a deleted person are removed; public suggestions lose the link, the name and the screenshot. */
  private anonymizeTickets(isGone: (userId: string) => boolean): number {
    const all = this.suggestions();
    let n = 0;
    const kept = all.filter((t) => {
      if (typeof t.userId === 'string' && isGone(t.userId) && t.isPrivateTicket === true) {
        n++;
        return false;
      }
      return true;
    });
    for (const t of kept) {
      if (typeof t.userId === 'string' && isGone(t.userId)) {
        delete t.userId;
        delete t.screenshotDataUrl;
        t.authorName = DELETED_AUTHOR_NAME;
        n++;
      }
    }
    if (n) this.write('suggestions.json', kept);
    return n;
  }

  async findUserIdsByIdHashes(idHashes: ReadonlySet<string>) {
    return Object.keys(this.users()).filter((id) => idHashes.has(sha256Hex(id)));
  }

  async purgeDeletedLeftovers(deleted: ReadonlyMap<string, number>) {
    const users = this.users();
    // Only ids of accounts that no longer exist: a living account is deleted through deleteUserCascade.
    const gone = (id: unknown) => typeof id === 'string' && !Object.prototype.hasOwnProperty.call(users, id) && deleted.has(sha256Hex(id));
    let leftovers = 0;
    const filter = <T,>(name: string, list: T[], drop: (x: T) => boolean) => {
      const kept = list.filter((x) => !drop(x));
      if (kept.length !== list.length) {
        leftovers += list.length - kept.length;
        this.write(name, kept);
      }
    };
    leftovers += this.anonymizeTickets((uid) => gone(uid));
    filter('video_rooms.json', this.rooms(), (r) => gone(r.hostUserId));
    filter('conversations.json', this.conversations(), (c) => gone(c.userId));
    filter('family.json', this.family(), (l) => gone(l.primaryUserId) || gone(l.helperUserId));
    const diaries = this.diaries();
    let diaryChanged = false;
    for (const id of Object.keys(diaries)) {
      if (gone(id)) {
        delete diaries[id];
        diaryChanged = true;
        leftovers++;
      }
    }
    if (diaryChanged) this.write('health_diaries.json', diaries);
    const aiAll = this.aiProfiles();
    let aiChanged = false;
    for (const id of Object.keys(aiAll)) {
      if (gone(id)) {
        delete aiAll[id];
        aiChanged = true;
        leftovers++;
      }
    }
    if (aiChanged) this.write('ai_profiles.json', aiAll);
    let sessionsChanged = false;
    for (const [t, s] of this.sessions) if (gone(s.userId)) { this.sessions.delete(t); sessionsChanged = true; leftovers++; }
    for (const [t, c] of this.challenges) if (gone(c.userId)) this.challenges.delete(t);
    if (sessionsChanged) this.saveSessions();
    const tomb = this.tombstones();
    const have = new Set(tomb.map((t) => t.idHash));
    let tombstonesAdded = 0;
    for (const [idHash, at] of deleted) {
      if (!have.has(idHash)) {
        tomb.push({ idHash, deletedAt: at || Date.now() });
        tombstonesAdded++;
      }
    }
    if (tombstonesAdded) this.write('account_tombstones.json', tomb.slice(-50000));
    return { leftovers, tombstonesAdded };
  }

  async userStats() {
    const list = Object.values(this.users());
    return { total: list.length, recovered: list.filter((u) => u?.recoveredAt).length };
  }

  // ---------- sessions & challenges ----------
  async createSession(token: string, record: SessionRecord) {
    this.sessions.set(token, record);
    this.saveSessions();
  }
  async getSession(token: string) {
    return this.sessions.get(token) || null;
  }
  async deleteSession(token: string) {
    if (this.sessions.delete(token)) this.saveSessions();
  }
  async deleteUserSessions(userId: string, keepToken?: string) {
    let n = 0;
    for (const [token, s] of this.sessions) {
      if (s.userId === userId && token !== keepToken) {
        this.sessions.delete(token);
        n++;
      }
    }
    for (const [token, c] of this.challenges) if (c.userId === userId) this.challenges.delete(token);
    if (n) this.saveSessions();
    return n;
  }
  async countActiveSessions(now: number) {
    let n = 0;
    for (const s of this.sessions.values()) if (s.expiresAt > now) n++;
    return n;
  }
  async createChallenge(token: string, record: ChallengeRecord) {
    const now = Date.now();
    for (const [k, v] of this.challenges) if (now > v.expiresAt) this.challenges.delete(k);
    this.challenges.set(token, { ...record });
  }
  async getChallenge(token: string) {
    const c = this.challenges.get(token);
    return c ? { ...c } : null;
  }
  async recordChallengeFailure(token: string) {
    const c = this.challenges.get(token);
    if (!c) return 0;
    c.failures += 1;
    return c.failures;
  }
  async deleteChallenge(token: string) {
    this.challenges.delete(token);
  }

  // ---------- conversations ----------
  async listConversations(userId: string) {
    return this.conversations()
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async upsertConversation(conversation: StoredConversation) {
    const list = this.conversations();
    const idx = list.findIndex((c) => c.id === conversation.id && c.userId === conversation.userId);
    if (idx !== -1) list[idx] = conversation;
    else list.unshift(conversation);
    this.write('conversations.json', list);
  }
  async deleteConversation(userId: string, id: string) {
    this.write('conversations.json', this.conversations().filter((c) => !(c.id === id && c.userId === userId)));
  }
  async deleteAllConversations(userId: string) {
    this.write('conversations.json', this.conversations().filter((c) => c.userId !== userId));
  }
  async countConversations() {
    return this.conversations().length;
  }

  // ---------- family ----------
  async listFamilyLinksForUser(userId: string) {
    return this.family().filter(
      (l) => l.status !== 'revoked' && (l.primaryUserId === userId || l.helperUserId === userId)
    );
  }
  async getFamilyLink(id: string) {
    return this.family().find((l) => l.id === id) || null;
  }
  async findPendingInviteByPrimary(userId: string) {
    return this.family().find((l) => l.primaryUserId === userId && l.status === 'pending') || null;
  }
  async createFamilyLink(link: StoredFamilyLink) {
    const all = this.family();
    all.unshift(link);
    this.write('family.json', all);
  }
  async acceptFamilyInvite(code: string, helperId: string, helperUsername: string, now: number): Promise<AcceptInviteResult> {
    const all = this.family();
    const target = all.find((l) => String(l.inviteCode).toUpperCase() === code && l.status === 'pending');
    if (!target) return { status: 'not_found' };
    if (now - target.createdAt > FAMILY_INVITE_TTL_MS) return { status: 'expired' };
    if (target.primaryUserId === helperId) return { status: 'self_invite' };
    target.helperUserId = helperId;
    target.helperUsername = helperUsername;
    target.status = 'active';
    target.updatedAt = now;
    this.write('family.json', all);
    return { status: 'ok', link: target };
  }
  async updateFamilyLink(id: string, mutator: Mutator<StoredFamilyLink>) {
    const all = this.family();
    const idx = all.findIndex((l) => l.id === id);
    if (idx === -1) return null;
    const copy = structuredClone(all[idx]);
    if (mutator(copy) === false) return all[idx];
    all[idx] = copy;
    this.write('family.json', all);
    return copy;
  }
  async activeCircleUserIds(userId: string) {
    const ids = new Set<string>([userId]);
    for (const l of this.family()) {
      if (l.status !== 'active') continue;
      if (l.primaryUserId === userId && l.helperUserId) ids.add(l.helperUserId);
      if (l.helperUserId === userId) ids.add(l.primaryUserId);
    }
    return ids;
  }
  async countFamilyLinks() {
    return this.family().length;
  }

  // ---------- video rooms ----------
  async createVideoRoom(room: StoredVideoRoom) {
    const all = this.rooms();
    all.unshift(room);
    this.write('video_rooms.json', all.slice(0, 100));
  }
  async listVideoRoomsByHosts(hostIds: string[], limit: number) {
    const set = new Set(hostIds);
    return this.rooms()
      .filter((r) => Boolean(r.hostUserId) && set.has(r.hostUserId as string))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }

  // ---------- suggestions ----------
  async ensureSuggestionsSeeded(defaults: StoredSuggestion[]) {
    if (this.suggestions().length === 0 && defaults.length > 0) this.write('suggestions.json', defaults);
  }
  async listSuggestions() {
    return this.suggestions().sort((a, b) => b.createdAt - a.createdAt);
  }
  async createSuggestion(item: StoredSuggestion, limits: SuggestionLimits): Promise<CreateSuggestionResult> {
    const all = this.suggestions();
    if (all.length >= limits.maxTotal) return { status: 'quota_exceeded', scope: 'total' };
    if (item.userId) {
      if (all.filter((s) => s.userId === item.userId).length >= limits.maxPerUser) {
        return { status: 'quota_exceeded', scope: 'user' };
      }
    } else if (all.filter((s) => !s.userId && !isSeedSuggestion(s)).length >= limits.maxAnonymous) {
      return { status: 'quota_exceeded', scope: 'anonymous' };
    }
    all.unshift(item);
    this.write('suggestions.json', all);
    return { status: 'ok' };
  }
  async updateSuggestion(id: string, mutator: Mutator<StoredSuggestion>) {
    const all = this.suggestions();
    const idx = all.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const copy = structuredClone(all[idx]);
    if (mutator(copy) === false) return all[idx];
    all[idx] = copy;
    this.write('suggestions.json', all);
    return copy;
  }
  async deleteSuggestion(id: string) {
    this.write('suggestions.json', this.suggestions().filter((s) => s.id !== id));
  }
  async countSuggestions() {
    return this.suggestions().length;
  }

  // ---------- feedback ----------
  async addFeedback(entry: StoredFeedback) {
    const list = this.feedback();
    list.push(entry);
    this.write('feedback.json', list);
  }
  async feedbackStats() {
    const list = this.feedback();
    return { total: list.length, helpfulCount: list.filter((x) => x.helpful === true).length };
  }

  // ---------- assistant data ----------
  async getAiProfile(userId: string) {
    return this.aiProfiles()[userId] || null;
  }
  async putAiProfile(userId: string, record: { data: unknown; updatedAt: number }, expected: number | null) {
    if (!this.users()[userId]) return 'no_user' as const;
    const all = this.aiProfiles();
    const cur = all[userId];
    if ((cur?.updatedAt ?? null) !== expected) return 'conflict' as const;
    // updatedAt grows on every write, so compare-and-set cannot mistake two different writes for one
    all[userId] = { data: record.data, updatedAt: Math.max(record.updatedAt, (cur?.updatedAt ?? 0) + 1) };
    this.write('ai_profiles.json', all);
    return 'ok' as const;
  }
  async deleteAiProfile(userId: string) {
    const all = this.aiProfiles();
    if (all[userId]) {
      delete all[userId];
      this.write('ai_profiles.json', all);
    }
  }

  // ---------- health diary ----------
  async getHealthDiary(userId: string) {
    return this.diaries()[userId] || null;
  }
  async putHealthDiary(userId: string, record: HealthDiaryRecord) {
    const all = this.diaries();
    all[userId] = record;
    this.write('health_diaries.json', all);
  }
  async deleteHealthDiary(userId: string) {
    const all = this.diaries();
    if (all[userId]) {
      delete all[userId];
      this.write('health_diaries.json', all);
    }
  }
  // Each of these runs synchronously inside one call, so within the process no other request can
  // interleave between the consent check and the write.
  async grantHealthDiaryConsent(userId: string, consent: HealthDiaryConsent) {
    const users = this.users();
    const u = users[userId];
    if (!u) return false;
    if (!u.healthDiaryConsent) {
      u.healthDiaryConsent = consent;
      this.saveUsers(users);
    }
    return true;
  }
  async putHealthDiaryWithConsent(userId: string, record: HealthDiaryRecord) {
    const u = this.users()[userId];
    if (!u) return 'no_user' as const;
    if (!u.healthDiaryConsent) return 'no_consent' as const;
    const all = this.diaries();
    all[userId] = record;
    this.write('health_diaries.json', all);
    return 'ok' as const;
  }
  async revokeHealthDiaryConsent(userId: string) {
    const users = this.users();
    const u = users[userId];
    if (!u) return false;
    // Data first, consent second: an interruption can only leave a consent without data (harmless),
    // never data without a consent.
    await this.deleteHealthDiary(userId);
    if (u.healthDiaryConsent) {
      delete u.healthDiaryConsent;
      this.saveUsers(users);
    }
    return true;
  }

  // ---------- backup / restore ----------
  async exportSnapshot(): Promise<StoreSnapshot> {
    const rawSessions = this.read<Record<string, SessionRecord>>('sessions.json', {}, this.isObj);
    return {
      format: 'vnuchok-snapshot',
      version: 1,
      createdAt: Date.now(),
      source: 'json',
      users: Object.values(this.users()),
      sessions: Object.entries(rawSessions).map(([token, s]) => ({
        tokenHash: sha256Hex(token),
        userId: s.userId,
        expiresAt: s.expiresAt,
      })),
      conversations: this.conversations(),
      familyLinks: this.family(),
      videoRooms: this.rooms(),
      suggestions: this.suggestions(),
      feedback: this.feedback(),
      tombstones: this.tombstones(),
      healthDiaries: Object.entries(this.diaries()).map(([userId, r]) => ({ userId, data: r.data, updatedAt: r.updatedAt })),
      aiProfiles: Object.entries(this.aiProfiles()).map(([userId, r]) => ({ userId, data: r.data, updatedAt: r.updatedAt })),
    };
  }

  async isEmpty() {
    return (
      Object.keys(this.users()).length === 0 &&
      this.conversations().length === 0 &&
      this.family().length === 0 &&
      this.rooms().length === 0 &&
      this.feedback().length === 0 &&
      this.suggestions().filter((s) => !isSeedSuggestion(s)).length === 0 &&
      Object.keys(this.diaries()).length === 0 &&
      Object.keys(this.aiProfiles()).length === 0
    );
  }

  async importSnapshot(snapshot: StoreSnapshot): Promise<ImportReport> {
    if (!(await this.isEmpty())) throw new Error('target_not_empty');
    const report = emptyImportReport();
    const users: Record<string, StoredUser> = {};
    for (const u of snapshot.users) users[u.id] = u;
    this.saveUsers(users);
    report.imported.users = snapshot.users.length;
    this.write('conversations.json', snapshot.conversations);
    report.imported.conversations = snapshot.conversations.length;
    this.write('family.json', snapshot.familyLinks);
    report.imported.familyLinks = snapshot.familyLinks.length;
    this.write('video_rooms.json', snapshot.videoRooms);
    report.imported.videoRooms = snapshot.videoRooms.length;
    this.write('suggestions.json', snapshot.suggestions);
    report.imported.suggestions = snapshot.suggestions.length;
    this.write('feedback.json', snapshot.feedback);
    report.imported.feedback = snapshot.feedback.length;
    this.write('account_tombstones.json', snapshot.tombstones);
    report.imported.tombstones = snapshot.tombstones.length;
    const diaries: Record<string, HealthDiaryRecord> = {};
    for (const d of snapshot.healthDiaries) diaries[d.userId] = { data: d.data, updatedAt: d.updatedAt };
    this.write('health_diaries.json', diaries);
    report.imported.healthDiaries = snapshot.healthDiaries.length;
    const aiProfiles: Record<string, { data: unknown; updatedAt: number }> = {};
    for (const a of snapshot.aiProfiles ?? []) aiProfiles[a.userId] = { data: a.data, updatedAt: a.updatedAt };
    this.write('ai_profiles.json', aiProfiles);
    report.imported.aiProfiles = (snapshot.aiProfiles ?? []).length;
    // Session tokens exist in snapshots only as hashes; the JSON format needs clear tokens,
    // so people simply sign in again after a restore into JSON storage.
    report.skipped.sessions_hash_only = snapshot.sessions.length;
    return report;
  }
}
