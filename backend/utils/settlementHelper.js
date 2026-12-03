const Entry = require("../models/Entry");
const ToPay = require("../models/ToPay");
const { emitToUsers, extractUserIdsFromDocs } = require("./realtimeHub");

/**
 * Reverts all entries in a specific auto-settlement group back to Pending.
 * ONLY entries belonging to this exact settlementGroupId are affected.
 * Past or other settlement groups remain untouched.
 */
const unsettleSettlementGroup = async (settlementGroupId) => {
  if (!settlementGroupId) return;

  const [affectedEntries, affectedToPays] = await Promise.all([
    Entry.find({ settlementGroupId }).select("userId memberId creatorUserId").lean(),
    ToPay.find({ settlementGroupId }).select("userId memberId creatorUserId").lean(),
  ]);

  await Promise.all([
    Entry.updateMany(
      { settlementGroupId, type: { $ne: "Installment" } },
      { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false, settlementGroupId: null } },
    ),
    Entry.updateMany(
      { settlementGroupId, type: "Installment" },
      { $set: { paymentStatus: "Received", status: "Installment", isAutoSettled: false, settlementGroupId: null } },
    ),
    ToPay.updateMany(
      { settlementGroupId, type: { $ne: "Installment" } },
      { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false, settlementGroupId: null } },
    ),
    ToPay.updateMany(
      { settlementGroupId, type: "Installment" },
      { $set: { paymentStatus: "Paid", status: "Installment", isAutoSettled: false, settlementGroupId: null } },
    ),
  ]);

  const userIds = extractUserIdsFromDocs([...affectedEntries, ...affectedToPays]);
  if (userIds.length > 0) {
    emitToUsers(userIds, {
      type: "sync",
      scopes: ["to-receive", "to-pay", "dashboard", "members"],
    });
  }
};

/**
 * Handles deletion of an auto-settled entry.
 * When an entry from an auto-settled group is deleted, the balance is broken.
 * All remaining entries from that specific group revert to Pending.
 */
const handleAutoSettledEntryDelete = async (entry) => {
  if (!entry) return;

  if (entry.settlementGroupId) {
    await unsettleSettlementGroup(entry.settlementGroupId);
  } else if (entry.isAutoSettled) {
    // Legacy auto-settled entry without settlementGroupId
    const memberConditions = [];
    if (entry.memberId) memberConditions.push({ memberId: entry.memberId });
    if (entry.fromReceive) memberConditions.push({ fromReceive: entry.fromReceive });
    if (entry.toPay) memberConditions.push({ toPay: entry.toPay });
    if (entry.entryCreator) memberConditions.push({ entryCreator: entry.entryCreator });
    if (entry.payer) memberConditions.push({ payer: entry.payer });
    if (entry.receiver) memberConditions.push({ receiver: entry.receiver });
    if (entry.fromName) memberConditions.push({ fromName: entry.fromName });
    if (entry.forFromName) memberConditions.push({ forFromName: entry.forFromName });

    const memberFilter = memberConditions.length > 0 ? { $or: memberConditions } : {};

    await Promise.all([Entry.updateMany({ userId: entry.userId, isAutoSettled: true, settlementGroupId: null, ...memberFilter }, { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false } }), ToPay.updateMany({ userId: entry.userId, isAutoSettled: true, settlementGroupId: null, ...memberFilter }, { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false } })]);
  }
};

/**
 * Handles update/edit of an auto-settled entry.
 * If the amount or member changes, recalculates the balance of that settlement group.
 * If the balance is broken, all entries from that specific group revert to Pending.
 *
 * @returns {Promise<boolean>} True if the group was unsettled, false otherwise.
 */
const handleAutoSettledEntryUpdate = async (oldEntry, newAmount, newMemberId = null) => {
  if (!oldEntry || (!oldEntry.settlementGroupId && !oldEntry.isAutoSettled)) {
    return false;
  }

  const memberChanged = newMemberId && String(newMemberId) !== String(oldEntry.memberId);
  const amountChanged = newAmount !== undefined && Number(newAmount) !== Number(oldEntry.amount);

  // If neither amount nor member changed, settlement group remains intact
  if (!memberChanged && !amountChanged) {
    return false;
  }

  if (oldEntry.settlementGroupId) {
    if (!memberChanged && amountChanged) {
      // Check if the group happens to still be balanced with the new amount
      const [receiveEntries, payEntries] = await Promise.all([Entry.find({ settlementGroupId: oldEntry.settlementGroupId }), ToPay.find({ settlementGroupId: oldEntry.settlementGroupId })]);

      let totalReceive = 0;
      for (const e of receiveEntries) {
        const amt = String(e._id) === String(oldEntry._id) ? Number(newAmount) || 0 : Number(e.amount) || 0;
        if (e.type === "Installment") {
          totalReceive -= amt;
        } else {
          totalReceive += amt;
        }
      }
      totalReceive = Math.max(0, totalReceive);

      let totalPay = 0;
      for (const p of payEntries) {
        const amt = String(p._id) === String(oldEntry._id) ? Number(newAmount) || 0 : Number(p.amount) || 0;
        if (p.type === "Installment") {
          totalPay -= amt;
        } else {
          totalPay += amt;
        }
      }
      totalPay = Math.max(0, totalPay);

      if (Math.abs(totalReceive - totalPay) < 0.01 && totalReceive > 0) {
        // Still balanced!
        return false;
      }
    }

    // Broken: unsettle all entries from that specific group
    await unsettleSettlementGroup(oldEntry.settlementGroupId);
    return true;
  } else if (oldEntry.isAutoSettled) {
    // Legacy auto-settled entry
    const memberConditions = [];
    if (oldEntry.memberId) memberConditions.push({ memberId: oldEntry.memberId });
    if (oldEntry.fromReceive) memberConditions.push({ fromReceive: oldEntry.fromReceive });
    if (oldEntry.toPay) memberConditions.push({ toPay: oldEntry.toPay });
    if (oldEntry.entryCreator) memberConditions.push({ entryCreator: oldEntry.entryCreator });
    if (oldEntry.payer) memberConditions.push({ payer: oldEntry.payer });
    if (oldEntry.receiver) memberConditions.push({ receiver: oldEntry.receiver });
    if (oldEntry.fromName) memberConditions.push({ fromName: oldEntry.fromName });
    if (oldEntry.forFromName) memberConditions.push({ forFromName: oldEntry.forFromName });

    const memberFilter = memberConditions.length > 0 ? { $or: memberConditions } : {};

    await Promise.all([Entry.updateMany({ userId: oldEntry.userId, isAutoSettled: true, settlementGroupId: null, ...memberFilter }, { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false } }), ToPay.updateMany({ userId: oldEntry.userId, isAutoSettled: true, settlementGroupId: null, ...memberFilter }, { $set: { paymentStatus: "Pending", status: "Pending", isAutoSettled: false } })]);
    return true;
  }

  return false;
};

module.exports = {
  unsettleSettlementGroup,
  handleAutoSettledEntryDelete,
  handleAutoSettledEntryUpdate,
};
