// One-time Firestore trash expiry backfill. Run with Application Default Credentials.
// Install firebase-admin in your local working directory before running.
// GOOGLE_CLOUD_PROJECT=YOUR_PROJECT node tools/backfill-trash-expiry.mjs
// Add --apply to write timestamps. Enable TTL on gfs_audit.trashExpiresAt separately.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const projectId = process.env.GOOGLE_CLOUD_PROJECT;
if (!projectId) throw new Error('Set GOOGLE_CLOUD_PROJECT explicitly.');
const apply = process.argv.includes('--apply');
initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore();
const snapshot = await db.collection('gfs_audit').get();
let candidates = 0, updated = 0, invalid = 0, unsafe = 0;
for (const doc of snapshot.docs) {
  const data = doc.data();
  if (data.type !== 'trash') {
    if (data.trashExpiresAt != null) unsafe++;
    continue;
  }
  if (data.trashExpiresAt != null) continue;
  const time = Date.parse(data.time);
  if (!Number.isFinite(time)) { invalid++; continue; }
  candidates++;
}
console.log({ projectId, mode: apply ? 'apply' : 'dry-run', candidates, invalid, nonTrashWithExpiry: unsafe });
if (unsafe) throw new Error('Non-trash documents have trashExpiresAt. Inspect before enabling TTL.');
if (apply) {
  for (const doc of snapshot.docs) {
    const data = doc.data();
    if (data.type !== 'trash' || data.trashExpiresAt != null) continue;
    const time = Date.parse(data.time);
    if (!Number.isFinite(time)) continue;
    // A concurrent modification causes a failure rather than overwriting it.
    await doc.ref.update({ trashExpiresAt: Timestamp.fromMillis(time + 3 * 86400000) }, { lastUpdateTime: doc.updateTime });
    updated++;
  }
  console.log({ updated });
}
