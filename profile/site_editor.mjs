// Saves the public home page. Supervisors and administrators edit it in the private workspace. The public site
// reads one document, siteContent/home, and the photographs in sitePhotos. Neither holds research data.
import { createHash } from 'node:crypto';
import { AccessError, currentAccount } from './access.mjs';
import { accountLevel, canOpen } from './roles.mjs';
import { cleanContent, SiteContentError } from './site_content.mjs';

const fail = (code, message) => { throw new AccessError(code, message); };
/** Firestore documents hold at most 1 MiB. Base64 adds a third. */
export const MAX_PHOTO_BYTES = 700_000;
const ACTIONS = { read: ['action'], publish: ['action', 'content', 'version'], restore: ['action', 'id', 'version'], photo: ['action', 'data', 'alt', 'width', 'height'] };

/** True only for a WebP or JPEG by its own bytes, whatever the browser called it. */
function photoType(bytes) {
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

export async function manageSite({ db, auth, uid, data, serverTimestamp }) {
  const keys = ACTIONS[data?.action];
  if (!keys || Object.keys(data).some((key) => !keys.includes(key))) fail('invalid-argument', 'Unsupported request.');
  const account = await currentAccount(auth, uid);
  const profile = (await db.collection('users').doc(uid).get()).data();
  if (!canOpen(accountLevel({ claims: account.customClaims, profile, emailVerified: account.emailVerified }), 'website'))
    fail('permission-denied', 'Only supervisors and administrators can edit the website.');
  const page = db.collection('siteContent').doc('home'), versions = db.collection('siteVersions');

  if (data.action === 'read') {
    const [live, past] = await Promise.all([page.get(), versions.orderBy('version', 'desc').limit(20).get()]);
    return {
      content: live.exists ? JSON.parse(live.get('content')) : null, version: live.get('version') ?? 0,
      history: past.docs.map((d) => ({ id: d.id, version: d.get('version'), by: d.get('by_name') || 'Unknown', at: d.get('saved_at')?.toMillis?.() ?? null })),
    };
  }
  if (data.action === 'photo') {
    if (typeof data.data !== 'string' || data.data.length > MAX_PHOTO_BYTES * 1.4) fail('invalid-argument', 'That photograph is too large.');
    const bytes = Buffer.from(data.data, 'base64'), type = photoType(bytes);
    if (!type || bytes.length > MAX_PHOTO_BYTES) fail('invalid-argument', 'Use a JPEG or WebP photograph under 700 KB.');
    const side = (n) => Number.isInteger(n) && n > 0 && n <= 4000;
    if (!side(data.width) || !side(data.height)) fail('invalid-argument', 'That photograph has no size.');
    const alt = typeof data.alt === 'string' ? data.alt.trim().slice(0, 200) : '';
    if (alt.length < 3) fail('invalid-argument', 'Describe the photograph for people who cannot see it.');
    const id = 'up-' + createHash('sha256').update(bytes).digest('hex').slice(0, 20);
    await db.collection('sitePhotos').doc(id).set({ data: bytes.toString('base64'), type, width: data.width, height: data.height, added_at: serverTimestamp() });
    return { photo: { id, alt, width: data.width, height: data.height } };
  }
  if (!Number.isInteger(data.version)) fail('invalid-argument', 'Reload the editor and try again.');
  let content;
  try {
    const source = data.action === 'publish' ? data.content
      : JSON.parse((await versions.doc(String(data.id ?? '').replaceAll('/', '') || 'none').get()).get('content') ?? 'null');
    content = cleanContent(source);
  } catch (error) {
    if (error instanceof SiteContentError) fail('invalid-argument', error.message);
    throw error;
  }
  const version = data.version + 1, saved = JSON.stringify(content);
  await db.runTransaction(async (tx) => {
    const live = await tx.get(page);
    if ((live.get('version') ?? 0) !== data.version) fail('aborted', 'Someone else changed the website while you were editing. Reload to see their version.');
    // The public document carries no name or account. The private history does.
    tx.set(page, { content: saved, version, published_at: serverTimestamp() });
    tx.create(versions.doc(), { content: saved, version, by_uid: uid, by_name: profile.display_name ?? '', saved_at: serverTimestamp() });
  });
  return { version, content };
}
