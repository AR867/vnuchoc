/**
 * Storage model and the Store interface shared by the JSON and PostgreSQL backends.
 *
 * The record shapes are exactly the shapes the server has always kept in data/*.json,
 * so the JSON backend stays file-compatible and the API responses do not change.
 */

export interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  createdAt: number;
  favorites: string[];
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorPendingSecret?: string;
  twoFactorBackupCodes?: string[];
  twoFactorPendingBackupCodes?: string[];
  /** Consent to keep a copy of the health diary in the account (recorded on the server). */
  healthDiaryConsent?: HealthDiaryConsent;
  isAdmin?: boolean;
  adminGrantedAt?: number;
  recoveredAt?: number;
  recoveryMethod?: 'sealed_token' | 'legacy_reregistration';
  settings?: Record<string, any>;
  completedLessons?: string[];
  reminders?: any[];
  readInstructionIds?: string[];
  completedQuizIds?: string[];
  lessonHistory?: any[];
  visitedVinniChat?: boolean;
  scamChecksCount?: number;
  notifications?: any[];
  /** Unknown fields from older or newer versions are preserved verbatim. */
  [extra: string]: any;
}

export interface SessionRecord {
  userId: string;
  expiresAt: number;
}

export interface ChallengeRecord {
  userId: string;
  remember: boolean;
  expiresAt: number;
  failures: number;
}

export interface ConversationMessage {
  role: 'user' | 'bot';
  text: string;
  timestamp?: number;
  [extra: string]: any;
}

export interface StoredConversation {
  id: string;
  userId: string;
  title: string;
  messages: ConversationMessage[];
  updatedAt: number;
}

export interface FamilySharedItem {
  id?: string;
  type?: 'instruction' | 'tip' | 'link' | 'lesson' | 'reminder';
  instructionId: string;
  title: string;
  sharedBy: string;
  note?: string;
  externalUrl?: string;
  lessonId?: string;
  reminderDate?: string;
  reminderTime?: string;
  status?: 'pending' | 'accepted' | 'declined';
  sharedAt: number;
}

export interface StoredFamilyLink {
  id: string;
  inviteCode: string;
  primaryUserId: string;
  primaryUsername: string;
  helperUserId?: string;
  helperUsername?: string;
  helperRole?: 'helper' | 'coordinator';
  status: 'pending' | 'active' | 'revoked';
  permissions: {
    /** Legacy: stored by earlier versions, never used. New links do not set it. */
    allowAccessibilitySettings?: boolean;
    allowShareInstructions: boolean;
    allowSharedReminders?: boolean;
    allowSendTips?: boolean;
  };
  sharedInstructions: FamilySharedItem[];
  createdAt: number;
  updatedAt: number;
}

export interface StoredVideoRoom {
  id: string;
  roomCode: string;
  title: string;
  hostUsername: string;
  hostUserId?: string;
  jitsiRoomName: string;
  jitsiUrl: string;
  createdAt: number;
}

export interface StoredSuggestion {
  id: string;
  category: string;
  title: string;
  description: string;
  rating?: number;
  authorName: string;
  userId?: string;
  ownerClientToken?: string;
  screenshotDataUrl?: string;
  isPrivateTicket?: boolean;
  status: string;
  adminNote?: string;
  createdAt: number;
  updatedAt?: number;
  [extra: string]: any;
}

export interface StoredFeedback {
  id: string;
  targetType: 'instruction' | 'scenario' | 'general';
  targetId: string;
  targetTitle?: string;
  helpful?: boolean;
  category?: 'helpful' | 'error_report' | 'new_topic';
  comment?: string;
  createdAt: number;
}

export interface HealthDiaryData {
  bloodPressure: any[];
  medications: any[];
}

export interface HealthDiaryConsent {
  at: number;
  version: string;
}

export interface HealthDiaryRecord {
  data: HealthDiaryData;
  updatedAt: number;
}

/**
 * What a ticket shows as its author once the person deleted the account.
 *  - PRIVATE tickets (a person writing to support) are deleted with the account: their text is personal data.
 *  - PUBLIC suggestions stay (other people may rely on them) but lose the link, the name and the screenshot. Words the
 *    person typed inside the text itself cannot be scrubbed automatically — the privacy text says so.
 */
export const DELETED_AUTHOR_NAME = 'Удалённый пользователь';

export interface TombstoneRecord {
  idHash: string;
  deletedAt: number;
}

