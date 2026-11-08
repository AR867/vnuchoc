/**
 * Synthetic JSON data set for the migration / backup test stand.
 * All people are fictional («Тест …»). Never use real data for experiments.
 *
 * The set deliberately contains anomalies the migration must detect:
 *   - a duplicate account name (different case/spaces/ё)       → quarantined, first one kept
 *   - an account with a malformed password hash                 → quarantined
 *   - an account stored under a key that differs from its id    → quarantined
 *   - a non-object account record                               → quarantined
 *   - conversations / family links / rooms of missing accounts  → quarantined (orphans)
 *   - a duplicate conversation and a duplicate pending invite code
 *   - expired sessions and sessions of missing accounts         → skipped
 *   - a ticket whose owner no longer exists                     → kept, owner link removed
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const scrypt = (pw: string, salt: string) => crypto.scryptSync(pw, salt, 64).toString('hex');
const hex = (n: number) => crypto.randomBytes(n).toString('hex');

export interface SyntheticExpectations {
  validUsers: number;
  quarantinedUsers: number;
  passwords: Record<string, string>; // username → password (synthetic)
  validSessions: number;
  validConversations: number;
  validFamilyLinks: number;
  validRooms: number;
  suggestions: number;
  feedback: number;
  tombstones: number;
}

export function writeSyntheticDataSet(dir: string, opts: { users?: number; now?: number } = {}): SyntheticExpectations {
  const now = opts.now ?? Date.now();
  const n = Math.max(6, opts.users ?? 25);
  fs.mkdirSync(dir, { recursive: true });

  const users: Record<string, any> = {};
  const passwords: Record<string, string> = {};
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `usr_${now - 1_000_000 + i}_${hex(4)}`;
    const salt = hex(16);
    const password = `synthetic-pass-${i}`;
    const username = `Тест Пользователь ${i}`;
    const u: any = {
      id,
      username,
      passwordHash: scrypt(password, salt),
      salt,
      createdAt: now - 1_000_000 + i,
      favorites: i % 2 ? ['gosuslugi-register'] : [],
      settings: { fontSize: i % 3 ? 'normal' : 'large', contrast: i % 4 === 0 },
      completedLessons: i % 5 === 0 ? ['lesson-1'] : [],
      reminders: [{ id: `r${i}`, title: 'Принять таблетку', time: '09:00' }],
      notifications: [],
      someFutureField: { keptAsIs: true },
    };
    if (i % 4 === 0) {
      u.twoFactorEnabled = true;
      u.twoFactorSecret = 'JBSWY3DPEHPK3PXP';
      u.twoFactorBackupCodes = ['123456', '654321'];
    }
    if (i === 1) {
      u.isAdmin = true;
      u.adminGrantedAt = now - 5000;
    }
    if (i === 2) {
      u.recoveredAt = now - 2000;
      u.recoveryMethod = 'legacy_reregistration';
    }
    users[id] = u;
    passwords[username] = password;
    ids.push(id);
  }
  // --- anomalies ---
  const dupId = `usr_${now}_${hex(4)}`;
  users[dupId] = { ...users[ids[0]], id: dupId, username: `  тест   ПОЛЬЗОВАТЕЛЬ 0 ` }; // same normalised name as #0
  const badHashId = `usr_${now + 1}_${hex(4)}`;
  users[badHashId] = { id: badHashId, username: 'Тест Сломанный Хеш', passwordHash: 'not-a-hash', salt: hex(16), createdAt: now, favorites: [] };
  users[`usr_${now + 2}_${hex(4)}`] = { ...users[ids[1]], id: `usr_${now + 3}_${hex(4)}`, username: 'Тест Ключ Не Совпадает' };
  users[`usr_${now + 4}_${hex(4)}`] = 'это не объект';
  const quarantinedUsers = 4;
  const missingUser = `usr_${now + 99}_${hex(4)}`;

  const sessions: Record<string, any> = {};
  let validSessions = 0;
  for (let i = 0; i < 6; i++) {
    sessions[hex(32)] = { userId: ids[i], expiresAt: now + 86_400_000 };
    validSessions++;
  }
  sessions[hex(32)] = { userId: ids[0], expiresAt: now - 1000 }; // expired
  sessions[hex(32)] = { userId: missingUser, expiresAt: now + 86_400_000 }; // orphan

  const conversations: any[] = [];
  for (let i = 0; i < 8; i++) {
    conversations.push({
      id: `convo_${i}`,
      userId: ids[i % n],
      title: `Разговор ${i}`,
      messages: [
        { role: 'user', text: `Тестовый вопрос ${i}`, timestamp: now - 1000 },
        { role: 'bot', text: `Тестовый ответ ${i}`, timestamp: now - 900, relatedInstructions: [] },
      ],
      updatedAt: now - 500 + i,
    });
  }
  const validConversations = conversations.length;
  conversations.push({ ...conversations[0], title: 'дубликат' }); // duplicate (user,id)
  conversations.push({ id: 'convo_orphan', userId: missingUser, title: 'сирота', messages: [], updatedAt: now });

  const family: any[] = [
    {
      id: `fam_${now}_a1`,
      inviteCode: 'FAM-AAAAAA',
      primaryUserId: ids[0],
      primaryUsername: users[ids[0]].username,
      helperUserId: ids[1],
      helperUsername: users[ids[1]].username,
      status: 'active',
      permissions: { allowAccessibilitySettings: true, allowShareInstructions: true },
      sharedInstructions: [{ id: 'fitem_1', type: 'tip', instructionId: 'fitem_1', title: 'Совет', sharedBy: users[ids[1]].username, status: 'pending', sharedAt: now }],
      createdAt: now - 100,
      updatedAt: now - 50,
    },
    {
      id: `fam_${now}_p1`,
      inviteCode: 'FAM-BBBBBB',
      primaryUserId: ids[2],
      primaryUsername: users[ids[2]].username,
      status: 'pending',
      permissions: { allowAccessibilitySettings: true, allowShareInstructions: true },
      sharedInstructions: [],
      createdAt: now - 90,
      updatedAt: now - 90,
    },
    {
      id: `fam_${now}_r1`,
      inviteCode: 'FAM-CCCCCC',
      primaryUserId: ids[3],
      primaryUsername: users[ids[3]].username,
      helperUserId: ids[4],
      helperUsername: users[ids[4]].username,
      status: 'revoked',
      permissions: { allowAccessibilitySettings: false, allowShareInstructions: true },
      sharedInstructions: [],
      createdAt: now - 80,
      updatedAt: now - 70,
    },
  ];
  const validFamilyLinks = family.length;
  family.push({ ...family[1], id: `fam_${now}_p2`, inviteCode: 'fam-bbbbbb' }); // duplicate pending code
  family.push({ ...family[0], id: `fam_${now}_o1`, inviteCode: 'FAM-DDDDDD', helperUserId: missingUser }); // orphan helper

  const rooms: any[] = [
    { id: `vroom_${now}_1`, roomCode: 'FAM-VIDEO-111111', title: 'Созвон', hostUsername: users[ids[0]].username, hostUserId: ids[0], jitsiRoomName: `VnuchokFamilyCare_${hex(16)}`, jitsiUrl: `https://meet.jit.si/VnuchokFamilyCare_${hex(16)}`, createdAt: now - 10 },
    { id: `vroom_${now}_2`, roomCode: 'FAM-VIDEO-222222', title: 'Старая анонимная', hostUsername: 'Родственник', jitsiRoomName: 'VnuchokFamilyCare_FAMVIDEO222222', jitsiUrl: 'https://meet.jit.si/VnuchokFamilyCare_FAMVIDEO222222', createdAt: now - 20 },
  ];
  const validRooms = rooms.length;
  rooms.push({ ...rooms[0], id: `vroom_${now}_3`, hostUserId: missingUser });

  const suggestions: any[] = [
    { id: 'sug_seed_1', category: 'feature', title: 'Пример', description: 'Пример описания', authorName: 'Тест', status: 'implemented', createdAt: now - 5000 },
    { id: `sug_${now}_1`, category: 'bug', title: 'Тестовая ошибка', description: 'Описание ошибки', authorName: users[ids[0]].username, userId: ids[0], ownerClientToken: 'fbtok_test_1234', isPrivateTicket: true, status: 'new', createdAt: now - 400, updatedAt: now - 400 },
    { id: `sug_${now}_2`, category: 'wish', title: 'Тестовая идея', description: 'Описание идеи', rating: 5, authorName: 'Гость', status: 'planned', createdAt: now - 300 },
    { id: `sug_${now}_3`, category: 'question', title: 'Вопрос без владельца', description: 'Описание вопроса', authorName: 'Удалённый', userId: missingUser, isPrivateTicket: true, status: 'new', createdAt: now - 200 },
  ];
  const feedback = [
    { id: `fb_${now}_1`, targetType: 'instruction', targetId: 'gosuslugi-register', helpful: true, category: 'helpful', createdAt: now - 100 },
    { id: `fb_${now}_2`, targetType: 'general', targetId: 'app', helpful: false, category: 'error_report', comment: 'Тестовый отзыв', createdAt: now - 90 },
  ];
  const tombstones = [{ idHash: crypto.createHash('sha256').update(`usr_deleted_${now}`).digest('hex'), deletedAt: now - 1000 }];

  const write = (f: string, v: unknown) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v, null, 2), { mode: 0o600 });
  write('users.json', users);
  write('sessions.json', sessions);
  write('conversations.json', conversations);
  write('family.json', family);
  write('video_rooms.json', rooms);
  write('suggestions.json', suggestions);
  write('feedback.json', feedback);
  write('account_tombstones.json', tombstones);

  return {
    validUsers: n,
    quarantinedUsers,
    passwords,
    validSessions,
    validConversations,
    validFamilyLinks,
    validRooms,
    suggestions: suggestions.length,
    feedback: feedback.length,
    tombstones: tombstones.length,
  };
}
