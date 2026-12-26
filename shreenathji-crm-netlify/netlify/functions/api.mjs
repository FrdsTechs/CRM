// CRM server: all partners share one database kept in Netlify Blobs.
import { getStore } from '@netlify/blobs';
import { handle } from '../lib/core.mjs';

export const blobStore = (s) => ({
  async get(key) {
    let r = await s.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    if (!r) return null;
    let etag = r.etag;
    if (!etag) {
      // Take the tag first and the data after it: if someone saves in between, our write is refused and retried.
      etag = ((await s.list({ prefix: key })).blobs.find((b) => b.key === key) || {}).etag;
      r = await s.getWithMetadata(key, { type: 'json', consistency: 'strong' });
      if (!r || !etag) throw new Error('Storage returned no version tag for ' + key);
    }
    return { data: r.data, etag: etag.replace(/^W\//, '') };
  },
  // Writes only if nobody else changed the entry since it was read.
  async set(key, data, etag) {
    const r = await s.set(key, JSON.stringify(data), etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    return r.modified;
  },
  async put(key, data) { await s.set(key, JSON.stringify(data)); },
  async list(prefix) { return (await s.list({ prefix })).blobs.map((b) => b.key); },
  async del(key) { await s.delete(key); },
});

export default (req) =>
  handle(req, blobStore(getStore({ name: 'crm', consistency: 'strong' })), process.env.CRM_MASTER_PASSWORD || '');

export const config = { path: '/api' };
