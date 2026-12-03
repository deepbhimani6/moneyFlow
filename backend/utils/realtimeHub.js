/**
 * In-memory Server-Sent Events (SSE) hub for real-time sync across tabs & members.
 * Supports multiple concurrent connections per user and targeted or broadcast emits.
 */

const userClients = new Map(); // userId (string) -> Set<ServerResponse>

const normalizeUserId = (id) => {
  if (!id) return '';
  if (typeof id === 'object' && id._id) return String(id._id).trim();
  return String(id).trim();
};

const extractUserIdsFromDocs = (docs) => {
  const list = Array.isArray(docs) ? docs : [docs];
  const ids = new Set();
  for (const doc of list) {
    if (!doc || typeof doc !== 'object') continue;
    for (const key of ['userId', 'memberId', 'creatorUserId']) {
      const val = normalizeUserId(doc[key]);
      if (val) ids.add(val);
    }
  }
  return Array.from(ids);
};

const writeSseEvent = (res, eventName, data) => {
  try {
    if (!res || res.writableEnded || res.destroyed) return false;
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
};

const removeClient = (userId, res) => {
  const uid = normalizeUserId(userId);
  if (!uid) return;
  const set = userClients.get(uid);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    userClients.delete(uid);
  }
};

const addClient = (userId, res) => {
  const uid = normalizeUserId(userId);
  if (!uid || !res) return () => {};

  let set = userClients.get(uid);
  if (!set) {
    set = new Set();
    userClients.set(uid, set);
  }
  set.add(res);

  // Initial connected acknowledgement
  writeSseEvent(res, 'connected', { userId: uid, ts: Date.now() });

  // Keep-alive heartbeat so proxies (Render/Nginx/Cloudflare) do not close idle streams
  const heartbeat = setInterval(() => {
    try {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        removeClient(uid, res);
        return;
      }
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      removeClient(uid, res);
    }
  }, 25000);

  return () => {
    clearInterval(heartbeat);
    removeClient(uid, res);
  };
};

const emitToUsers = (userIds, payload = {}) => {
  const uniqueIds = Array.from(
    new Set((Array.isArray(userIds) ? userIds : [userIds]).map(normalizeUserId).filter(Boolean))
  );
  if (uniqueIds.length === 0) return;

  const eventPayload = {
    type: payload.type || 'sync',
    scopes: Array.isArray(payload.scopes) && payload.scopes.length > 0 ? payload.scopes : ['all'],
    actorUserId: payload.actorUserId ? normalizeUserId(payload.actorUserId) : null,
    notification: payload.notification || null,
    meta: payload.meta || null,
    ts: Date.now(),
  };

  for (const uid of uniqueIds) {
    const set = userClients.get(uid);
    if (!set || set.size === 0) continue;
    for (const res of Array.from(set)) {
      const ok = writeSseEvent(res, 'sync', eventPayload);
      if (!ok) {
        removeClient(uid, res);
      }
    }
  }
};

const emitToAll = (payload = {}) => {
  const excludeId = payload.excludeUserId ? normalizeUserId(payload.excludeUserId) : null;
  const eventPayload = {
    type: payload.type || 'sync',
    scopes: Array.isArray(payload.scopes) && payload.scopes.length > 0 ? payload.scopes : ['all'],
    actorUserId: payload.actorUserId ? normalizeUserId(payload.actorUserId) : null,
    notification: payload.notification || null,
    meta: payload.meta || null,
    ts: Date.now(),
  };

  for (const [uid, set] of userClients.entries()) {
    if (excludeId && uid === excludeId) continue;
    for (const res of Array.from(set)) {
      const ok = writeSseEvent(res, 'sync', eventPayload);
      if (!ok) {
        removeClient(uid, res);
      }
    }
  }
};

const getConnectedStats = () => {
  let connections = 0;
  for (const set of userClients.values()) {
    connections += set.size;
  }
  return { users: userClients.size, connections };
};

module.exports = {
  addClient,
  emitToUsers,
  emitToAll,
  extractUserIdsFromDocs,
  getConnectedStats,
};
