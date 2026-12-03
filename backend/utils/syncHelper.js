const Entry = require("../models/Entry");
const ToPay = require("../models/ToPay");
const ForSelf = require("../models/ForSelf");
const { emitToUsers, extractUserIdsFromDocs } = require("./realtimeHub");

const DEFAULT_ENTRY_SCOPES = [
  "to-receive",
  "to-pay",
  "for-self",
  "dashboard",
  "members",
  "notifications",
];

/**
 * Queries all userIds/memberIds/creatorUserIds associated with the given splitGroupId(s).
 */
const getSplitGroupUserIds = async (splitGroupIds) => {
  const groups = (Array.isArray(splitGroupIds) ? splitGroupIds : [splitGroupIds]).filter(Boolean);
  if (groups.length === 0) return [];

  const filter = groups.length === 1 ? { splitGroupId: groups[0] } : { splitGroupId: { $in: groups } };
  const [eDocs, pDocs, sDocs] = await Promise.all([
    Entry.find(filter).select("userId memberId creatorUserId").lean(),
    ToPay.find(filter).select("userId memberId creatorUserId").lean(),
    ForSelf.find(filter).select("userId memberId creatorUserId").lean(),
  ]);

  return extractUserIdsFromDocs([...eDocs, ...pDocs, ...sDocs]);
};

/**
 * Emits a real-time sync event to all users involved in an entry/split mutation.
 */
const emitEntrySync = async ({
  actorUserId = null,
  docs = [],
  splitGroupIds = [],
  extraUserIds = [],
  scopes = DEFAULT_ENTRY_SCOPES,
} = {}) => {
  try {
    const splitUserIds = await getSplitGroupUserIds(splitGroupIds);
    const docUserIds = extractUserIdsFromDocs(docs);
    const targetIds = [
      actorUserId,
      ...docUserIds,
      ...splitUserIds,
      ...(Array.isArray(extraUserIds) ? extraUserIds : [extraUserIds]),
    ].filter(Boolean);

    emitToUsers(targetIds, {
      type: "sync",
      actorUserId,
      scopes,
    });
  } catch (err) {
    console.warn("[Realtime Emit Warning]:", err.message);
  }
};

module.exports = {
  getSplitGroupUserIds,
  emitEntrySync,
  DEFAULT_ENTRY_SCOPES,
};
