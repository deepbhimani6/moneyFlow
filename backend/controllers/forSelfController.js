const ForSelf = require("../models/ForSelf");
const Entry = require("../models/Entry");
const Notification = require("../models/Notification");
const { normalizeDateToISO, normalizeTimeTo24h, compareEntriesLatestFirst } = require("../utils/formatters");
const { emitToUsers } = require("../utils/realtimeHub");

// @desc    Get all For Self entries with filtering, search, and summary stats
// @route   GET /api/for-self
const getForSelfEntries = async (req, res) => {
  try {
    const {
      type,
      status,
      paymentStatus,
      creatorName,
      fromName,
      forFromName,
      name,
      search,
      description,
      startDate,
      endDate,
      minAmount,
      maxAmount,
    } = req.query;

    const andConditions = [{ userId: req.user._id }];

    // 1. Type / Status filter (Add Balance / Expense / Split)
    const effectiveType = type || status;
    if (effectiveType && effectiveType !== "All") {
      if (effectiveType.toLowerCase() === "split") {
        andConditions.push({
          $or: [
            { type: { $regex: /^split$/i } },
            { status: { $regex: /^split$/i } },
            { isSplit: true },
          ],
        });
      } else if (effectiveType.toLowerCase() === "expense") {
        andConditions.push({
          $and: [
            {
              $or: [
                { type: { $regex: /^expense$/i } },
                { status: { $regex: /^expense$/i } },
              ],
            },
            {
              $or: [
                { isSplit: false },
                { isSplit: { $exists: false } },
                { isSplit: null },
              ],
            },
          ],
        });
      } else {
        andConditions.push({
          $or: [
            { type: { $regex: new RegExp(`^${effectiveType}$`, "i") } },
            { status: { $regex: new RegExp(`^${effectiveType}$`, "i") } },
          ],
        });
      }
    }

    // 2. Payment Status (Paid / Pending)
    if (paymentStatus && paymentStatus !== "All") {
      andConditions.push({
        paymentStatus: { $regex: new RegExp(`^${paymentStatus}$`, "i") },
      });
    }

    // 3. Member / Creator / From / ForFrom Name
    const targetName = creatorName || fromName || forFromName || name;
    if (targetName && targetName.trim()) {
      const cleanName = targetName.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      andConditions.push({
        $or: [
          { creatorName: { $regex: cleanName, $options: "i" } },
          { fromName: { $regex: cleanName, $options: "i" } },
          { forFromName: { $regex: cleanName, $options: "i" } },
        ],
      });
    }

    // 4. Global search
    if (search && search.trim()) {
      const s = search.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      andConditions.push({
        $or: [
          { creatorName: { $regex: s, $options: "i" } },
          { fromName: { $regex: s, $options: "i" } },
          { forFromName: { $regex: s, $options: "i" } },
          { description: { $regex: s, $options: "i" } },
          { type: { $regex: s, $options: "i" } },
          { paymentStatus: { $regex: s, $options: "i" } },
        ],
      });
    }

    // 5. Dedicated description filter
    if (description && description.trim()) {
      const desc = description.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      andConditions.push({ description: { $regex: desc, $options: "i" } });
    }

    // 6. Date range
    if (startDate || endDate) {
      const dateCond = {};
      if (startDate) dateCond.$gte = startDate;
      if (endDate) dateCond.$lte = endDate;
      andConditions.push({ date: dateCond });
    }

    // 7. Amount range
    if (minAmount || maxAmount) {
      const amountCond = {};
      if (minAmount) amountCond.$gte = Number(minAmount);
      if (maxAmount) amountCond.$lte = Number(maxAmount);
      andConditions.push({ amount: amountCond });
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};
    const entries = await ForSelf.find(query).sort({ date: -1, time: -1, createdAt: -1 });
    entries.sort(compareEntriesLatestFirst);

    // Calculate aggregated stats
    const totalBalanceAdded = entries
      .filter((e) => (e.type || "").toLowerCase() === "add balance")
      .reduce((acc, curr) => acc + (curr.amount || 0), 0);

    const totalPersonalExpenses = entries
      .filter((e) => (e.type || "").toLowerCase() === "expense" || (e.type || "").toLowerCase() === "split" || e.isSplit)
      .reduce((acc, curr) => acc + (curr.amount || 0), 0);

    const netBalance = totalBalanceAdded - totalPersonalExpenses;

    const formattedEntries = entries.map((e) => {
      const obj = e.toObject ? e.toObject({ virtuals: true }) : { ...e };
      const resolvedName = obj.creatorName || obj.fromName || obj.forFromName || "Deep Bhimani";
      return {
        ...obj,
        creatorName: resolvedName,
        fromName: resolvedName,
        forFromName: resolvedName,
      };
    });

    res.json({
      success: true,
      count: formattedEntries.length,
      stats: {
        totalBalanceAdded: Math.trunc(totalBalanceAdded),
        totalPersonalExpenses: Math.trunc(totalPersonalExpenses),
        netBalance: Math.trunc(netBalance),
      },
      data: formattedEntries,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create new For Self entry
// @route   POST /api/for-self
const createForSelfEntry = async (req, res) => {
  try {
    const { creatorName, fromName, forFromName, type, status, paymentStatus, amount, date, time, description } = req.body;
    const defaultCreator = (req.user && req.user.fullName) || "Deep Bhimani";
    const resolvedFromName = (creatorName && creatorName.trim())
      || (fromName && fromName.trim() && !/myself/i.test(fromName) ? fromName.trim() : null)
      || (forFromName && forFromName.trim() && !/myself/i.test(forFromName) ? forFromName.trim() : null)
      || defaultCreator;

    const entryType = type || status || "Expense";
    const parsedAmount = Math.trunc(Number(amount));

    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: "Please enter a valid amount." });
    }

    const entryDate = normalizeDateToISO(date) || new Date().toISOString().split("T")[0];
    const entryTime = normalizeTimeTo24h(time) || new Date().toTimeString().split(" ")[0].substring(0, 5);

    const newEntry = await ForSelf.create({
      userId: req.user._id,
      creatorName: resolvedFromName,
      fromName: resolvedFromName,
      forFromName: resolvedFromName,
      type: entryType,
      status: entryType,
      paymentStatus: paymentStatus || "Paid",
      amount: parsedAmount,
      date: entryDate,
      time: entryTime,
      description: description ? description.trim() : "",
      isSplit: false,
      isMine: true,
    });

    const cleanDescription = description && description.trim() ? description.trim() : "Personal expense";

    await Notification.create({
      userId: req.user._id,
      creatorUserId: req.user._id,
      creatorName: req.user.fullName || "You",
      title: `Personal Entry Added: ${entryType}`,
      message: `You added a personal ${entryType} of ₹${parsedAmount}.`,
      entryType,
      amount: parsedAmount,
      reason: cleanDescription,
      date: entryDate,
      time: entryTime,
    }).catch((e) => console.error("[Notification Error]:", e.message));

    emitToUsers([req.user._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["for-self", "dashboard", "notifications"],
    });

    res.status(201).json({
      success: true,
      message: "Entry created successfully.",
      data: newEntry,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Update a For Self entry (supports split sync if splitGroupId present)
// @route   PUT /api/for-self/:id
const updateForSelfEntry = async (req, res) => {
  try {
    const { creatorName, fromName, forFromName, type, status, paymentStatus, amount, totalAmount, date, time, description } = req.body;
    const resolvedFromName = creatorName !== undefined ? creatorName : (fromName !== undefined ? fromName : forFromName);

    const entry = await ForSelf.findOne({ _id: req.params.id, userId: req.user._id });
    if (!entry) {
      return res.status(404).json({ success: false, message: "Entry not found." });
    }

    if (entry.isSplit && entry.splitGroupId) {
      // Split group sync
      const updateData = {};
      if (date) updateData.date = normalizeDateToISO(date);
      if (time) updateData.time = normalizeTimeTo24h(time);
      if (description !== undefined) updateData.description = description ? description.trim() : "";

      if (amount !== undefined) {
        updateData.amount = Math.trunc(Number(amount));
      }
      if (totalAmount !== undefined) {
        updateData.originalTotalAmount = Math.trunc(Number(totalAmount));
      }

      await ForSelf.updateMany({ splitGroupId: entry.splitGroupId, userId: req.user._id }, { $set: updateData });
      await Entry.updateMany({ splitGroupId: entry.splitGroupId, userId: req.user._id }, { $set: updateData });

      if (paymentStatus) {
        entry.paymentStatus = paymentStatus;
        await entry.save();
      }

      const updated = await ForSelf.findOne({ _id: req.params.id, userId: req.user._id });
      emitToUsers([req.user._id], {
        type: "sync",
        actorUserId: req.user._id,
        scopes: ["for-self", "to-receive", "dashboard"],
      });
      return res.json({
        success: true,
        message: "Split entry synchronized.",
        data: updated,
      });
    }

    // Normal non-split entry update
    if (resolvedFromName !== undefined) {
      const nameVal = resolvedFromName.trim() || (req.user && req.user.fullName) || "Deep Bhimani";
      entry.creatorName = nameVal;
      entry.fromName = nameVal;
      entry.forFromName = nameVal;
    }
    if (type || status) {
      entry.type = type || status;
      entry.status = type || status;
    }
    if (paymentStatus) entry.paymentStatus = paymentStatus;
    if (amount !== undefined) entry.amount = Math.trunc(Number(amount));
    if (date) entry.date = normalizeDateToISO(date);
    if (time) entry.time = normalizeTimeTo24h(time);
    if (description !== undefined) entry.description = description ? description.trim() : "";

    await entry.save();

    emitToUsers([req.user._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["for-self", "dashboard"],
    });

    res.json({
      success: true,
      message: "Entry updated successfully.",
      data: entry,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Delete single For Self entry
// @route   DELETE /api/for-self/:id
const deleteForSelfEntry = async (req, res) => {
  try {
    const entry = await ForSelf.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!entry) {
      return res.status(404).json({ success: false, message: "Entry not found." });
    }

    emitToUsers([req.user._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["for-self", "dashboard"],
    });

    res.json({
      success: true,
      message: "Entry deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk delete For Self entries
// @route   POST /api/for-self/bulk-delete
const bulkDeleteForSelf = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No entries selected." });
    }

    const result = await ForSelf.deleteMany({ _id: { $in: ids }, userId: req.user._id });

    emitToUsers([req.user._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["for-self", "dashboard"],
    });

    res.json({
      success: true,
      message: `${result.deletedCount} entries deleted.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk update payment status for For Self entries
// @route   POST /api/for-self/bulk-status
const bulkUpdateStatusForSelf = async (req, res) => {
  try {
    const { ids, paymentStatus } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No entries selected." });
    }
    if (!paymentStatus) {
      return res.status(400).json({ success: false, message: "Payment status is required." });
    }

    const result = await ForSelf.updateMany(
      { _id: { $in: ids }, userId: req.user._id },
      { $set: { paymentStatus } }
    );

    emitToUsers([req.user._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["for-self", "dashboard"],
    });

    res.json({
      success: true,
      message: `Updated status for ${result.modifiedCount} entries to ${paymentStatus}.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getForSelfEntries,
  createForSelfEntry,
  updateForSelfEntry,
  deleteForSelfEntry,
  bulkDeleteForSelf,
  bulkUpdateStatusForSelf,
};