/** Logical, backend-independent copy of every collection (used for backups and restore). */
export interface StoreSnapshot {
  format: 'vnuchok-snapshot';
  version: 1;
  createdAt: number;
  source: 'json' | 'postgres';
  users: StoredUser[];
  /** Session tokens are never exported in clear text — only SHA-256 hashes. */
  sessions: Array<{ tokenHash: string; userId: string; expiresAt: number }>;
  conversations: StoredConversation[];
  familyLinks: StoredFamilyLink[];
  videoRooms: StoredVideoRoom[];
  suggestions: StoredSuggestion[];
  feedback: StoredFeedback[];
  tombstones: TombstoneRecord[];
  healthDiaries: Array<{ userId: string; data: HealthDiaryData; updatedAt: number }>;
  /**
   * Vinni AI 2.0 data of each person (settings, memory, favourites…). Absent in backups made before this feature existed:
   * every reader treats a missing list as empty (see OPTIONAL_SNAPSHOT_COLLECTIONS).
   */
  aiProfiles?: Array<{ userId: string; data: unknown; updatedAt: number }>;
}

export type SnapshotCollection = Exclude<keyof StoreSnapshot, 'format' | 'version' | 'createdAt' | 'source'>;

export const SNAPSHOT_COLLECTIONS: SnapshotCollection[] = [
  'users',
  'sessions',
  'conversations',
  'familyLinks',
  'videoRooms',
  'suggestions',
  'feedback',
  'tombstones',
  'healthDiaries',
  'aiProfiles',
];

/** Collections that older backups do not have. Their absence is not a defect; they count as empty. */
export const OPTIONAL_SNAPSHOT_COLLECTIONS: SnapshotCollection[] = ['aiProfiles'];

export interface ImportReport {
  imported: Record<SnapshotCollection, number>;
  skipped: Record<string, number>;
}

export type CreateUserResult = 'ok' | 'username_taken' | 'id_taken';

/**
 * Storage quotas for tickets. Nothing is ever deleted to make room (audit H1): when a quota is
 * reached the NEW record is refused. Anonymous submissions have their own quota, so a flood of
 * anonymous requests can never block signed-in people or remove anyone's tickets.
 */
export interface SuggestionLimits {
  maxTotal: number;
  maxPerUser: number;
  maxAnonymous: number;
}

export type CreateSuggestionResult =
  | { status: 'ok' }
  | { status: 'quota_exceeded'; scope: 'total' | 'user' | 'anonymous' };

/** How long a family invitation can be accepted (audit SEC-09). A forgotten code stops working by itself. */
export const FAMILY_INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

export type AcceptInviteResult =
  | { status: 'ok'; link: StoredFamilyLink }
  | { status: 'not_found' }
  | { status: 'expired' }
  | { status: 'self_invite' };

/**
 * Mutators return `false` to abort without saving. They run inside the store's
 * atomic section (a transaction with a row lock in PostgreSQL, a process-wide
 * lock for JSON files), so read-modify-write cycles cannot lose updates.
 */
export type Mutator<T> = (current: T) => void | boolean;

export interface Store {
  readonly kind: 'json' | 'postgres';
  close(): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;

  // Users
  getUserById(id: string): Promise<StoredUser | null>;
  getUserByUsername(normalizedUsername: string): Promise<StoredUser | null>;
  createUser(user: StoredUser): Promise<CreateUserResult>;
  updateUser(id: string, mutator: Mutator<StoredUser>): Promise<StoredUser | null>;
  /** Deletes the account and everything that belongs to it, and records a tombstone, atomically. */
  deleteUserCascade(id: string, tombstoneHash: string): Promise<void>;
  isTombstoned(idHash: string): Promise<boolean>;
  /** Ids of the EXISTING accounts whose sha256(id) is in the set (used to finish interrupted deletions). */
  findUserIdsByIdHashes(idHashes: ReadonlySet<string>): Promise<string[]>;
  /**
   * Finishes interrupted deletions for accounts that are already gone: removes what is still left of them
   * (conversations, family links, rooms, diary, sessions) and makes sure the tombstone exists. Idempotent.
   */
  purgeDeletedLeftovers(deleted: ReadonlyMap<string, number>): Promise<{ leftovers: number; tombstonesAdded: number }>;
  userStats(): Promise<{ total: number; recovered: number }>;

  // Sessions and pending 2FA challenges
  createSession(token: string, record: SessionRecord): Promise<void>;
  getSession(token: string): Promise<SessionRecord | null>;
  deleteSession(token: string): Promise<void>;
  /** Ends every session and pending 2FA step of the account, except the one with `keepToken` (if given). Returns how many sessions ended. */
  deleteUserSessions(userId: string, keepToken?: string): Promise<number>;
  countActiveSessions(now: number): Promise<number>;
  createChallenge(token: string, record: ChallengeRecord): Promise<void>;
  getChallenge(token: string): Promise<ChallengeRecord | null>;
  /** Increments the failure counter and returns the new value (0 if the challenge is gone). */
  recordChallengeFailure(token: string): Promise<number>;
  deleteChallenge(token: string): Promise<void>;

