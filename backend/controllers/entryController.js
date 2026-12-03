const Entry = require("../models/Entry");
const Member = require("../models/Member");
const ForSelf = require("../models/ForSelf");
const ToPay = require("../models/ToPay");
const Notification = require("../models/Notification");
const crypto = require("crypto");
const { capitalizeName, normalizeDateToISO, normalizeTimeTo24h, compareEntriesLatestFirst } = require("../utils/formatters");
const { sendEntryNotificationEmail } = require("../utils/email");
const { handleAutoSettledEntryDelete, handleAutoSettledEntryUpdate } = require("../utils/settlementHelper");
const { emitEntrySync, getSplitGroupUserIds } = require("../utils/syncHelper");
const { emitToUsers, extractUserIdsFromDocs } = require("../utils/realtimeHub");

// Helper to resolve or auto-create a Member when a new participant name is used
const resolveOrCreateMember = async (item, user) => {
  if (!item) return null;
  const rawName = typeof item === "object" ? item.fullName || item.name || "" : String(item).trim();
  const memberName = capitalizeName(rawName);
  const existingMemberId = typeof item === "object" ? item.memberId || item._id : null;

  if (!memberName || /myself/i.test(memberName) || /you\s*\(myself\)/i.test(memberName)) {
    return null;
  }

  // If already an existing MongoDB ObjectId, check if it exists
  if (existingMemberId && existingMemberId !== "myself") {
    const existing = await Member.findById(existingMemberId).catch(() => null);
    if (existing) {
      if (user && user._id) {
        await Member.findByIdAndUpdate(user._id, { $addToSet: { members: existing._id } });
      }
      return existing._id;
    }
  }

  // Look for existing member within user's custom contact names or createdBy/members
  const escaped = memberName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
  const nameRegex = new RegExp(`^${escaped}$`, "i");

  if (user && user.memberCustomNames) {
    const entries =
      typeof user.memberCustomNames.entries === "function"
        ? Array.from(user.memberCustomNames.entries())
        : Object.entries(user.memberCustomNames);
    for (const [mId, customVal] of entries) {
      if (customVal && nameRegex.test(String(customVal).trim())) {
        const matched = await Member.findById(mId).catch(() => null);
        if (matched && String(matched._id) !== String(user._id)) {
          return matched._id;
        }
      }
    }
  }

  let member = await Member.findOne({
    fullName: { $regex: nameRegex },
    $or: [{ createdBy: user?._id }, { _id: { $in: user?.members || [] } }],
  });

  if (!member) {
    let baseUsername = memberName.toLowerCase().replace(/[^a-z0-9]/g, "") || "member";
    let candidateUsername = baseUsername;
    let counter = 1;
    while (await Member.findOne({ username: candidateUsername })) {
      candidateUsername = `${baseUsername}${counter++}`;
    }

    member = await Member.create({
      fullName: memberName,
      email: "",
      phoneNumber: "",
      username: candidateUsername,
      password: "",
      createdBy: user ? user._id : null,
      joinDate: null,
      hasLoggedIn: false,
      inviteSent: false,
    });
  }

  if (user && user._id) {
    await Member.findByIdAndUpdate(user._id, { $addToSet: { members: member._id } });
  }

  return member._id;
};

