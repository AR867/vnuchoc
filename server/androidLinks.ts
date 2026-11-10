/**
 * Digital Asset Links (Android) and Apple App Site Association: honest by construction.
 *
 * A link file that names an app which does not exist (an all-zero certificate fingerprint, a «TEAMID» placeholder)
 * is worse than no file: it looks configured and is not. So:
 *   - fingerprints and the iOS app id come from the environment (or a committed file that passes the same checks);
 *   - anything malformed or placeholder-like is dropped;
 *   - with nothing valid the answer is an EMPTY list — «no app is linked» — never an invented one.
 *
 *   ANDROID_APP_PACKAGE                  default ru.vnuchok.app
 *   ANDROID_APP_SHA256_FINGERPRINTS      comma/space separated, AA:BB:… (32 bytes) — from the Play App Signing page
 *   IOS_APP_ID                           TEAMID10CH.ru.vnuchok.app (only when an iOS app really exists)
 */
const FINGERPRINT_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const IOS_APP_ID_RE = /^[A-Z0-9]{10}\.[A-Za-z0-9][A-Za-z0-9.-]*$/;

/** A real SHA-256 certificate fingerprint is random: 32 equal bytes (00:00:…, FF:FF:…) is a placeholder. */
export function normalizeFingerprint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toUpperCase();
  if (!FINGERPRINT_RE.test(v)) return null;
  const bytes = v.split(':');
  if (bytes.every((b) => b === bytes[0])) return null;
  return v;
}

export interface AssetLinkStatement {
  relation: string[];
  target: { namespace: 'android_app'; package_name: string; sha256_cert_fingerprints: string[] };
}

export function buildAssetLinks(env: NodeJS.ProcessEnv, committed?: unknown): AssetLinkStatement[] {
  const pkg = (env.ANDROID_APP_PACKAGE || 'ru.vnuchok.app').trim();
  const fromEnv = String(env.ANDROID_APP_SHA256_FINGERPRINTS || '')
    .split(/[\s,;]+/)
    .map(normalizeFingerprint)
    .filter((x): x is string => x !== null);
  if (PACKAGE_RE.test(pkg) && fromEnv.length) {
    return [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: [...new Set(fromEnv)] } }];
  }
  return sanitizeAssetLinks(committed);
}

/** Keeps only statements that name a well-formed package with at least one real-looking fingerprint. */
export function sanitizeAssetLinks(input: unknown): AssetLinkStatement[] {
  if (!Array.isArray(input)) return [];
  const out: AssetLinkStatement[] = [];
  for (const st of input) {
    const t = st?.target;
    if (!t || t.namespace !== 'android_app' || typeof t.package_name !== 'string' || !PACKAGE_RE.test(t.package_name)) continue;
    const raw: unknown[] = Array.isArray(t.sha256_cert_fingerprints) ? t.sha256_cert_fingerprints : [];
    const fps: string[] = raw.map(normalizeFingerprint).filter((x): x is string => x !== null);
    if (!fps.length) continue;
    out.push({
      relation: Array.isArray(st.relation) ? st.relation.filter((r: unknown): r is string => typeof r === 'string') : ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: t.package_name, sha256_cert_fingerprints: [...new Set(fps)] },
    });
  }
  return out;
}

export interface Aasa {
  applinks: { apps: string[]; details: Array<{ appIDs: string[]; components: Array<Record<string, string>> }> };
  webcredentials: { apps: string[] };
}

export function buildAasa(env: NodeJS.ProcessEnv): Aasa {
  const id = (env.IOS_APP_ID || '').trim();
  if (!IOS_APP_ID_RE.test(id) || /^TEAMID/i.test(id)) {
    return { applinks: { apps: [], details: [] }, webcredentials: { apps: [] } };
  }
  return {
    applinks: { apps: [], details: [{ appIDs: [id], components: [{ '/': '/*' }] }] },
    webcredentials: { apps: [id] },
  };
}