  // Conversations (always scoped by owner)
  listConversations(userId: string): Promise<StoredConversation[]>;
  upsertConversation(conversation: StoredConversation): Promise<void>;
  deleteConversation(userId: string, id: string): Promise<void>;
  deleteAllConversations(userId: string): Promise<void>;
  countConversations(): Promise<number>;

  // Family circle
  listFamilyLinksForUser(userId: string): Promise<StoredFamilyLink[]>;
  getFamilyLink(id: string): Promise<StoredFamilyLink | null>;
  findPendingInviteByPrimary(userId: string): Promise<StoredFamilyLink | null>;
  createFamilyLink(link: StoredFamilyLink): Promise<void>;
  acceptFamilyInvite(code: string, helperId: string, helperUsername: string, now: number): Promise<AcceptInviteResult>;
  updateFamilyLink(id: string, mutator: Mutator<StoredFamilyLink>): Promise<StoredFamilyLink | null>;
  activeCircleUserIds(userId: string): Promise<Set<string>>;
  countFamilyLinks(): Promise<number>;

  // Video rooms
  createVideoRoom(room: StoredVideoRoom): Promise<void>;
  listVideoRoomsByHosts(hostIds: string[], limit: number): Promise<StoredVideoRoom[]>;

  // Suggestions / tickets
  ensureSuggestionsSeeded(defaults: StoredSuggestion[]): Promise<void>;
  listSuggestions(): Promise<StoredSuggestion[]>;
  /** Inserts the ticket unless a quota is reached. Never deletes existing tickets. */
  createSuggestion(item: StoredSuggestion, limits: SuggestionLimits): Promise<CreateSuggestionResult>;
  updateSuggestion(id: string, mutator: Mutator<StoredSuggestion>): Promise<StoredSuggestion | null>;
  deleteSuggestion(id: string): Promise<void>;
  countSuggestions(): Promise<number>;

  // Feedback
  addFeedback(entry: StoredFeedback): Promise<void>;
  feedbackStats(): Promise<{ total: number; helpfulCount: number }>;

  // Health diary (stored only with the user's explicit consent)
  getHealthDiary(userId: string): Promise<HealthDiaryRecord | null>;
  /** Low-level write without a consent check (backups, tests). The API uses putHealthDiaryWithConsent. */
  putHealthDiary(userId: string, record: HealthDiaryRecord): Promise<void>;
  deleteHealthDiary(userId: string): Promise<void>;
  /** Records the consent (keeps the original time if it is already given). False if the account is gone. */
  grantHealthDiaryConsent(userId: string, consent: HealthDiaryConsent): Promise<boolean>;
  /** Writes the copy only while the consent exists — checked and written atomically with revocation. */
  putHealthDiaryWithConsent(userId: string, record: HealthDiaryRecord): Promise<'ok' | 'no_consent' | 'no_user'>;
  /** Atomically deletes the copy and removes the consent. False if the account is gone. */
  revokeHealthDiaryConsent(userId: string): Promise<boolean>;

  // Assistant data of a person (one JSON document; encrypted by the application when AI_DATA_KEY is set)
  getAiProfile(userId: string): Promise<{ data: unknown; updatedAt: number } | null>;
  /** Compare-and-set: writes only if the stored updatedAt equals `expected` (null = nothing stored yet). */
  putAiProfile(userId: string, record: { data: unknown; updatedAt: number }, expected: number | null): Promise<'ok' | 'conflict' | 'no_user'>;
  deleteAiProfile(userId: string): Promise<void>;

  // Backup / restore
  exportSnapshot(): Promise<StoreSnapshot>;
  /** Imports into an EMPTY store only; refuses otherwise. Runs atomically where the backend allows. */
  importSnapshot(snapshot: StoreSnapshot): Promise<ImportReport>;
  isEmpty(): Promise<boolean>;
}

export function emptyImportReport(): ImportReport {
  return {
    imported: {
      users: 0,
      sessions: 0,
      conversations: 0,
      familyLinks: 0,
      videoRooms: 0,
      suggestions: 0,
      feedback: 0,
      tombstones: 0,
      healthDiaries: 0,
      aiProfiles: 0,
    },
    skipped: {},
  };
}