// @desc    Get entries with filtering and pagination
// @route   GET /api/entries
const getEntries = async (req, res) => {
  try {
    const { status, type, paymentStatus, search, description, names, selectedNames, startDate, endDate, minAmount, maxAmount } = req.query;
    let query = { userId: req.user._id };
    const andConditions = [];

    const targetType = type || (["Add Balance", "Expense", "Loan", "Split", "Installment"].includes(status) ? status : null);
    if (targetType && targetType !== "All") {
      andConditions.push({
        $or: [{ type: targetType }, { status: targetType }],
      });
    }

    const filterStatus = paymentStatus || (["Received", "Pending"].includes(status) && !["Add Balance", "Expense", "Loan", "Split", "Installment"].includes(status) ? status : null);
    if (filterStatus && filterStatus !== "All") {
      andConditions.push({ paymentStatus: filterStatus });
    }

    // Filter by multiple participant names from Autocomplete
    const rawNames = names || selectedNames || req.query["names[]"];
    let participantList = [];
    if (Array.isArray(rawNames)) {
      participantList = rawNames.filter(Boolean);
    } else if (typeof rawNames === "string" && rawNames.trim()) {
      participantList = rawNames
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const currentUserDoc = await Member.findById(req.user._id).select("memberCustomNames").lean();
    const customNamesMap = currentUserDoc?.memberCustomNames || {};

    const findMatchingMemberIds = (keyword) => {
      if (!keyword || !customNamesMap) return [];
      const regex = new RegExp(keyword.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&"), "i");
      const matched = [];
      for (const [mId, cName] of Object.entries(customNamesMap)) {
        if (cName && regex.test(String(cName))) {
          matched.push(mId);
        }
      }
      return matched;
    };

    if (participantList.length > 0) {
      const nameOrConditions = participantList.map((name) => {
        if (/myself/i.test(name)) {
          return {
            $or: [{ fromName: { $regex: /myself/i } }, { forFromName: { $regex: /myself/i } }, { isMine: true }],
          };
        }
        const matchedIds = findMatchingMemberIds(name);
        const orList = [
          { fromReceive: { $regex: name, $options: "i" } },
          { entryCreator: { $regex: name, $options: "i" } },
          { receiver: { $regex: name, $options: "i" } },
          { fromName: { $regex: name, $options: "i" } },
          { forFromName: { $regex: name, $options: "i" } },
          { forName: { $regex: name, $options: "i" } },
          { description: { $regex: name, $options: "i" } },
        ];
        if (matchedIds.length > 0) {
          orList.push({ memberId: { $in: matchedIds } });
        }
        return { $or: orList };
      });
      andConditions.push({ $or: nameOrConditions });
    }

    // Filter by description
    if (description && description.trim()) {
      andConditions.push({
        description: { $regex: description.trim(), $options: "i" },
      });
    }

    if (search && search.trim()) {
      const matchedIds = findMatchingMemberIds(search.trim());
      const searchOr = [
        { fromReceive: { $regex: search.trim(), $options: "i" } },
        { entryCreator: { $regex: search.trim(), $options: "i" } },
        { receiver: { $regex: search.trim(), $options: "i" } },
        { fromName: { $regex: search.trim(), $options: "i" } },
        { forFromName: { $regex: search.trim(), $options: "i" } },
        { forName: { $regex: search.trim(), $options: "i" } },
        { description: { $regex: search.trim(), $options: "i" } },
      ];
      if (matchedIds.length > 0) {
        searchOr.push({ memberId: { $in: matchedIds } });
      }
      andConditions.push({ $or: searchOr });
    }

    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = startDate;
      if (endDate) query.date.$lte = endDate;
    }

    if (minAmount || maxAmount) {
      query.amount = {};
      if (minAmount) query.amount.$gte = Number(minAmount);
      if (maxAmount) query.amount.$lte = Number(maxAmount);
    }

    const entries = await Entry.find(query).sort({ date: -1, time: -1, createdAt: -1 });
    const formatted = entries
      .map((e) => {
        const obj = e.toObject ? e.toObject({ virtuals: true }) : { ...e };
        const isCreator = !obj.creatorUserId || String(obj.creatorUserId) === String(req.user._id);
        const entryCreatorName = obj.entryCreator || (isCreator ? req.user.fullName || "You" : "Participant");
        const receiverName = obj.receiver || (isCreator ? req.user.fullName || "You" : "Participant");
        const customMemberName = !obj.isMine && obj.memberId ? customNamesMap[String(obj.memberId)] : null;
        const receiveFromName = customMemberName ? capitalizeName(customMemberName) : obj.fromReceive || obj.fromName || obj.forFromName || "";
        return {
          ...obj,
          entryCreator: entryCreatorName,
          receiver: receiverName,
          fromReceive: receiveFromName,
          fromName: receiveFromName,
          forName: receiverName,
          forFromName: receiveFromName,
          canEdit: isCreator,
          canDelete: isCreator,
          isCreator,
        };
      })
      .sort(compareEntriesLatestFirst);
    res.json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create new entry or split entries across members
// @route   POST /api/entries
const createEntry = async (req, res) => {
  try {
    const { names, status, type, paymentStatus, amount, date, time, includeMine, description } = req.body;
    const entryType = type || (["Add Balance", "Expense", "Loan", "Split"].includes(status) ? status : "Expense");
    const entryPaymentStatus = paymentStatus || (["Received", "Pending"].includes(status) ? status : "Pending");

    if (!names || (Array.isArray(names) && names.length === 0)) {
      return res.status(400).json({ success: false, message: "Member name is required." });
    }

    const parsedAmount = Math.trunc(Number(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: "Please enter a valid amount." });
    }

    const entryDate = normalizeDateToISO(date) || new Date().toISOString().split("T")[0];
    const entryTime = normalizeTimeTo24h(time) || new Date().toTimeString().split(" ")[0].substring(0, 5);

    // Normalize names to an array
    const nameList = Array.isArray(names) ? names : [names];

    // Single person entry (not split)
    if (nameList.length === 1 && !includeMine) {
      const singleName = typeof nameList[0] === "object" ? nameList[0].name || nameList[0].fullName : nameList[0];
      const resolvedMemberId = await resolveOrCreateMember(nameList[0], req.user);
      const isOtherRegisteredMember = resolvedMemberId && String(resolvedMemberId) !== String(req.user._id);
      const linkGroupId = isOtherRegisteredMember ? `sync_${crypto.randomBytes(6).toString("hex")}` : null;

      const singleEntry = new Entry({
        userId: req.user._id,
        entryCreator: req.user.fullName || "You",
        receiver: req.user.fullName || "You",
        fromReceive: singleName,
        memberId: resolvedMemberId,
        type: entryType,
        status: entryType,
        paymentStatus: entryPaymentStatus,
        amount: parsedAmount,
        date: entryDate,
        time: entryTime,
        description: description ? description.trim() : "",
        isSplit: false,
        splitGroupId: linkGroupId,
        creatorUserId: req.user._id,
      });

      await singleEntry.save();

      const creatorName = req.user.fullName || "You";
      const cleanDescription = description && description.trim() ? description.trim() : "No description provided";

      // 1. In-app notification for the creator
      await Notification.create({
        userId: req.user._id,
        creatorUserId: req.user._id,
        creatorName,
        title: `Entry Added: ${entryType}`,
        message: `You added a ${entryType} entry of ₹${parsedAmount} for ${singleName}.`,
        entryType,
        amount: parsedAmount,
        reason: cleanDescription,
        date: entryDate,
        time: entryTime,
        splitGroupId: linkGroupId,
      }).catch((e) => console.error("[Notification Error]:", e.message));

      // 2. Reciprocal entry and notifications for the recipient member
      if (isOtherRegisteredMember) {
        await Member.findByIdAndUpdate(resolvedMemberId, { $addToSet: { members: req.user._id } }).catch(() => null);

        const recipientMember = await Member.findById(resolvedMemberId).catch(() => null);
        let creatorDisplayName = req.user.fullName;
        if (recipientMember && recipientMember.memberCustomNames) {
          const customName = typeof recipientMember.memberCustomNames.get === "function" ? recipientMember.memberCustomNames.get(String(req.user._id)) : recipientMember.memberCustomNames[String(req.user._id)];
          if (customName) {
            creatorDisplayName = customName;
          }
        }

        const recipientPaymentStatus = entryPaymentStatus === "Received" ? "Paid" : "Pending";

        const recipientToPay = new ToPay({
          userId: resolvedMemberId,
          entryCreator: creatorDisplayName,
          payer: singleName,
          toPay: creatorDisplayName,
          memberId: req.user._id,
          type: entryType,
          status: entryType,
          paymentStatus: recipientPaymentStatus,
          amount: parsedAmount,
          date: entryDate,
          time: entryTime,
          description: description ? description.trim() : "",
          isSplit: false,
          splitGroupId: linkGroupId,
          creatorUserId: req.user._id,
        });

        await recipientToPay.save();

        if (recipientMember) {
          await Notification.create({
            userId: recipientMember._id,
            creatorUserId: req.user._id,
            creatorName: req.user.fullName || "A member",
            title: `New ${entryType} Entry`,
            message: `${req.user.fullName || "A member"} added a ${entryType} entry of ₹${parsedAmount} involving you.`,
            entryType,
            amount: parsedAmount,
            reason: cleanDescription,
            date: entryDate,
            time: entryTime,
            splitGroupId: linkGroupId,
          }).catch((e) => console.error("[Notification Error]:", e.message));

          if (recipientMember.email && !recipientMember.isUserDeleted) {
            sendEntryNotificationEmail({
              toEmail: recipientMember.email,
              recipientName: recipientMember.fullName,
              creatorName: req.user.fullName || "A member",
              entryType,
              amount: parsedAmount,
              reason: cleanDescription,
              date: entryDate,
              time: entryTime,
              isSplit: false,
            }).catch((e) => console.error("[Email Notification Error]:", e.message));
          }
        }
      }

      await emitEntrySync({
        actorUserId: req.user._id,
        docs: [singleEntry],
        extraUserIds: [resolvedMemberId],
        scopes: ["to-receive", "to-pay", "dashboard", "members", "notifications"],
      });

      return res.status(201).json({
        success: true,
        message: "Entry created successfully.",
        data: [singleEntry],
      });
    }

    // MULTI-MEMBER SPLIT LOGIC:
    const addSeparateMine = Boolean(includeMine);
    const totalParticipants = nameList.length + (addSeparateMine ? 1 : 0);
    const splitGroupId = `split_${crypto.randomBytes(6).toString("hex")}`;
    const isSeparateMode = req.body.splitMode === "separate" || nameList.some((item) => typeof item === "object" && item.amount !== undefined && item.amount !== null);

    let totalGroupAmount = parsedAmount;
    if (isSeparateMode) {
      let sum = 0;
      for (const item of nameList) {
        if (typeof item === "object" && item.amount !== undefined && item.amount !== null) {
          sum += Math.trunc(Number(item.amount) || 0);
        }
      }
      if (addSeparateMine && req.body.myAmount !== undefined && req.body.myAmount !== null) {
        sum += Math.trunc(Number(req.body.myAmount) || 0);
      }
      if (sum > 0) {
        totalGroupAmount = sum;
      }
    }

    const equalSplitAmount = Math.trunc(parsedAmount / totalParticipants);
    const createdEntries = [];

    // Create entry for each member in the list
    for (const item of nameList) {
      const memberName = typeof item === "object" ? item.name || item.fullName : item;
      const resolvedMemberId = await resolveOrCreateMember(item, req.user);

      let memberAmount = equalSplitAmount;
      if (isSeparateMode && typeof item === "object" && item.amount !== undefined && item.amount !== null) {
        memberAmount = Math.trunc(Number(item.amount));
      }

      const memberEntry = new Entry({
        userId: req.user._id,
        entryCreator: req.user.fullName || "You",
        receiver: req.user.fullName || "You",
        fromReceive: memberName,
        memberId: resolvedMemberId,
        type: "Split",
        status: "Split",
        paymentStatus: entryPaymentStatus,
        amount: memberAmount,
        date: entryDate,
        time: entryTime,
        description: description ? description.trim() : "",
        isSplit: true,
        splitGroupId,
        originalTotalAmount: totalGroupAmount,
        isMine: false,
        creatorUserId: req.user._id,
      });

      await memberEntry.save();
      createdEntries.push(memberEntry);

      // Reciprocal entry for selected registered member in their To Pay list:
      if (resolvedMemberId && String(resolvedMemberId) !== String(req.user._id)) {
        await Member.findByIdAndUpdate(resolvedMemberId, { $addToSet: { members: req.user._id } }).catch(() => null);

        const recipientMember = await Member.findById(resolvedMemberId).catch(() => null);
        let creatorDisplayName = req.user.fullName;
        if (recipientMember && recipientMember.memberCustomNames) {
          const customName = typeof recipientMember.memberCustomNames.get === "function" ? recipientMember.memberCustomNames.get(String(req.user._id)) : recipientMember.memberCustomNames[String(req.user._id)];
          if (customName) {
            creatorDisplayName = customName;
          }
        }

        const recipientToPay = new ToPay({
          userId: resolvedMemberId,
          entryCreator: creatorDisplayName,
          payer: memberName,
          toPay: creatorDisplayName,
          memberId: req.user._id,
          type: "Split",
          status: "Split",
          paymentStatus: "Pending",
          amount: memberAmount,
          date: entryDate,
          time: entryTime,
          description: description ? description.trim() : "",
          isSplit: true,
          splitGroupId,
          originalTotalAmount: totalGroupAmount,
          isMine: false,
          creatorUserId: req.user._id,
        });

        await recipientToPay.save();

        // In-app notification for the recipient member
        await Notification.create({
          userId: recipientMember._id,
          creatorUserId: req.user._id,
          creatorName: req.user.fullName || "A member",
          title: "New Split Entry",
          message: `${req.user.fullName || "A member"} added a Split expense. Your share is ₹${memberAmount}.`,
          entryType: "Split",
          amount: memberAmount,
          reason: description && description.trim() ? description.trim() : "Split expense",
          date: entryDate,
          time: entryTime,
          splitGroupId,
        }).catch((e) => console.error("[Notification Error]:", e.message));

        // Email notification to the recipient member
        if (recipientMember.email && !recipientMember.isUserDeleted) {
          sendEntryNotificationEmail({
            toEmail: recipientMember.email,
            recipientName: recipientMember.fullName,
            creatorName: req.user.fullName || "A member",
            entryType: "Split Expense",
            amount: memberAmount,
            reason: description && description.trim() ? description.trim() : "Split expense",
            date: entryDate,
            time: entryTime,
            isSplit: true,
            splitTotalAmount: totalGroupAmount,
            splitParticipantsCount: totalParticipants,
          }).catch((e) => console.error("[Email Notification Error]:", e.message));
        }
      }
    }

    // In-app notification for the creator
    await Notification.create({
      userId: req.user._id,
      creatorUserId: req.user._id,
      creatorName: req.user.fullName || "You",
      title: "Split Entry Created",
      message: `You created a Split entry of ₹${totalGroupAmount} across ${totalParticipants} participants.`,
      entryType: "Split",
      amount: totalGroupAmount,
      reason: description && description.trim() ? description.trim() : "Split expense",
      date: entryDate,
      time: entryTime,
      splitGroupId,
    }).catch((e) => console.error("[Notification Error]:", e.message));

    // If "Include myself in the split" was checked, automatically create an Expense in ForSelf
    if (addSeparateMine) {
      let myAmount = equalSplitAmount;
      if (isSeparateMode && req.body.myAmount !== undefined && req.body.myAmount !== null) {
        myAmount = Math.trunc(Number(req.body.myAmount));
      }

      await ForSelf.create({
        userId: req.user._id,
        entryCreator: req.user.fullName || "Deep Bhimani",
        creatorName: req.user.fullName || "Deep Bhimani",
        fromName: req.user.fullName || "Deep Bhimani",
        type: "Expense",
        amount: myAmount,
        date: entryDate,
        time: entryTime,
        description: description ? `${description.trim()} (Split share)` : "Split share",
        isSplit: true,
        splitGroupId,
        originalTotalAmount: totalGroupAmount,
        creatorUserId: req.user._id,
      });
    }

    await emitEntrySync({
      actorUserId: req.user._id,
      docs: createdEntries,
      splitGroupIds: [splitGroupId],
    });

    res.status(201).json({
      success: true,
      message: isSeparateMode ? `Split across ${createdEntries.length} entries with custom amounts (Total: ₹${totalGroupAmount}).` : `Split across ${createdEntries.length} entries (₹${equalSplitAmount} each).`,
      data: createdEntries,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get all entries in a split group
// @route   GET /api/entries/split-group/:splitGroupId
const getSplitGroupEntries = async (req, res) => {
  try {
    const entryMembers = await Entry.find({ splitGroupId: req.params.splitGroupId, userId: req.user._id });
    const toPayMembers = await ToPay.find({ splitGroupId: req.params.splitGroupId, userId: req.user._id });
    const forSelfMembers = await ForSelf.find({ splitGroupId: req.params.splitGroupId, userId: req.user._id });
    const allMembers = [...entryMembers, ...toPayMembers, ...forSelfMembers];
    res.json({ success: true, count: allMembers.length, data: allMembers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Update single entry or split group entries
// @route   PUT /api/entries/:id
const updateEntry = async (req, res) => {
  try {
    const { fromName, forName, forFromName, memberId, status, type, paymentStatus, amount, totalAmount, date, time, description } = req.body;
    const targetFromName = fromName || forFromName;
    const entry = await Entry.findOne({ _id: req.params.id, userId: req.user._id });

    if (!entry) {
      return res.status(404).json({ success: false, message: "Entry not found." });
    }

    const entryType = type || (["Add Balance", "Expense", "Loan", "Split"].includes(status) ? status : undefined);
    const entryPaymentStatus = paymentStatus || (["Received", "Pending"].includes(status) ? status : undefined);

    const isCreator = !entry.creatorUserId || String(entry.creatorUserId) === String(req.user._id);

    // If not creator, cannot edit or change status
    if (!isCreator) {
      return res.status(403).json({
        success: false,
        message: "Only the creator of this entry can change the status or edit this entry.",
      });
    }

    // If the entry was auto-settled and amount or member changed, recalculate settlement group
    const wasAutoSettled = Boolean(entry.isAutoSettled);
    let groupUnsettled = false;
    let targetMemberId = memberId;
    if (!targetMemberId && targetFromName && targetFromName !== (entry.fromName || entry.forFromName)) {
      const isMine = /myself/i.test(targetFromName) || /you\s*\(myself\)/i.test(targetFromName);
      if (!isMine) {
        targetMemberId = await resolveOrCreateMember(targetFromName, req.user);
      }
    }
    if (wasAutoSettled && (amount !== undefined || targetMemberId !== undefined)) {
      groupUnsettled = await handleAutoSettledEntryUpdate(entry, amount, targetMemberId);
      if (groupUnsettled) {
        entry.isAutoSettled = false;
        entry.settlementGroupId = null;
        entry.paymentStatus = "Pending";
        entry.status = "Pending";
      }
    }

    // Auto-settled entries cannot have their paymentStatus updated
    if (entry.isAutoSettled && entryPaymentStatus && entryPaymentStatus !== entry.paymentStatus) {
      return res.status(400).json({
        success: false,
        message: "Status cannot be changed for auto-settled entries.",
      });
    }

    // IF THIS IS A SPLIT ENTRY:
    // Update all entries in this split group together across all members
    if (entry.isSplit && entry.splitGroupId) {
      // Check if separate/custom shares update is requested
      const { splits } = req.body;
      if (splits && Array.isArray(splits) && splits.length > 0) {
        let newTotal = 0;
        for (const sp of splits) {
          newTotal += Math.trunc(Number(sp.amount) || 0);
        }

        const commonUpdate = {
          originalTotalAmount: newTotal,
        };
        if (date) commonUpdate.date = normalizeDateToISO(date);
        if (time) commonUpdate.time = normalizeTimeTo24h(time);
        if (description !== undefined) commonUpdate.description = description ? description.trim() : "";

        // Update common fields across all linked entries
        await Entry.updateMany({ splitGroupId: entry.splitGroupId }, { $set: commonUpdate });
        await ToPay.updateMany({ splitGroupId: entry.splitGroupId }, { $set: commonUpdate });
        await ForSelf.updateMany({ splitGroupId: entry.splitGroupId }, { $set: commonUpdate });

        // Update each member's specific share:
        for (const sp of splits) {
          const itemAmount = Math.trunc(Number(sp.amount) || 0);
          if (sp.isMine) {
            await ForSelf.updateMany({ splitGroupId: entry.splitGroupId, userId: req.user._id }, { $set: { amount: itemAmount } });
          } else {
            // Update creator's entry
            if (sp._id) {
              await Entry.findByIdAndUpdate(sp._id, { $set: { amount: itemAmount } });
            }
            // Update reciprocal entry in recipient's ToPay
            if (sp.memberId) {
              await ToPay.updateMany({ splitGroupId: entry.splitGroupId, userId: sp.memberId }, { $set: { amount: itemAmount } });
            }
          }
        }

        if (entryPaymentStatus) {
          entry.paymentStatus = entryPaymentStatus;
          await entry.save();

          // Sync status to recipient's ToPay
          const reciprocalStatus = entryPaymentStatus === "Received" ? "Paid" : "Pending";
          await ToPay.updateMany({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } }, { $set: { paymentStatus: reciprocalStatus, status: reciprocalStatus } });

          // Notify recipient members
          const recipients = await ToPay.find({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } });
          for (const recip of recipients) {
            await Notification.create({
              userId: recip.userId,
              creatorUserId: req.user._id,
              creatorName: req.user.fullName || "Creator",
              title: reciprocalStatus === "Paid" ? "Payment Received" : "Payment Status Updated",
              message: `${req.user.fullName || "Creator"} marked the payment of ₹${recip.amount} as ${reciprocalStatus === "Paid" ? "Received (Paid)" : "Pending"}.`,
              entryType: "Split",
              amount: recip.amount,
              reason: recip.description || "Split status update",
              date: recip.date,
              time: recip.time,
              splitGroupId: entry.splitGroupId,
            }).catch((e) => console.error("[Notification Error]:", e.message));
          }
        }

        const updatedEntries = await Entry.find({ splitGroupId: entry.splitGroupId, userId: req.user._id });
        await emitEntrySync({
          actorUserId: req.user._id,
          docs: updatedEntries,
          splitGroupIds: [entry.splitGroupId],
        });
        return res.json({
          success: true,
          message: `Updated split entries with custom member amounts (Total: ₹${newTotal}).`,
          isSplitGroupUpdate: true,
          data: updatedEntries,
        });
      }

      // EQUAL SPLIT UPDATE:
      // Count participants across Entry, ToPay, and ForSelf for this creator
      const creatorEntries = await Entry.find({ splitGroupId: entry.splitGroupId, userId: req.user._id });
      const creatorToPay = await ToPay.find({ splitGroupId: entry.splitGroupId, userId: req.user._id });
      const creatorForSelf = await ForSelf.find({ splitGroupId: entry.splitGroupId, userId: req.user._id });
      const groupCount = creatorEntries.length + creatorToPay.length + creatorForSelf.length || 1;

      let perPersonAmount = entry.amount;
      let calculatedTotal = entry.originalTotalAmount || entry.amount * groupCount;

      if (totalAmount !== undefined && totalAmount !== null && Number(totalAmount) > 0) {
        calculatedTotal = Math.trunc(Number(totalAmount));
        perPersonAmount = Math.trunc(calculatedTotal / groupCount);
      } else if (amount !== undefined && Number(amount) > 0) {
        perPersonAmount = Math.trunc(Number(amount));
        calculatedTotal = perPersonAmount * groupCount;
      }

      const updateData = {
        amount: perPersonAmount,
        originalTotalAmount: calculatedTotal,
      };

      if (date) updateData.date = normalizeDateToISO(date);
      if (time) updateData.time = normalizeTimeTo24h(time);
      if (description !== undefined) updateData.description = description ? description.trim() : "";

      // Update group fields across all split members in Entry, ToPay, and ForSelf
      await Entry.updateMany({ splitGroupId: entry.splitGroupId }, { $set: updateData });
      await ToPay.updateMany({ splitGroupId: entry.splitGroupId }, { $set: updateData });
      await ForSelf.updateMany({ splitGroupId: entry.splitGroupId }, { $set: updateData });

      // Update paymentStatus for this specific entry and sync to recipient's ToPay
      if (entryPaymentStatus) {
        entry.paymentStatus = entryPaymentStatus;
        await entry.save();

        const reciprocalStatus = entryPaymentStatus === "Received" ? "Paid" : "Pending";
        await ToPay.updateMany({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } }, { $set: { paymentStatus: reciprocalStatus, status: reciprocalStatus } });

        // Notify recipient members
        const recipients = await ToPay.find({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } });
        for (const recip of recipients) {
          await Notification.create({
            userId: recip.userId,
            creatorUserId: req.user._id,
            creatorName: req.user.fullName || "Creator",
            title: reciprocalStatus === "Paid" ? "Payment Received" : "Payment Status Updated",
            message: `${req.user.fullName || "Creator"} marked the payment of ₹${recip.amount} as ${reciprocalStatus === "Paid" ? "Received (Paid)" : "Pending"}.`,
            entryType: "Split",
            amount: recip.amount,
            reason: recip.description || "Split status update",
            date: recip.date,
            time: recip.time,
            splitGroupId: entry.splitGroupId,
          }).catch((e) => console.error("[Notification Error]:", e.message));
        }
      }

      const updatedEntries = await Entry.find({ splitGroupId: entry.splitGroupId, userId: req.user._id });

      await emitEntrySync({
        actorUserId: req.user._id,
        docs: updatedEntries,
        splitGroupIds: [entry.splitGroupId],
      });

      return res.json({
        success: true,
        message: `Updated split entries (₹${perPersonAmount} each).`,
        isSplitGroupUpdate: true,
        data: updatedEntries,
      });
    }

    // NON-SPLIT (SINGLE) ENTRY:
    const oldMemberId = entry.memberId ? String(entry.memberId) : null;
    const oldSplitGroupId = entry.splitGroupId || null;
    const oldAmount = entry.amount;
    const oldDate = entry.date;
    const oldType = entry.type;

    if (targetFromName) {
      entry.fromReceive = targetFromName;
      const isMine = /myself/i.test(targetFromName) || /you\s*\(myself\)/i.test(targetFromName);
      if (!isMine) {
        const resolvedId = targetMemberId || (await resolveOrCreateMember(targetFromName, req.user));
        if (resolvedId) entry.memberId = resolvedId;
      } else {
        entry.memberId = null;
      }
    }
    if (entryType) {
      entry.type = entryType;
      entry.status = entryType;
    }
    if (!groupUnsettled && entryPaymentStatus) {
      entry.paymentStatus = entryPaymentStatus;
    }
    if (amount !== undefined) entry.amount = Math.trunc(Number(amount));
    if (date) entry.date = normalizeDateToISO(date);
    if (time) entry.time = normalizeTimeTo24h(time);
    if (description !== undefined) entry.description = description ? description.trim() : "";

    const newMemberId = entry.memberId ? String(entry.memberId) : null;
    let existingRecipOwnerId = null;
    if (oldSplitGroupId) {
      const existingRecip = await ToPay.findOne({ splitGroupId: oldSplitGroupId, userId: { $ne: req.user._id } })
        .select("userId")
        .lean();
      if (existingRecip?.userId) {
        existingRecipOwnerId = String(existingRecip.userId);
      }
    }
    const memberChanged =
      oldMemberId !== newMemberId || Boolean(existingRecipOwnerId && existingRecipOwnerId !== newMemberId);

    if (memberChanged) {
      // 1. Notify old member ("Entry Deleted") and remove old member's reciprocal ToPay entry
      if (oldSplitGroupId) {
        const oldRecipients = await ToPay.find({ splitGroupId: oldSplitGroupId, userId: { $ne: req.user._id } });
        for (const recip of oldRecipients) {
          await Notification.create({
            userId: recip.userId,
            creatorUserId: req.user._id,
            creatorName: req.user.fullName || "A member",
            title: "Entry Deleted",
            message: `${req.user.fullName || "A member"} deleted the ${oldType || "entry"} of ₹${recip.amount}.`,
            entryType: oldType,
            amount: recip.amount,
            reason: "Deleted by creator",
            date: entry.date,
            time: entry.time,
          }).catch((e) => console.error("[Notification Error]:", e.message));
        }
        await ToPay.deleteMany({ splitGroupId: oldSplitGroupId, userId: { $ne: req.user._id } });
      } else if (oldMemberId && oldMemberId !== String(req.user._id)) {
        const oldLegacyFilter = {
          userId: oldMemberId,
          memberId: req.user._id,
          amount: oldAmount,
          date: oldDate,
          splitGroupId: null,
        };
        const oldRecipients = await ToPay.find(oldLegacyFilter);
        for (const recip of oldRecipients) {
          await Notification.create({
            userId: recip.userId,
            creatorUserId: req.user._id,
            creatorName: req.user.fullName || "A member",
            title: "Entry Deleted",
            message: `${req.user.fullName || "A member"} deleted the ${oldType || "entry"} of ₹${recip.amount}.`,
            entryType: oldType,
            amount: recip.amount,
            reason: "Deleted by creator",
            date: entry.date,
            time: entry.time,
          }).catch((e) => console.error("[Notification Error]:", e.message));
        }
        await ToPay.deleteMany(oldLegacyFilter);
      }

      // 2. Create fresh reciprocal ToPay entry for the new member (if another member)
      const isOtherRegisteredMember = Boolean(newMemberId && newMemberId !== String(req.user._id));
      const newLinkGroupId = isOtherRegisteredMember ? `sync_${crypto.randomBytes(6).toString("hex")}` : null;
      entry.splitGroupId = newLinkGroupId;
      await entry.save();

      // Update creator's existing notification if linked to oldSplitGroupId
      if (oldSplitGroupId) {
        await Notification.updateMany(
          { splitGroupId: oldSplitGroupId, userId: req.user._id },
          {
            $set: {
              splitGroupId: newLinkGroupId,
              message: `You added a ${entry.type} entry of ₹${entry.amount} for ${entry.fromReceive || "member"}.`,
              entryType: entry.type,
              amount: entry.amount,
              date: entry.date,
              time: entry.time,
            },
          }
        ).catch(() => null);
      }

      if (isOtherRegisteredMember) {
        await Member.findByIdAndUpdate(newMemberId, { $addToSet: { members: req.user._id } }).catch(() => null);

        const recipientMember = await Member.findById(newMemberId).catch(() => null);
        let creatorDisplayName = req.user.fullName || "You";
        if (recipientMember && recipientMember.memberCustomNames) {
          const customName =
            typeof recipientMember.memberCustomNames.get === "function"
              ? recipientMember.memberCustomNames.get(String(req.user._id))
              : recipientMember.memberCustomNames[String(req.user._id)];
          if (customName) {
            creatorDisplayName = customName;
          }
        }

        const reciprocalStatus = entry.paymentStatus === "Received" ? "Paid" : "Pending";
        const recipientToPay = new ToPay({
          userId: newMemberId,
          entryCreator: creatorDisplayName,
          payer: entry.fromReceive || recipientMember?.fullName || "Participant",
          toPay: creatorDisplayName,
          memberId: req.user._id,
          type: entry.type,
          status: entry.type,
          paymentStatus: reciprocalStatus,
          amount: entry.amount,
          date: entry.date,
          time: entry.time,
          description: entry.description,
          isSplit: false,
          splitGroupId: newLinkGroupId,
          creatorUserId: req.user._id,
        });
        await recipientToPay.save();

        if (recipientMember) {
          const cleanReason = entry.description || "No description provided";
          await Notification.create({
            userId: recipientMember._id,
            creatorUserId: req.user._id,
            creatorName: req.user.fullName || "A member",
            title: `New ${entry.type} Entry`,
            message: `${req.user.fullName || "A member"} added a ${entry.type} entry of ₹${entry.amount} involving you.`,
            entryType: entry.type,
            amount: entry.amount,
            reason: cleanReason,
            date: entry.date,
            time: entry.time,
            splitGroupId: newLinkGroupId,
          }).catch((e) => console.error("[Notification Error]:", e.message));

          if (recipientMember.email && !recipientMember.isUserDeleted) {
            sendEntryNotificationEmail({
              toEmail: recipientMember.email,
              recipientName: recipientMember.fullName,
              creatorName: req.user.fullName || "A member",
              entryType: entry.type,
              amount: entry.amount,
              reason: cleanReason,
              date: entry.date,
              time: entry.time,
              isSplit: false,
            }).catch((e) => console.error("[Email Notification Error]:", e.message));
          }
        }
      }
    } else {
      await entry.save();

      // If entry has a linked reciprocal ToPay entry (via splitGroupId)
      if (entry.splitGroupId) {
        const reciprocalUpdate = {};
        if (amount !== undefined) reciprocalUpdate.amount = entry.amount;
        if (entryType) {
          reciprocalUpdate.type = entryType;
          reciprocalUpdate.status = entryType;
        }
        if (date) reciprocalUpdate.date = entry.date;
        if (time) reciprocalUpdate.time = entry.time;
        if (description !== undefined) reciprocalUpdate.description = entry.description;
        if (targetFromName) reciprocalUpdate.forName = targetFromName;
        if (entryPaymentStatus) {
          const reciprocalStatus = entryPaymentStatus === "Received" ? "Paid" : "Pending";
          reciprocalUpdate.paymentStatus = reciprocalStatus;
          reciprocalUpdate.status = reciprocalStatus;
        }

        await ToPay.updateMany({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } }, { $set: reciprocalUpdate });

        if (entryPaymentStatus) {
          const reciprocalStatus = entryPaymentStatus === "Received" ? "Paid" : "Pending";
          const recipients = await ToPay.find({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } });
          for (const recip of recipients) {
            await Notification.create({
              userId: recip.userId,
              creatorUserId: req.user._id,
              creatorName: req.user.fullName || "Creator",
              title: reciprocalStatus === "Paid" ? "Payment Received" : "Payment Status Updated",
              message: `${req.user.fullName || "Creator"} marked the payment of ₹${entry.amount} as ${reciprocalStatus === "Paid" ? "Received (Paid)" : "Pending"}.`,
              entryType: entry.type,
              amount: entry.amount,
              reason: entry.description || "Status update",
              date: entry.date,
              time: entry.time,
              splitGroupId: entry.splitGroupId,
            }).catch((e) => console.error("[Notification Error]:", e.message));
          }
        }
      }
    }

    await emitEntrySync({
      actorUserId: req.user._id,
      docs: [entry],
      splitGroupIds: [oldSplitGroupId, entry.splitGroupId].filter(Boolean),
      extraUserIds: [oldMemberId, existingRecipOwnerId, newMemberId].filter(Boolean),
    });

    res.json({ success: true, data: entry, message: "Entry updated successfully." });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Delete single entry
// @route   DELETE /api/entries/:id
const deleteEntry = async (req, res) => {
  try {
    const entry = await Entry.findOne({ _id: req.params.id, userId: req.user._id });
    if (!entry) {
      return res.status(404).json({ success: false, message: "Entry not found." });
    }

    const isCreator = !entry.creatorUserId || String(entry.creatorUserId) === String(req.user._id);
    if (!isCreator) {
      return res.status(403).json({
        success: false,
        message: "Only the creator of this entry can delete it.",
      });
    }

    if (entry.isAutoSettled || entry.settlementGroupId) {
      await handleAutoSettledEntryDelete(entry);
    }

    if (entry.splitGroupId) {
      // Notify recipient members before deleting
      const recipients = await ToPay.find({ splitGroupId: entry.splitGroupId, userId: { $ne: req.user._id } });
      for (const recip of recipients) {
        await Notification.create({
          userId: recip.userId,
          creatorUserId: req.user._id,
          creatorName: req.user.fullName || "A member",
          title: "Entry Deleted",
          message: `${req.user.fullName || "A member"} deleted the ${entry.type || "entry"} of ₹${recip.amount}.`,
          entryType: entry.type,
          amount: recip.amount,
          reason: "Entry deleted by creator",
          date: entry.date,
          time: entry.time,
        }).catch((e) => console.error("[Notification Error]:", e.message));
      }

      const splitUserIds = await getSplitGroupUserIds(entry.splitGroupId);

      // Cascade delete across all linked entries in Entry, ToPay, and ForSelf
      await Entry.deleteMany({ splitGroupId: entry.splitGroupId });
      await ToPay.deleteMany({ splitGroupId: entry.splitGroupId });
      await ForSelf.deleteMany({ splitGroupId: entry.splitGroupId });

      emitToUsers([req.user._id, entry.memberId, entry.creatorUserId, ...splitUserIds], {
        type: "sync",
        actorUserId: req.user._id,
        scopes: ["to-receive", "to-pay", "for-self", "dashboard", "members", "notifications"],
      });

      return res.json({ success: true, message: "Entry deleted across all members successfully." });
    }

    await Entry.findByIdAndDelete(entry._id);
    emitToUsers([req.user._id, entry.memberId, entry.creatorUserId], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["to-receive", "to-pay", "dashboard", "members"],
    });
    res.json({ success: true, message: "Entry deleted successfully." });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk update status or type for entries
// @route   POST /api/entries/bulk-status
const bulkUpdateStatus = async (req, res) => {
  try {
    const { ids, status, type, paymentStatus, isTypeUpdate } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No entries selected." });
    }

    // Find all selected entries belonging to this user
    const selectedEntries = await Entry.find({ _id: { $in: ids }, userId: req.user._id });
    const validEntries = [];
    let skippedCount = 0;

    for (const item of selectedEntries) {
      const isCreator = !item.creatorUserId || String(item.creatorUserId) === String(req.user._id);
      if (isCreator) {
        validEntries.push(item);
      } else {
        skippedCount++;
      }
    }

    if (validEntries.length === 0) {
      return res.status(400).json({
        success: false,
        message: "None of the selected entries can be updated because you are not their creator.",
        updatedCount: 0,
        skippedCount,
      });
    }

    const targetPaymentStatus = paymentStatus || (["Received", "Pending"].includes(status) && !isTypeUpdate ? status : null);
    const targetType = type || (["Add Balance", "Expense", "Loan", "Split", "Installment"].includes(status) || isTypeUpdate ? type || status : null);

    let finalValidEntries = validEntries;
    if (targetPaymentStatus) {
      const autoSettled = validEntries.filter((e) => e.isAutoSettled);
      if (autoSettled.length > 0) {
        skippedCount += autoSettled.length;
        finalValidEntries = validEntries.filter((e) => !e.isAutoSettled);
      }
      if (finalValidEntries.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Status cannot be changed for auto-settled entries.",
          updatedCount: 0,
          skippedCount,
        });
      }
      if (targetPaymentStatus === "Pending") {
        const installments = finalValidEntries.filter((e) => e.type === "Installment");
        if (installments.length > 0) {
          skippedCount += installments.length;
          finalValidEntries = finalValidEntries.filter((e) => e.type !== "Installment");
        }
        if (finalValidEntries.length === 0) {
          return res.status(400).json({
            success: false,
            message: "Installment entries always remain Received.",
            updatedCount: 0,
            skippedCount,
          });
        }
      }
    }

    const validIds = finalValidEntries.map((e) => e._id);

    if (targetType) {
      updateData.type = targetType;
      updateData.status = targetType;
    }
    if (targetPaymentStatus) {
      updateData.paymentStatus = targetPaymentStatus;
    }

    await Entry.updateMany({ _id: { $in: validIds } }, { $set: updateData });

    // Handle reciprocal entries in ToPay for entries with splitGroupId
    const splitGroupIds = validEntries.filter((e) => e.splitGroupId).map((e) => e.splitGroupId);
    if (splitGroupIds.length > 0 && targetPaymentStatus) {
      const reciprocalStatus = targetPaymentStatus === "Received" ? "Paid" : "Pending";
      await ToPay.updateMany({ splitGroupId: { $in: splitGroupIds }, userId: { $ne: req.user._id } }, { $set: { paymentStatus: reciprocalStatus, status: reciprocalStatus } });

      // Notify recipient members
      const recipients = await ToPay.find({ splitGroupId: { $in: splitGroupIds }, userId: { $ne: req.user._id } });
      for (const recip of recipients) {
        await Notification.create({
          userId: recip.userId,
          creatorUserId: req.user._id,
          creatorName: req.user.fullName || "Creator",
          title: reciprocalStatus === "Paid" ? "Payment Received" : "Payment Status Updated",
          message: `${req.user.fullName || "Creator"} marked the payment of ₹${recip.amount} as ${reciprocalStatus === "Paid" ? "Received (Paid)" : "Pending"}.`,
          entryType: recip.type,
          amount: recip.amount,
          reason: recip.description || "Bulk status update",
          date: recip.date,
          time: recip.time,
          splitGroupId: recip.splitGroupId,
        }).catch((e) => console.error("[Notification Error]:", e.message));
      }
    }

    // Also handle regular entries with memberId
    const regularEntries = validEntries.filter((e) => !e.splitGroupId && e.memberId);
    if (regularEntries.length > 0 && targetPaymentStatus) {
      const reciprocalStatus = targetPaymentStatus === "Received" ? "Paid" : "Pending";
      for (const reg of regularEntries) {
        await ToPay.updateMany({ userId: reg.memberId, memberId: req.user._id, amount: reg.amount, date: reg.date }, { $set: { paymentStatus: reciprocalStatus, status: reciprocalStatus } });
      }
    }

    await emitEntrySync({
      actorUserId: req.user._id,
      docs: finalValidEntries,
      splitGroupIds,
    });

    res.json({
      success: true,
      updatedCount: validEntries.length,
      skippedCount,
      message: skippedCount > 0 ? `${validEntries.length} entries updated. ${skippedCount} skipped (only creators can modify).` : `${validEntries.length} entries updated successfully.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk delete entries
// @route   POST /api/entries/bulk-delete
const bulkDeleteEntries = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No entries selected." });
    }

    const selectedEntries = await Entry.find({ _id: { $in: ids }, userId: req.user._id });
    const validEntries = [];
    let skippedCount = 0;

    for (const item of selectedEntries) {
      const isCreator = !item.creatorUserId || String(item.creatorUserId) === String(req.user._id);
      if (isCreator) {
        validEntries.push(item);
      } else {
        skippedCount++;
      }
    }

    if (validEntries.length === 0) {
      return res.status(400).json({
        success: false,
        message: "None of the selected entries can be deleted because you are not their creator.",
        deletedCount: 0,
        skippedCount,
      });
    }

    const splitGroupIdsToDelete = new Set();
    const regularIdsToDelete = [];

    for (const item of validEntries) {
      if (item.isAutoSettled || item.settlementGroupId) {
        await handleAutoSettledEntryDelete(item);
      }
      if (item.splitGroupId) {
        splitGroupIdsToDelete.add(item.splitGroupId);
      } else {
        regularIdsToDelete.push(item._id);
      }
    }

    let splitUserIds = [];
    if (splitGroupIdsToDelete.size > 0) {
      const groupIds = Array.from(splitGroupIdsToDelete);
      splitUserIds = await getSplitGroupUserIds(groupIds);

      // Notify recipients before deleting
      const recipients = await ToPay.find({ splitGroupId: { $in: groupIds }, userId: { $ne: req.user._id } });
      for (const recip of recipients) {
        await Notification.create({
          userId: recip.userId,
          creatorUserId: req.user._id,
          creatorName: req.user.fullName || "A member",
          title: "Entry Deleted",
          message: `${req.user.fullName || "A member"} deleted the ${recip.type || "entry"} of ₹${recip.amount}.`,
          entryType: recip.type,
          amount: recip.amount,
          reason: "Deleted by creator",
          date: recip.date,
          time: recip.time,
        }).catch((e) => console.error("[Notification Error]:", e.message));
      }

      await Entry.deleteMany({ splitGroupId: { $in: groupIds } });
      await ToPay.deleteMany({ splitGroupId: { $in: groupIds } });
      await ForSelf.deleteMany({ splitGroupId: { $in: groupIds } });
    }

    if (regularIdsToDelete.length > 0) {
      await Entry.deleteMany({ _id: { $in: regularIdsToDelete } });
    }

    emitToUsers([req.user._id, ...extractUserIdsFromDocs(validEntries), ...splitUserIds], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["to-receive", "to-pay", "for-self", "dashboard", "members", "notifications"],
    });

    res.json({
      success: true,
      deletedCount: validEntries.length,
      skippedCount,
      message: skippedCount > 0 ? `${validEntries.length} entries deleted. ${skippedCount} skipped (only creators can delete).` : `${validEntries.length} entries deleted successfully.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getEntries,
  getSplitGroupEntries,
  createEntry,
  updateEntry,
  deleteEntry,
  bulkUpdateStatus,
  bulkDeleteEntries,
};
