const mongoose = require("mongoose");
const Member = require("../models/Member");
const Entry = require("../models/Entry");
const ToPay = require("../models/ToPay");
const Profile = require("../models/Profile");
const Notification = require("../models/Notification");
const { sendInviteEmail } = require("../utils/email");
const { capitalizeName, compareEntriesLatestFirst } = require("../utils/formatters");
const { emitToUsers, emitToAll } = require("../utils/realtimeHub");

// Helper to safely get the current logged-in member document, creating or syncing it if necessary
const getOrSyncCurrentUser = async (reqUser) => {
  if (!reqUser) return null;
  let currentUser = null;
  if (reqUser._id) {
    currentUser = await Member.findById(reqUser._id);
  }
  if (!currentUser && reqUser.email) {
    currentUser = await Member.findOne({ email: reqUser.email.toLowerCase().trim() });
  }
  if (!currentUser && reqUser._id) {
    // Check if user exists in Profile collection
    const profile =
      (await Profile.findOne({
        $or: [{ _id: reqUser._id }, { email: (reqUser.email || "").toLowerCase().trim() }],
      })) || (await Profile.findOne());

    if (profile) {
      currentUser = await Member.findOne({
        $or: [{ _id: profile._id }, { email: profile.email.toLowerCase().trim() }],
      });
      if (!currentUser) {
        currentUser = new Member({
          _id: profile._id,
          fullName: profile.fullName || "Admin",
          email: profile.email.toLowerCase().trim(),
          username: profile.username || profile.email.split("@")[0],
          phoneNumber: profile.phoneNumber || "",
          avatarColor: profile.avatarColor || "#1976d2",
          bio: profile.bio || "",
          hasLoggedIn: true,
          joinDate: new Date(),
          members: [],
        });
        try {
          await currentUser.save();
        } catch (saveErr) {
          console.warn("Could not auto-create Member document from profile:", saveErr.message);
        }
      }
    }
  }
  if (!currentUser && reqUser.email) {
    currentUser = new Member({
      _id: reqUser._id,
      fullName: reqUser.fullName || "User",
      email: reqUser.email.toLowerCase().trim(),
      username: reqUser.username || reqUser.email.split("@")[0],
      phoneNumber: reqUser.phoneNumber || "",
      avatarColor: reqUser.avatarColor || "#1976d2",
      hasLoggedIn: true,
      joinDate: new Date(),
      members: [],
    });
    try {
      await currentUser.save();
    } catch (saveErr) {
      console.warn("Could not auto-create Member document fallback:", saveErr.message);
    }
  }
  if (currentUser && !currentUser.members) {
    currentUser.members = [];
  }
  return currentUser;
};

// Generate random password meeting validation requirements:
// At least 8 chars, uppercase, lowercase, number, symbol
const generateSecurePassword = () => {
  const uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lowers = "abcdefghijkmnopqrstuvwxyz";
  const numbers = "23456789";
  const symbols = "!@#$%&*";
  const all = uppers + lowers + numbers + symbols;

  let pwd = "";
  pwd += uppers[Math.floor(Math.random() * uppers.length)];
  pwd += lowers[Math.floor(Math.random() * lowers.length)];
  pwd += numbers[Math.floor(Math.random() * numbers.length)];
  pwd += symbols[Math.floor(Math.random() * symbols.length)];

  for (let i = 0; i < 6; i++) {
    pwd += all[Math.floor(Math.random() * all.length)];
  }

  return pwd
    .split("")
    .sort(() => 0.5 - Math.random())
    .join("");
};

const getAppUrl = (req) => {
  const origin = req ? (typeof req.get === "function" ? req.get("origin") : req.headers && req.headers.origin) : null;
  if (origin) {
    return origin.replace(/\/+$/, "");
  }
  if (process.env.APP_URL && !process.env.APP_URL.includes("moneyflow.onrender.com") && !process.env.APP_URL.includes("localhost")) {
    return process.env.APP_URL.replace(/\/+$/, "");
  }
  return process.env.APP_URL || "https://moneyflow-5a2a.onrender.com";
};

const deliverMemberInvite = async ({ member, inviterId, appUrl, inviteDate }) => {
  const inviteLink = `${appUrl}/login?from=mail&invited=true${member.email ? `&email=${encodeURIComponent(member.email)}` : ""}`;
  let temporaryPassword = member.password;
  if (!temporaryPassword || temporaryPassword.startsWith("$2a$") || temporaryPassword.startsWith("$2b$")) {
    temporaryPassword = generateSecurePassword();
    member.password = temporaryPassword; // will be hashed by pre-save hook
  }

  const emailResult = await sendInviteEmail({
    toEmail: member.email,
    fullName: member.fullName,
    username: member.username,
    temporaryPassword,
    inviteLink,
  });

  if (emailResult.success) {
    member.inviteSent = true;
    member.lastInviteSentAt = inviteDate;
    member.invitedBy = inviterId;
    member.inviterLinked = false;
    member.isUserDeleted = false;
  }

  return { emailResult, temporaryPassword };
};

// @desc    Get all members for the authenticated user
// @route   GET /api/members
const getMembers = async (req, res) => {
  try {
    const { search } = req.query;
    const currentUser = await getOrSyncCurrentUser(req.user);
    if (!currentUser) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const currentUserId = currentUser._id;

    // If invited by another user and not yet linked, automatically add inviter to members list
    if (currentUser.invitedBy && !currentUser.inviterLinked) {
      if (!currentUser.members) currentUser.members = [];
      const hasInviter = currentUser.members.some((mId) => String(mId) === String(currentUser.invitedBy));
      if (!hasInviter) {
        currentUser.members.push(currentUser.invitedBy);
      }
      currentUser.inviterLinked = true;
      await currentUser.save();
    }

    const memberIds = Array.isArray(currentUser.members) ? currentUser.members : [];

    // Only return members currently active in the user's directory
    const andConditions = [{ _id: { $ne: currentUserId } }, { _id: { $in: memberIds } }];

    if (search && search.trim()) {
      andConditions.push({
        $or: [{ fullName: { $regex: search.trim(), $options: "i" } }, { email: { $regex: search.trim(), $options: "i" } }, { phoneNumber: { $regex: search.trim(), $options: "i" } }, { username: { $regex: search.trim(), $options: "i" } }],
      });
    }

    let [members, userReceiveEntries, userPayEntries] = await Promise.all([
      Member.find({ $and: andConditions }).sort({ createdAt: -1 }),
      Entry.find({ userId: currentUserId }).lean(),
      ToPay.find({ userId: currentUserId }).lean(),
    ]);

    // Auto-merge any legacy duplicate pair: an unjoined no-email placeholder alongside an email/joined member with the same display name
    if (!search && members.length > 1) {
      const getEffectiveName = (m) => {
        const cName = getCustomMapValue(currentUser?.memberCustomNames, m._id.toString());
        return capitalizeName(cName || m.fullName || "").toLowerCase().trim();
      };
      const noEmailPlaceholders = members.filter(
        (m) => !m.email && !m.hasLoggedIn && !m.joinDate
      );
      const emailMembers = members.filter((m) => Boolean(m.email && m.email.trim()));
      let mergedAny = false;
      for (const ph of noEmailPlaceholders) {
        const phName = getEffectiveName(ph);
        if (!phName) continue;
        const target =
          emailMembers.find((m) => getEffectiveName(m) === phName && (m.hasLoggedIn || m.joinDate)) ||
          emailMembers.find((m) => getEffectiveName(m) === phName);
        if (target && String(target._id) !== String(ph._id)) {
          const customPhone = getCustomMapValue(currentUser?.memberCustomPhoneNumbers, ph._id.toString());
          const targetCustomName = getCustomMapValue(currentUser?.memberCustomNames, target._id.toString());
          await mergePlaceholderIntoJoinedMember({
            placeholderMember: ph,
            targetMember: target,
            currentUser,
            fullName: targetCustomName || capitalizeName(ph.fullName || target.fullName || ""),
            phoneNumber: customPhone,
          });
          mergedAny = true;
        }
      }
      if (mergedAny) {
        const updatedIds = Array.isArray(currentUser.members) ? currentUser.members : [];
        [members, userReceiveEntries, userPayEntries] = await Promise.all([
          Member.find({ $and: [{ _id: { $ne: currentUserId } }, { _id: { $in: updatedIds } }] }).sort({ createdAt: -1 }),
          Entry.find({ userId: currentUserId }).lean(),
          ToPay.find({ userId: currentUserId }).lean(),
        ]);
      }
    }

    // Ensure current user has a contact snapshot (name and phone) for every member in their directory
    // so future profile updates by other members NEVER affect this user's member list!
    let needsSave = false;
    if (currentUser) {
      if (!currentUser.memberCustomNames) currentUser.memberCustomNames = new Map();
      if (!currentUser.memberCustomPhoneNumbers) currentUser.memberCustomPhoneNumbers = new Map();

      for (const m of members) {
        const mIdStr = m._id.toString();
        const hasCustomName = typeof currentUser.memberCustomNames.get === "function" ? currentUser.memberCustomNames.has(mIdStr) : currentUser.memberCustomNames[mIdStr] !== undefined;

        if (!hasCustomName) {
          currentUser.memberCustomNames.set(mIdStr, capitalizeName(m.fullName || ""));
          needsSave = true;
        }

        const hasCustomPhone = typeof currentUser.memberCustomPhoneNumbers.get === "function" ? currentUser.memberCustomPhoneNumbers.has(mIdStr) : currentUser.memberCustomPhoneNumbers[mIdStr] !== undefined;

        if (!hasCustomPhone) {
          currentUser.memberCustomPhoneNumbers.set(mIdStr, m.phoneNumber || "");
          needsSave = true;
        }
      }

      if (needsSave) {
        try {
          await currentUser.save();
        } catch (saveErr) {
          console.warn("Could not snapshot member directory defaults:", saveErr.message);
        }
      }
    }

    const customNames = currentUser && currentUser.memberCustomNames ? currentUser.memberCustomNames : null;
    const customPhones = currentUser && currentUser.memberCustomPhoneNumbers ? currentUser.memberCustomPhoneNumbers : null;
    const inviteDates = currentUser && currentUser.memberInviteDates ? currentUser.memberInviteDates : null;

    const formattedMembers = await Promise.all(
      members.map(async (m) => {
        const mObj = m.toObject ? m.toObject() : { ...m };
        const mIdStr = m._id.toString();

        // 1. Name preservation: caller's custom member name ("without only name")
        let customName = null;
        if (customNames) {
          customName = typeof customNames.get === "function" ? customNames.get(mIdStr) : customNames[mIdStr];
        }
        if (customName !== undefined && customName !== null) {
          mObj.fullName = capitalizeName(customName);
        } else {
          mObj.fullName = capitalizeName(mObj.fullName);
        }

        // 1b. Phone preservation: caller's custom member phone number for their own list
        let customPhone = null;
        if (customPhones) {
          customPhone = typeof customPhones.get === "function" ? customPhones.get(mIdStr) : customPhones[mIdStr];
        }
        if (customPhone !== undefined && customPhone !== null) {
          mObj.phoneNumber = customPhone;
        }

        // 2. Invite Date: only show if the CURRENT USER actually invited this member in this relationship
        let callerInviteDate = null;
        if (inviteDates) {
          callerInviteDate = typeof inviteDates.get === "function" ? inviteDates.get(mIdStr) : inviteDates[mIdStr];
        }

        if (callerInviteDate) {
          mObj.lastInviteSentAt = callerInviteDate;
          mObj.inviteSent = true;
        } else {
          // Current user did NOT send an invite to this member -> do not show invite date
          mObj.lastInviteSentAt = null;
          mObj.inviteSent = false;
        }

        // 3. Compute Pending to Receive & Pending to Pay amounts for this member
        const mOrigName = (m.fullName || "").toLowerCase().trim();
        const mCustName = (customName || "").toLowerCase().trim();

        const isMatch = (e) => doesEntryMatchMember(e, mIdStr, mOrigName, mCustName);

        const mReceiveEntries = userReceiveEntries.filter(isMatch);
        const mPayEntries = userPayEntries.filter(isMatch);

        let { pendingReceiveAmount, pendingPayAmount } = computeMemberPendingBalances(mReceiveEntries, mPayEntries);

        // Auto-settle if pending receive and pending pay are equal (e.g. ₹ 7,197 == ₹ 7,197)
        if (pendingReceiveAmount > 0 && Math.abs(pendingReceiveAmount - pendingPayAmount) < 0.01) {
          await autoSettleMemberEntriesIfBalanced(req.user._id, currentUser, m);
          pendingReceiveAmount = 0;
          pendingPayAmount = 0;
        }

        mObj.pendingReceiveAmount = Math.trunc(pendingReceiveAmount);
        mObj.pendingPayAmount = Math.trunc(pendingPayAmount);
        mObj.totalEntries = mReceiveEntries.length + mPayEntries.length;

        return mObj;
      }),
    );

    res.json({ success: true, count: formattedMembers.length, data: formattedMembers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create new member & optionally send invite link
// @route   POST /api/members
const createMember = async (req, res) => {
  try {
    const { fullName, phoneNumber, email, username, password, sendLink } = req.body;

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ success: false, message: "Full name is required." });
    }

    const formattedFullName = capitalizeName(fullName.trim());

    const cleanEmail = email ? email.trim().toLowerCase() : "";
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: "Email address is required." });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address." });
    }

    // Prevent inviting own logged-in email
    if (req.user && req.user.email && req.user.email.toLowerCase().trim() === cleanEmail) {
      return res.status(400).json({
        success: false,
        message: "You cannot invite your own email address.",
      });
    }

    // Check if member already exists in the system
    const existingMember = await Member.findOne({
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    });

    if (existingMember) {
      // 1. Is this member already in the current user's members directory?
      const currentUser = await getOrSyncCurrentUser(req.user);
      if (!currentUser) {
        return res.status(400).json({
          success: false,
          message: "Failed to identify the logged-in user account.",
        });
      }

      if (!currentUser.members) currentUser.members = [];

      const isAlreadyInDirectory = currentUser.members.some((mId) => String(mId) === String(existingMember._id));

      if (isAlreadyInDirectory) {
        return res.status(400).json({
          success: false,
          message: "This member is already in your members list.",
        });
      }

      const isActiveJoinedUser = Boolean(!existingMember.isUserDeleted && (existingMember.hasLoggedIn || existingMember.joinDate));

      // Check if currentUser already has an unjoined no-email placeholder member with the same name
      const placeholderMatches = await Member.find({
        _id: { $in: currentUser.members, $ne: existingMember._id },
        hasLoggedIn: { $ne: true },
        joinDate: null,
        $or: [{ email: "" }, { email: null }, { email: { $exists: false } }],
      });
      const matchingPlaceholder = placeholderMatches.find((ph) => {
        const cName = getCustomMapValue(currentUser?.memberCustomNames, ph._id.toString());
        const phEffective = capitalizeName(cName || ph.fullName || "").toLowerCase().trim();
        return phEffective && phEffective === formattedFullName.toLowerCase().trim();
      });

      if (matchingPlaceholder) {
        const merged = await mergePlaceholderIntoJoinedMember({
          placeholderMember: matchingPlaceholder,
          targetMember: existingMember,
          currentUser,
          fullName: formattedFullName,
          phoneNumber,
        });

        if (!isActiveJoinedUser) {
          existingMember.isUserDeleted = false;
          let invitedNow = false;
          const inviteDate = new Date();
          if (sendLink) {
            const { emailResult } = await deliverMemberInvite({
              member: existingMember,
              inviterId: currentUser._id,
              appUrl: getAppUrl(req),
              inviteDate,
            });
            if (emailResult.success) {
              invitedNow = true;
              currentUser.memberInviteDates.set(existingMember._id.toString(), inviteDate);
              await currentUser.save();
            }
          }
          await existingMember.save();
          merged.data.inviteSent = invitedNow;
          merged.data.lastInviteSentAt = invitedNow ? inviteDate : null;
          emitToUsers([req.user._id, existingMember._id], {
            type: "sync",
            actorUserId: req.user._id,
            scopes: ["members", "users", "to-receive", "to-pay", "dashboard", "notifications"],
          });
          return res.status(200).json({
            success: true,
            data: merged.data,
            alreadyRegistered: false,
            merged: true,
            message: invitedNow
              ? `Member '${formattedFullName}' linked with existing entries and invited.`
              : `Member '${formattedFullName}' linked with existing entries.`,
          });
        }

        emitToUsers([req.user._id, existingMember._id], {
          type: "sync",
          actorUserId: req.user._id,
          scopes: ["members", "users", "to-receive", "to-pay", "dashboard", "notifications"],
        });
        return res.status(200).json({
          success: true,
          data: merged.data,
          alreadyRegistered: true,
          merged: true,
          message: `Member '${formattedFullName}' is already registered and was linked with your existing entries.`,
        });
      }

      const mIdStr = existingMember._id.toString();
      if (!currentUser.memberCustomNames) currentUser.memberCustomNames = new Map();
      if (!currentUser.memberCustomPhoneNumbers) currentUser.memberCustomPhoneNumbers = new Map();
      if (!currentUser.memberInviteDates) currentUser.memberInviteDates = new Map();
      currentUser.members.push(existingMember._id);
      currentUser.memberCustomNames.set(mIdStr, formattedFullName);
      currentUser.memberCustomPhoneNumbers.set(mIdStr, phoneNumber ? phoneNumber.trim() : "");

      if (!isActiveJoinedUser) {
        existingMember.isUserDeleted = false;
        let invitedNow = false;
        const inviteDate = new Date();
        if (sendLink) {
          const { emailResult } = await deliverMemberInvite({
            member: existingMember,
            inviterId: currentUser._id,
            appUrl: getAppUrl(req),
            inviteDate,
          });
          if (emailResult.success) {
            invitedNow = true;
            currentUser.memberInviteDates.set(mIdStr, inviteDate);
          }
        } else {
          if (typeof currentUser.memberInviteDates.delete === "function") {
            currentUser.memberInviteDates.delete(mIdStr);
          } else {
            delete currentUser.memberInviteDates[mIdStr];
          }
        }
        await existingMember.save();
        await currentUser.save();

        const dataObj = existingMember.toObject ? existingMember.toObject() : { ...existingMember };
        dataObj.fullName = formattedFullName;
        dataObj.phoneNumber = phoneNumber ? phoneNumber.trim() : "";
        dataObj.inviteSent = invitedNow;
        dataObj.lastInviteSentAt = invitedNow ? inviteDate : null;

        emitToUsers([req.user._id, existingMember._id], {
          type: "sync",
          actorUserId: req.user._id,
          scopes: ["members", "users"],
        });

        return res.status(200).json({
          success: true,
          data: dataObj,
          alreadyRegistered: false,
          message: invitedNow ? "Member invited successfully." : "Member created successfully.",
        });
      }

      // 2. Member already active in app -> directly add to current user's members directory
      if (typeof currentUser.memberInviteDates.delete === "function") {
        currentUser.memberInviteDates.delete(mIdStr);
      } else {
        delete currentUser.memberInviteDates[mIdStr];
      }
      await currentUser.save();

      // Reciprocal link so both members can see and split with each other
      const existingDoc = await Member.findById(existingMember._id);
      if (existingDoc) {
        if (!existingDoc.members) existingDoc.members = [];
        if (!existingDoc.memberCustomNames) existingDoc.memberCustomNames = new Map();
        if (!existingDoc.memberCustomPhoneNumbers) existingDoc.memberCustomPhoneNumbers = new Map();
        const curIdStr = currentUser._id.toString();
        if (!existingDoc.members.some((id) => String(id) === curIdStr)) {
          existingDoc.members.push(currentUser._id);
        }
        const hasCustomName = typeof existingDoc.memberCustomNames.get === "function" ? existingDoc.memberCustomNames.has(curIdStr) : existingDoc.memberCustomNames[curIdStr] !== undefined;
        if (!hasCustomName) {
          existingDoc.memberCustomNames.set(curIdStr, currentUser.fullName);
        }
        const hasCustomPhone = typeof existingDoc.memberCustomPhoneNumbers.get === "function" ? existingDoc.memberCustomPhoneNumbers.has(curIdStr) : existingDoc.memberCustomPhoneNumbers[curIdStr] !== undefined;
        if (!hasCustomPhone) {
          existingDoc.memberCustomPhoneNumbers.set(curIdStr, currentUser.phoneNumber || "");
        }
        await existingDoc.save();
      }

      const dataObj = existingMember.toObject ? existingMember.toObject() : { ...existingMember };
      dataObj.fullName = formattedFullName;
      dataObj.phoneNumber = phoneNumber ? phoneNumber.trim() : "";
      dataObj.inviteSent = false;
      dataObj.lastInviteSentAt = null;

      emitToUsers([req.user._id, existingMember._id], {
        type: "sync",
        actorUserId: req.user._id,
        scopes: ["members", "users"],
      });

      return res.status(200).json({
        success: true,
        data: dataObj,
        alreadyRegistered: true,
        message: `Member '${formattedFullName}' is already registered and was added to your list.`,
      });
    }

    let cleanUsername = username ? username.trim() : cleanEmail.split("@")[0];
    if (cleanUsername) {
      const existingUsername = await Member.findOne({
        username: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
      });
      if (existingUsername) {
        cleanUsername = `${cleanUsername}${Math.floor(100 + Math.random() * 900)}`;
      }
    }

    // Generate random secure password satisfying password requirements (length >= 8, mixed characters)
    const temporaryPassword = password && password.trim().length >= 6 ? password.trim() : generateSecurePassword();

    const currentUser = await getOrSyncCurrentUser(req.user);
    let member = null;
    if (currentUser && Array.isArray(currentUser.members) && currentUser.members.length > 0) {
      const placeholderMatches = await Member.find({
        _id: { $in: currentUser.members },
        hasLoggedIn: { $ne: true },
        joinDate: null,
        $or: [{ email: "" }, { email: null }, { email: { $exists: false } }],
      });
      const matchingPlaceholder = placeholderMatches.find((ph) => {
        const cName = getCustomMapValue(currentUser?.memberCustomNames, ph._id.toString());
        const phEffective = capitalizeName(cName || ph.fullName || "").toLowerCase().trim();
        return phEffective && phEffective === formattedFullName.toLowerCase().trim();
      });
      if (matchingPlaceholder) {
        member = matchingPlaceholder;
        member.fullName = formattedFullName;
        member.email = cleanEmail;
        if (!member.username) member.username = cleanUsername;
        member.password = temporaryPassword;
        if (!member.invitedBy && req.user) member.invitedBy = req.user._id;
      }
    }

    if (!member) {
      member = new Member({
        fullName: formattedFullName,
        phoneNumber: "", // NEVER set phoneNumber on member document so their personal profile starts clean
        email: cleanEmail,
        username: cleanUsername,
        password: temporaryPassword, // pre-save hook in Member will hash it with bcrypt
        invitedBy: req.user ? req.user._id : null,
        createdBy: req.user ? req.user._id : null,
        joinDate: null,
        hasLoggedIn: false,
      });
    }

    // Check if invite link checkbox was checked
    if (sendLink) {
      await deliverMemberInvite({
        member,
        inviterId: req.user ? req.user._id : null,
        appUrl: getAppUrl(req),
        inviteDate: new Date(),
      });
    } else {
      member.inviteSent = false;
      member.lastInviteSentAt = null;
    }

    await member.save();

    // Automatically add newly created/invited member to current user's members directory
    if (currentUser) {
      if (!currentUser.members) currentUser.members = [];
      if (!currentUser.memberCustomNames) currentUser.memberCustomNames = new Map();
      if (!currentUser.memberCustomPhoneNumbers) currentUser.memberCustomPhoneNumbers = new Map();
      if (!currentUser.memberInviteDates) currentUser.memberInviteDates = new Map();
      const newIdStr = member._id.toString();
      if (!currentUser.members.some((id) => String(id) === newIdStr)) {
        currentUser.members.push(member._id);
      }
      currentUser.memberCustomNames.set(newIdStr, formattedFullName);
      currentUser.memberCustomPhoneNumbers.set(newIdStr, phoneNumber ? phoneNumber.trim() : "");
      if (sendLink && member.lastInviteSentAt) {
        currentUser.memberInviteDates.set(newIdStr, member.lastInviteSentAt);
      }
      await currentUser.save();
    }

    const retData = member.toObject ? member.toObject() : { ...member };
    retData.phoneNumber = phoneNumber ? phoneNumber.trim() : "";

    emitToAll({
      type: "sync",
      actorUserId: req.user?._id,
      scopes: ["members", "users"],
    });

    res.status(201).json({
      success: true,
      data: retData,
      message: "Member created successfully.",
      temporaryPassword,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Sync renamed member's display name across existing ToReceive and ToPay entries scoped strictly to currentUser
const syncCustomMemberNameToUserEntries = async ({ userId, memberId, oldNames = [], newName }) => {
  if (!userId || !memberId || !newName) return;
  const cleanNewName = capitalizeName(newName);
  if (!cleanNewName) return;

  const uniqueOldNames = Array.from(
    new Set(oldNames.map((n) => (n ? String(n).trim() : "")).filter(Boolean))
  );
  const nameConditions = uniqueOldNames.map((n) => {
    const escaped = n.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    return new RegExp(`^\\s*${escaped}\\s*$`, "i");
  });

  const baseMatch = [{ memberId }, { memberId: memberId.toString() }];
  const entryOr = [...baseMatch];
  const payOr = [...baseMatch];

  for (const regex of nameConditions) {
    entryOr.push({ memberId: null, fromReceive: { $regex: regex } });
    entryOr.push({ memberId: { $exists: false }, fromReceive: { $regex: regex } });
    payOr.push({ memberId: null, toPay: { $regex: regex } });
    payOr.push({ memberId: { $exists: false }, toPay: { $regex: regex } });
  }

  await Promise.all([
    Entry.updateMany({ userId, isMine: { $ne: true }, $or: entryOr }, { $set: { memberId, fromReceive: cleanNewName } }),
    ToPay.updateMany({ userId, isMine: { $ne: true }, $or: payOr }, { $set: { memberId, toPay: cleanNewName } }),
  ]);
};

// Merge an unjoined placeholder member into an already-joined MoneyFlow user account
const mergePlaceholderIntoJoinedMember = async ({ placeholderMember, targetMember, currentUser, fullName, phoneNumber }) => {
  const oldId = placeholderMember._id;
  const targetId = targetMember._id;
  const oldIdStr = oldId.toString();
  const targetIdStr = targetId.toString();

  // Migrate all transaction and notification references from placeholder to the joined account
  await Promise.all([
    Entry.updateMany({ memberId: oldId }, { $set: { memberId: targetId } }),
    Entry.updateMany({ userId: oldId }, { $set: { userId: targetId } }),
    ToPay.updateMany({ memberId: oldId }, { $set: { memberId: targetId } }),
    ToPay.updateMany({ userId: oldId }, { $set: { userId: targetId } }),
    Notification.updateMany({ userId: oldId }, { $set: { userId: targetId } }),
    Notification.updateMany({ creatorUserId: oldId }, { $set: { creatorUserId: targetId } }),
  ]);

  const formattedName = fullName && fullName.trim() ? capitalizeName(fullName) : capitalizeName(targetMember.fullName || "");
  const trimmedPhone = phoneNumber !== undefined ? (phoneNumber ? phoneNumber.trim() : "") : null;

  if (currentUser) {
    const oldPlaceholderCustomName = getCustomMapValue(currentUser.memberCustomNames, oldIdStr);
    await syncCustomMemberNameToUserEntries({
      userId: currentUser._id,
      memberId: targetId,
      oldNames: [placeholderMember.fullName, oldPlaceholderCustomName, targetMember.fullName],
      newName: formattedName,
    });
  }

  if (currentUser) {
    if (!currentUser.members) currentUser.members = [];
    if (!currentUser.memberCustomNames) currentUser.memberCustomNames = new Map();
    if (!currentUser.memberCustomPhoneNumbers) currentUser.memberCustomPhoneNumbers = new Map();
    if (!currentUser.memberInviteDates) currentUser.memberInviteDates = new Map();

    currentUser.members = currentUser.members.filter((id) => String(id) !== oldIdStr);
    if (!currentUser.members.some((id) => String(id) === targetIdStr)) {
      currentUser.members.push(targetId);
    }

    if (typeof currentUser.memberCustomNames.delete === "function") {
      currentUser.memberCustomNames.delete(oldIdStr);
      currentUser.memberCustomPhoneNumbers.delete(oldIdStr);
      currentUser.memberInviteDates.delete(oldIdStr);
      currentUser.memberInviteDates.delete(targetIdStr);
    } else {
      delete currentUser.memberCustomNames[oldIdStr];
      delete currentUser.memberCustomPhoneNumbers[oldIdStr];
      delete currentUser.memberInviteDates[oldIdStr];
      delete currentUser.memberInviteDates[targetIdStr];
    }

    currentUser.memberCustomNames.set(targetIdStr, formattedName);

    if (trimmedPhone !== null && trimmedPhone !== "") {
      currentUser.memberCustomPhoneNumbers.set(targetIdStr, trimmedPhone);
    } else {
      const hasTargetPhone = typeof currentUser.memberCustomPhoneNumbers.has === "function" ? currentUser.memberCustomPhoneNumbers.has(targetIdStr) : currentUser.memberCustomPhoneNumbers[targetIdStr] !== undefined;
      if (!hasTargetPhone) {
        currentUser.memberCustomPhoneNumbers.set(targetIdStr, targetMember.phoneNumber || "");
      }
    }

    await currentUser.save();
  }

  // Ensure reciprocal link on the joined user's directory and remove old placeholder ID
  if (!targetMember.members) targetMember.members = [];
  if (!targetMember.memberCustomNames) targetMember.memberCustomNames = new Map();
  if (!targetMember.memberCustomPhoneNumbers) targetMember.memberCustomPhoneNumbers = new Map();

  targetMember.members = targetMember.members.filter((id) => String(id) !== oldIdStr);
  if (currentUser) {
    const curIdStr = currentUser._id.toString();
    if (!targetMember.members.some((id) => String(id) === curIdStr)) {
      targetMember.members.push(currentUser._id);
    }
    const hasCustomName = typeof targetMember.memberCustomNames.has === "function" ? targetMember.memberCustomNames.has(curIdStr) : targetMember.memberCustomNames[curIdStr] !== undefined;
    if (!hasCustomName) {
      targetMember.memberCustomNames.set(curIdStr, capitalizeName(currentUser.fullName || ""));
    }
    const hasCustomPhone = typeof targetMember.memberCustomPhoneNumbers.has === "function" ? targetMember.memberCustomPhoneNumbers.has(curIdStr) : targetMember.memberCustomPhoneNumbers[curIdStr] !== undefined;
    if (!hasCustomPhone) {
      targetMember.memberCustomPhoneNumbers.set(curIdStr, currentUser.phoneNumber || "");
    }
  }
  await targetMember.save();

  // Remove orphaned placeholder reference from any other users' directories and delete placeholder record
  await Member.updateMany({ members: oldId }, { $pull: { members: oldId } });
  await Member.deleteOne({ _id: oldId });

  const returnData = targetMember.toObject ? targetMember.toObject() : { ...targetMember };
  returnData.fullName = formattedName;
  if (currentUser?.memberCustomPhoneNumbers) {
    const resolvedPhone = typeof currentUser.memberCustomPhoneNumbers.get === "function" ? currentUser.memberCustomPhoneNumbers.get(targetIdStr) : currentUser.memberCustomPhoneNumbers[targetIdStr];
    if (resolvedPhone !== undefined && resolvedPhone !== null) {
      returnData.phoneNumber = resolvedPhone;
    }
  }
  returnData.inviteSent = false;
  returnData.lastInviteSentAt = null;

  return {
    mergedFromId: oldIdStr,
    data: returnData,
  };
};

// @desc    Update member
// @route   PUT /api/members/:id
const updateMember = async (req, res) => {
  try {
    const { fullName, phoneNumber, email, username, password } = req.body;
    const member = await Member.findById(req.params.id);

    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found." });
    }

    const currentUser = await getOrSyncCurrentUser(req.user);
    const mIdStr = member._id.toString();
    const hasJoined = Boolean(member.hasLoggedIn || member.joinDate);

    // If editing an unjoined placeholder member and an email is provided, check if that email belongs to an existing joined account
    if (!hasJoined && email !== undefined) {
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail) {
        if (currentUser && cleanEmail === (currentUser.email || "").toLowerCase().trim()) {
          return res.status(400).json({
            success: false,
            message: "You cannot use your own email address.",
          });
        }

        const existingEmail = await Member.findOne({
          email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
          _id: { $ne: member._id },
        });

        if (existingEmail) {
          const isExistingJoined = Boolean(!existingEmail.isUserDeleted && (existingEmail.hasLoggedIn || existingEmail.joinDate));
          if (isExistingJoined) {
            const { mergedFromId, data: returnData } = await mergePlaceholderIntoJoinedMember({
              placeholderMember: member,
              targetMember: existingEmail,
              currentUser,
              fullName,
              phoneNumber,
            });
            emitToUsers([req.user._id, member._id, existingEmail._id], {
              type: "sync",
              actorUserId: req.user._id,
              scopes: ["members", "users", "to-receive", "to-pay", "dashboard", "notifications"],
            });
            return res.json({
              success: true,
              alreadyRegistered: true,
              mergedFromId,
              data: returnData,
              message: `'${returnData.fullName}' is already registered on MoneyFlow and has been added to your list.`,
            });
          }

          return res.status(400).json({
            success: false,
            message: "This email address already exists.",
          });
        }
      }
    }

    // Any change to fullName or phoneNumber from the members list is STRICTLY custom to the current user's contact book!
    // It must NEVER affect the target member's personal account profile (member.phoneNumber, member.fullName)
    // or other users' members list data!
    if (currentUser) {
      if (!currentUser.memberCustomNames) currentUser.memberCustomNames = new Map();
      if (!currentUser.memberCustomPhoneNumbers) currentUser.memberCustomPhoneNumbers = new Map();

      const previousCustomName = getCustomMapValue(currentUser.memberCustomNames, mIdStr);
      const nextCustomName = fullName !== undefined ? capitalizeName(fullName) : null;

      if (fullName !== undefined) {
        currentUser.memberCustomNames.set(mIdStr, nextCustomName);
      }
      if (phoneNumber !== undefined) {
        currentUser.memberCustomPhoneNumbers.set(mIdStr, phoneNumber ? phoneNumber.trim() : "");
      }
      await currentUser.save();

      if (nextCustomName) {
        await syncCustomMemberNameToUserEntries({
          userId: currentUser._id,
          memberId: member._id,
          oldNames: [previousCustomName, member.fullName],
          newName: nextCustomName,
        });
      }
    }

    // For unjoined placeholder contacts without an account yet, allow updating email/username/password
    if (!hasJoined) {
      if (email !== undefined) {
        const cleanEmail = email.trim().toLowerCase();
        if (cleanEmail && cleanEmail !== (member.email || "").toLowerCase()) {
          member.email = cleanEmail;
        } else if (!cleanEmail) {
          member.email = "";
        }
      }
      if (username !== undefined) member.username = username ? username.trim() : "";
      if (password !== undefined && password !== "") member.password = password;
      await member.save();
    }

    const returnData = member.toObject ? member.toObject() : { ...member };
    if (fullName !== undefined) {
      returnData.fullName = capitalizeName(fullName);
    } else {
      const cName = currentUser?.memberCustomNames ? (typeof currentUser.memberCustomNames.get === "function" ? currentUser.memberCustomNames.get(mIdStr) : currentUser.memberCustomNames[mIdStr]) : null;
      if (cName) returnData.fullName = capitalizeName(cName);
    }

    if (phoneNumber !== undefined) {
      returnData.phoneNumber = phoneNumber ? phoneNumber.trim() : "";
    } else {
      const cPhone = currentUser?.memberCustomPhoneNumbers ? (typeof currentUser.memberCustomPhoneNumbers.get === "function" ? currentUser.memberCustomPhoneNumbers.get(mIdStr) : currentUser.memberCustomPhoneNumbers[mIdStr]) : null;
      if (cPhone !== undefined && cPhone !== null) {
        returnData.phoneNumber = cPhone;
      }
    }

    emitToUsers([req.user._id, member._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["members", "users", "to-receive", "to-pay", "dashboard"],
    });

    return res.json({
      success: true,
      data: returnData,
      message: "Member updated successfully.",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getCustomMapValue = (mapOrObj, key) => {
  if (!mapOrObj) return null;
  return typeof mapOrObj.get === "function" ? mapOrObj.get(key) : mapOrObj[key];
};

const doesEntryMatchMember = (entry, memberIdStr, origNameLower, customNameLower) => {
  if (entry.memberId) {
    return String(entry.memberId) === memberIdStr;
  }
  const fn = (
    entry.fromReceive ||
    entry.toPay ||
    entry.payer ||
    entry.receiver ||
    entry.entryCreator ||
    entry.fromName ||
    entry.forFromName ||
    ""
  )
    .toLowerCase()
    .trim();
  return Boolean((origNameLower && fn === origNameLower) || (customNameLower && fn === customNameLower));
};

const buildMemberEntryNameConditions = (member, customName) => {
  const conditions = [{ memberId: member._id }, { memberId: member._id.toString() }];
  const legacyNameConditions = [];

  const pushRegexForName = (raw) => {
    if (!raw || !String(raw).trim()) return;
    const escaped = String(raw).trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const regex = new RegExp(`^\\s*${escaped}\\s*$`, "i");
    legacyNameConditions.push(
      { entryCreator: { $regex: regex } },
      { payer: { $regex: regex } },
      { toPay: { $regex: regex } },
      { receiver: { $regex: regex } },
      { fromReceive: { $regex: regex } },
      { fromName: { $regex: regex } },
      { forFromName: { $regex: regex } },
    );
  };

  pushRegexForName(member.fullName);
  pushRegexForName(customName);
  pushRegexForName(member.username);

  if (legacyNameConditions.length > 0) {
    conditions.push({
      $and: [
        { $or: [{ memberId: null }, { memberId: { $exists: false } }] },
        { $or: legacyNameConditions },
      ],
    });
  }
  return conditions;
};

const isUnsettledEntry = (entry) => (entry.paymentStatus || "Pending") === "Pending" && entry.type !== "Add Balance" && entry.type !== "Installment";

const isActiveInstallment = (entry) => entry && entry.type === "Installment" && !entry.isAutoSettled;

const computeMemberPendingBalances = (receiveEntries = [], payEntries = []) => {
  const rawReceive = receiveEntries.filter(isUnsettledEntry).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const receiveInstallments = receiveEntries.filter(isActiveInstallment).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const pendingReceiveAmount = Math.max(0, rawReceive - receiveInstallments);

  const rawPay = payEntries.filter(isUnsettledEntry).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const payInstallments = payEntries.filter(isActiveInstallment).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const pendingPayAmount = Math.max(0, rawPay - payInstallments);

  return {
    pendingReceiveAmount: Math.trunc(pendingReceiveAmount),
    pendingPayAmount: Math.trunc(pendingPayAmount),
  };
};

const UNSETTLED_ENTRY_FILTER = {
  type: { $nin: ["Add Balance", "Installment"] },
  $or: [{ paymentStatus: "Pending" }, { paymentStatus: { $exists: false } }, { paymentStatus: null }, { paymentStatus: "" }],
};

const ACTIVE_INSTALLMENT_FILTER = {
  type: "Installment",
  isAutoSettled: { $ne: true },
};

const buildUserScopedMemberEntryQuery = (reqUserId, currentUser, member) => {
  const customName = getCustomMapValue(currentUser?.memberCustomNames, member._id.toString());
  return {
    query: {
      userId: { $in: [reqUserId, reqUserId.toString()] },
      $or: buildMemberEntryNameConditions(member, customName),
    },
    customName,
  };
};

// Helper to auto-settle reciprocal entries between currentUser and member when pending receive and pending pay are equal
const autoSettleMemberEntriesIfBalanced = async (reqUserId, currentUser, member) => {
  if (!reqUserId || !member) return { settled: false, netAmount: 0, settledType: "Settled" };

  const memberDoc = member._id ? member : await Member.findById(member);
  if (!memberDoc) return { settled: false, netAmount: 0, settledType: "Settled" };

  const { query: entryQuery } = buildUserScopedMemberEntryQuery(reqUserId, currentUser, memberDoc);

  const [receiveEntries, payEntries, receiveInstallmentEntries, payInstallmentEntries] = await Promise.all([
    Entry.find({ $and: [entryQuery, UNSETTLED_ENTRY_FILTER] }),
    ToPay.find({ $and: [entryQuery, UNSETTLED_ENTRY_FILTER] }),
    Entry.find({ $and: [entryQuery, ACTIVE_INSTALLMENT_FILTER] }),
    ToPay.find({ $and: [entryQuery, ACTIVE_INSTALLMENT_FILTER] }),
  ]);

  const { pendingReceiveAmount: pendingReceive, pendingPayAmount: pendingPay } = computeMemberPendingBalances(
    [...receiveEntries, ...receiveInstallmentEntries],
    [...payEntries, ...payInstallmentEntries],
  );

  const isBalanced = pendingReceive > 0 && Math.abs(pendingReceive - pendingPay) < 0.01;

  if (isBalanced) {
    const settlementGroupId = new mongoose.Types.ObjectId().toString();
    const receiveIds = receiveEntries.map((e) => e._id);
    const payIds = payEntries.map((p) => p._id);
    const receiveInstallmentIds = receiveInstallmentEntries.map((e) => e._id);
    const payInstallmentIds = payInstallmentEntries.map((p) => p._id);

    // 1. Mark currentUser's entries: Entry -> Received, ToPay -> Paid, plus mark active Installments as auto-settled
    if (receiveIds.length > 0) {
      await Entry.updateMany({ _id: { $in: receiveIds } }, { $set: { paymentStatus: "Received", isAutoSettled: true, settlementGroupId } });
    }
    if (payIds.length > 0) {
      await ToPay.updateMany({ _id: { $in: payIds } }, { $set: { paymentStatus: "Paid", isAutoSettled: true, settlementGroupId } });
    }
    if (receiveInstallmentIds.length > 0) {
      await Entry.updateMany({ _id: { $in: receiveInstallmentIds } }, { $set: { isAutoSettled: true, settlementGroupId } });
    }
    if (payInstallmentIds.length > 0) {
      await ToPay.updateMany({ _id: { $in: payInstallmentIds } }, { $set: { isAutoSettled: true, settlementGroupId } });
    }

    // 2. Sync reciprocal splitGroupId mirrors across both accounts
    const receiveSplitGroupIds = [...receiveEntries, ...receiveInstallmentEntries].map((e) => e.splitGroupId).filter(Boolean);
    if (receiveSplitGroupIds.length > 0) {
      await ToPay.updateMany({ splitGroupId: { $in: receiveSplitGroupIds }, userId: { $ne: reqUserId } }, { $set: { paymentStatus: "Paid", status: "Paid", isAutoSettled: true, settlementGroupId } });
    }

    const paySplitGroupIds = [...payEntries, ...payInstallmentEntries].map((p) => p.splitGroupId).filter(Boolean);
    if (paySplitGroupIds.length > 0) {
      await Entry.updateMany({ splitGroupId: { $in: paySplitGroupIds }, userId: { $ne: reqUserId } }, { $set: { paymentStatus: "Received", status: "Received", isAutoSettled: true, settlementGroupId } });
    }

    // 3. Sync regular reciprocal entries where other member has a registered account (memberDoc._id)
    const currentUserName = (currentUser?.fullName || "").trim();

    // Reciprocal for receiveEntries -> other member's ToPay should be Paid
    for (const reg of receiveEntries.filter((e) => !e.splitGroupId && e.memberId)) {
      await ToPay.updateMany({ userId: reg.memberId, memberId: reqUserId, amount: reg.amount, date: reg.date }, { $set: { paymentStatus: "Paid", status: "Paid", isAutoSettled: true, settlementGroupId } });
    }
    // Direct pending ToPay in other member's account matching reqUserId
    await ToPay.updateMany({ userId: memberDoc._id, memberId: reqUserId, paymentStatus: "Pending" }, { $set: { paymentStatus: "Paid", status: "Paid", isAutoSettled: true, settlementGroupId } });
    if (currentUserName) {
      const escapedName = currentUserName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      await ToPay.updateMany(
        {
          userId: memberDoc._id,
          $or: [{ fromName: { $regex: new RegExp(`^\\s*${escapedName}\\s*$`, "i") } }, { forFromName: { $regex: new RegExp(`^\\s*${escapedName}\\s*$`, "i") } }],
          paymentStatus: "Pending",
        },
        { $set: { paymentStatus: "Paid", status: "Paid", isAutoSettled: true, settlementGroupId } },
      );
    }

    // Reciprocal for payEntries -> other member's Entry should be Received
    for (const reg of payEntries.filter((p) => !p.splitGroupId && p.memberId)) {
      await Entry.updateMany({ userId: reg.memberId, memberId: reqUserId, amount: reg.amount, date: reg.date }, { $set: { paymentStatus: "Received", status: "Received", isAutoSettled: true, settlementGroupId } });
    }
    // Direct pending Entry in other member's account matching reqUserId
    await Entry.updateMany({ userId: memberDoc._id, memberId: reqUserId, paymentStatus: "Pending" }, { $set: { paymentStatus: "Received", status: "Received", isAutoSettled: true, settlementGroupId } });
    if (currentUserName) {
      const escapedName = currentUserName.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
      await Entry.updateMany(
        {
          userId: memberDoc._id,
          $or: [{ fromName: { $regex: new RegExp(`^\\s*${escapedName}\\s*$`, "i") } }, { forFromName: { $regex: new RegExp(`^\\s*${escapedName}\\s*$`, "i") } }],
          paymentStatus: "Pending",
        },
        { $set: { paymentStatus: "Received", status: "Received", isAutoSettled: true, settlementGroupId } },
      );
    }

    emitToUsers([reqUserId, memberDoc._id], {
      type: "sync",
      actorUserId: reqUserId,
      scopes: ["to-receive", "to-pay", "dashboard", "members"],
    });

    return {
      settled: true,
      pendingReceive: 0,
      pendingPay: 0,
      netAmount: 0,
      settledType: "Settled",
      settlementGroupId,
      settledCount: receiveEntries.length + payEntries.length,
    };
  }

  const netDiff = pendingReceive - pendingPay;
  const netAmount = Math.trunc(Math.abs(netDiff));
  return {
    settled: false,
    pendingReceive: Math.trunc(pendingReceive),
    pendingPay: Math.trunc(pendingPay),
    netAmount,
    settledType: netDiff > 0 ? "Final Receive" : netDiff < 0 ? "Final Pay" : "Settled",
  };
};

// @desc    Get summary of member's unsettled entries before deletion
// @route   GET /api/members/:id/entries-summary
const getMemberEntriesSummary = async (req, res) => {
  try {
    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found." });
    }

    const currentUser = await getOrSyncCurrentUser(req.user);

    // 1. Auto-settle if pending receive and pending pay are equal
    await autoSettleMemberEntriesIfBalanced(req.user._id, currentUser, member);

    const { query: entryQuery, customName } = buildUserScopedMemberEntryQuery(req.user._id, currentUser, member);

    const [receiveEntries, toPayEntries] = await Promise.all([Entry.find(entryQuery).sort({ date: -1, time: -1, createdAt: -1 }), ToPay.find(entryQuery).sort({ date: -1, time: -1, createdAt: -1 })]);

    const taggedReceive = receiveEntries.map((e) => ({
      ...(e.toObject ? e.toObject() : e),
      direction: "To Receive",
      directionType: "receive",
    }));
    const taggedPay = toPayEntries.map((p) => ({
      ...(p.toObject ? p.toObject() : p),
      direction: "To Pay",
      directionType: "pay",
    }));

    const allEntries = [...taggedReceive, ...taggedPay].sort(compareEntriesLatestFirst);
    const unsettledEntries = allEntries.filter(isUnsettledEntry);

    const { pendingReceiveAmount: pendingReceive, pendingPayAmount: pendingPay } = computeMemberPendingBalances(receiveEntries, toPayEntries);

    const netDiff = pendingReceive - pendingPay;
    const netUnsettledAmount = Math.trunc(Math.abs(netDiff));
    const settledType = netDiff > 0 ? "Final Receive" : netDiff < 0 ? "Final Pay" : "Settled";
    const hasUnsettled = netUnsettledAmount > 0;

    res.json({
      success: true,
      data: {
        member: {
          _id: member._id,
          fullName: customName || member.fullName,
          email: member.email,
        },
        hasEntries: hasUnsettled,
        entryCount: hasUnsettled ? unsettledEntries.length : 0,
        settledEntriesCount: allEntries.length - unsettledEntries.length,
        totalAmount: netUnsettledAmount,
        netUnsettledAmount,
        settledType,
        pendingReceiveAmount: Math.trunc(pendingReceive),
        pendingPayAmount: Math.trunc(pendingPay),
        entries: hasUnsettled ? unsettledEntries.slice(0, 10) : [],
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get summary of multiple members' unsettled entries before bulk deletion
// @route   POST /api/members/bulk-entries-summary
const getBulkMembersEntriesSummary = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No members selected." });
    }

    const members = await Member.find({ _id: { $in: ids } });
    if (members.length === 0) {
      return res.json({
        success: true,
        data: {
          memberCount: 0,
          hasEntries: false,
          entryCount: 0,
          totalAmount: 0,
          memberSummary: [],
        },
      });
    }

    const currentUser = await getOrSyncCurrentUser(req.user);

    // 1. Auto-settle any balanced members
    await Promise.all(members.map((m) => autoSettleMemberEntriesIfBalanced(req.user._id, currentUser, m)));

    const allQueryConditions = members.flatMap((m) => {
      const cName = getCustomMapValue(currentUser?.memberCustomNames, m._id.toString());
      return buildMemberEntryNameConditions(m, cName);
    });

    const entryQuery = {
      userId: { $in: [req.user._id, req.user._id.toString()] },
      $or: allQueryConditions,
    };

    const [receiveEntries, toPayEntries] = await Promise.all([Entry.find(entryQuery), ToPay.find(entryQuery)]);

    const unsettledReceive = receiveEntries.filter(isUnsettledEntry);
    const unsettledPay = toPayEntries.filter(isUnsettledEntry);

    const memberSummary = members.map((m) => {
      const mIdStr = m._id.toString();
      const mOrigName = (m.fullName || "").toLowerCase().trim();
      const cName = getCustomMapValue(currentUser?.memberCustomNames, mIdStr);
      const mCustName = (cName || "").toLowerCase().trim();
      const mUser = (m.username || "").toLowerCase().trim();

      const isMatch = (e) => doesEntryMatchMember(e, mIdStr, mOrigName, mCustName);

      const mRecAll = receiveEntries.filter(isMatch);
      const mPayAll = toPayEntries.filter(isMatch);
      const mRec = unsettledReceive.filter(isMatch);
      const mPay = unsettledPay.filter(isMatch);

      const { pendingReceiveAmount: recAmt, pendingPayAmount: payAmt } = computeMemberPendingBalances(mRecAll, mPayAll);
      const netDiff = recAmt - payAmt;
      const netAmount = Math.trunc(Math.abs(netDiff));
      const settledType = netDiff > 0 ? "Final Receive" : netDiff < 0 ? "Final Pay" : "Settled";
      const isUnsettled = netAmount > 0;

      return {
        _id: m._id,
        fullName: cName || m.fullName,
        count: isUnsettled ? mRec.length + mPay.length : 0,
        totalAmount: netAmount,
        settledType,
        isUnsettled,
      };
    });

    const unsettledMembers = memberSummary.filter((m) => m.isUnsettled);
    const totalUnsettledAmount = unsettledMembers.reduce((acc, m) => acc + m.totalAmount, 0);
    const totalUnsettledEntries = unsettledMembers.reduce((acc, m) => acc + m.count, 0);

    res.json({
      success: true,
      data: {
        memberCount: members.length,
        hasEntries: unsettledMembers.length > 0,
        entryCount: totalUnsettledEntries,
        totalAmount: totalUnsettledAmount,
        memberSummary,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Helper to remove member IDs and custom directory metadata from currentUser
const removeMembersFromDirectory = async (currentUser, memberIds) => {
  if (!currentUser || !memberIds || memberIds.length === 0) return;
  const idSet = new Set(memberIds.map((id) => String(id)));

  if (currentUser.members) {
    currentUser.members = currentUser.members.filter((id) => !idSet.has(String(id)));
  }
  idSet.forEach((idStr) => {
    if (currentUser.memberCustomNames && typeof currentUser.memberCustomNames.delete === "function") {
      currentUser.memberCustomNames.delete(idStr);
    }
    if (currentUser.memberCustomPhoneNumbers && typeof currentUser.memberCustomPhoneNumbers.delete === "function") {
      currentUser.memberCustomPhoneNumbers.delete(idStr);
    }
    if (currentUser.memberInviteDates && typeof currentUser.memberInviteDates.delete === "function") {
      currentUser.memberInviteDates.delete(idStr);
    }
  });
  await currentUser.save();
};

// @desc    Delete single member (blocked if member has net unsettled balance > 0)
// @route   DELETE /api/members/:id
const deleteMember = async (req, res) => {
  try {
    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found." });
    }

    // 1. Never delete the current logged-in account
    const currentUserId = req.user ? String(req.user._id) : null;
    const currentUserEmail = req.user && req.user.email ? req.user.email.toLowerCase().trim() : null;

    const isCurrentLoggedIn = (currentUserId && String(member._id) === currentUserId) || (currentUserEmail && member.email && member.email.toLowerCase().trim() === currentUserEmail);

    if (isCurrentLoggedIn) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your logged-in account.",
      });
    }

    const currentUser = await getOrSyncCurrentUser(req.user);

    // 2. Auto-settle if balanced (pending receive === pending pay)
    const settleResult = await autoSettleMemberEntriesIfBalanced(req.user._id, currentUser, member);

    // 3. Block deletion only if member still has an unsettled balance (netAmount > 0)
    if (settleResult.netAmount > 0) {
      const customName = getCustomMapValue(currentUser?.memberCustomNames, member._id.toString());
      return res.status(400).json({
        success: false,
        hasEntries: true,
        message: `Cannot delete member '${customName || member.fullName}' because they have an unsettled balance of ₹ ${settleResult.netAmount} (${settleResult.settledType}). Please settle or delete their pending entries first.`,
      });
    }

    // Only remove from this specific user's members directory
    await removeMembersFromDirectory(currentUser, [member._id]);

    const customName = getCustomMapValue(currentUser?.memberCustomNames, member._id.toString());
    emitToUsers([req.user._id, member._id], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["members", "users", "to-receive", "to-pay", "dashboard"],
    });
    res.json({
      success: true,
      message: `Member '${customName || member.fullName}' deleted successfully.`,
      deletedMemberName: customName || member.fullName,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk delete members (blocked if any selected member has net unsettled balance > 0)
// @route   POST /api/members/bulk-delete
const bulkDeleteMembers = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No members selected." });
    }

    const currentUserId = req.user ? String(req.user._id) : null;
    const validIds = ids.filter((id) => String(id) !== currentUserId);

    const members = await Member.find({ _id: { $in: validIds } });
    const currentUser = await getOrSyncCurrentUser(req.user);

    // Check which members have unsettled balance after auto-settling balanced entries
    const membersWithEntries = [];
    const safeToDeleteIds = [];

    for (const m of members) {
      const settleResult = await autoSettleMemberEntriesIfBalanced(req.user._id, currentUser, m);
      const custName = getCustomMapValue(currentUser?.memberCustomNames, m._id.toString());

      if (settleResult.netAmount > 0) {
        membersWithEntries.push({
          name: custName || m.fullName,
          netAmount: settleResult.netAmount,
          settledType: settleResult.settledType,
        });
      } else {
        safeToDeleteIds.push(String(m._id));
      }
    }

    if (membersWithEntries.length > 0) {
      const namesList = membersWithEntries.map((m) => `${m.name} (${m.settledType}: ₹ ${m.netAmount})`).join(", ");
      return res.status(400).json({
        success: false,
        hasEntries: true,
        membersWithEntries,
        message: `Cannot delete member(s) with unsettled balances: ${namesList}. Please settle or delete their pending entries first.`,
      });
    }

    if (safeToDeleteIds.length === 0) {
      return res.status(400).json({ success: false, message: "No eligible members to delete." });
    }

    await removeMembersFromDirectory(currentUser, safeToDeleteIds);

    emitToUsers([req.user._id, ...safeToDeleteIds], {
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["members", "users", "to-receive", "to-pay", "dashboard"],
    });

    res.json({
      success: true,
      message: `${safeToDeleteIds.length} member(s) deleted successfully.`,
      deletedMembersCount: safeToDeleteIds.length,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Send invite email to a single member
// @route   POST /api/members/:id/invite
const sendInviteToMember = async (req, res) => {
  try {
    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found." });
    }

    if (!member.email || !member.email.trim()) {
      return res.status(400).json({
        success: false,
        message: `${member.fullName} does not have an email address.`,
      });
    }

    // Do not send invite if member has already joined the app
    if (member.hasLoggedIn || member.joinDate) {
      return res.status(400).json({
        success: false,
        message: `${member.fullName} has already joined the app.`,
      });
    }

    const inviteDate = new Date();
    const { emailResult } = await deliverMemberInvite({
      member,
      inviterId: req.user._id,
      appUrl: getAppUrl(req),
      inviteDate,
    });

    if (!emailResult.success) {
      return res.status(500).json({ success: false, message: `Email failed: ${emailResult.error}` });
    }

    await member.save();

    const currentUser = await getOrSyncCurrentUser(req.user);
    if (currentUser) {
      if (!currentUser.memberInviteDates) currentUser.memberInviteDates = new Map();
      currentUser.memberInviteDates.set(member._id.toString(), inviteDate);
      await currentUser.save();
    }

    emitToAll({
      type: "sync",
      actorUserId: req.user._id,
      scopes: ["members", "users"],
    });

    res.json({ success: true, message: `Invite sent to ${member.email}.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk send invite link to multiple members
// @route   POST /api/members/bulk-invite
const bulkInviteMembers = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: "No members selected." });
    }

    const members = await Member.find({ _id: { $in: ids } });
    const appUrl = getAppUrl(req);
    const missingEmailMembers = members.filter((m) => !m.email || !m.email.trim()).map((m) => m.fullName);
    const alreadyJoinedMembers = members.filter((m) => m.hasLoggedIn || m.joinDate).map((m) => m.fullName);
    const validMembers = members.filter((m) => m.email && m.email.trim() && !m.hasLoggedIn && !m.joinDate);

    if (validMembers.length === 0) {
      if (alreadyJoinedMembers.length > 0 && missingEmailMembers.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Selected member(s) have already joined the app.",
          sentCount: 0,
          failedCount: 0,
          alreadyJoinedMembers,
        });
      }
      return res.status(400).json({
        success: false,
        message: "Selected members do not have an email address or have already joined.",
        sentCount: 0,
        failedCount: 0,
        missingEmailMembers,
        alreadyJoinedMembers,
      });
    }

    // Send emails in parallel with concurrency control
    const inviteDate = new Date();
    const currentUser = await getOrSyncCurrentUser(req.user);
    if (currentUser && !currentUser.memberInviteDates) {
      currentUser.memberInviteDates = new Map();
    }

    const results = await Promise.allSettled(
      validMembers.map(async (member) => {
        const { emailResult } = await deliverMemberInvite({
          member,
          inviterId: req.user._id,
          appUrl,
          inviteDate,
        });

        if (emailResult.success) {
          await member.save();
          if (currentUser) {
            currentUser.memberInviteDates.set(member._id.toString(), inviteDate);
          }
          return { success: true, email: member.email };
        } else {
          throw new Error(emailResult.error || "Failed to deliver email");
        }
      }),
    );

    if (currentUser) {
      await currentUser.save();
    }

    let sentCount = 0;
    let failedCount = 0;
    const errors = [];

    results.forEach((r) => {
      if (r.status === "fulfilled") {
        sentCount++;
      } else {
        failedCount++;
        if (r.reason && r.reason.message && !errors.includes(r.reason.message)) {
          errors.push(r.reason.message);
        }
      }
    });

    const hasMissing = missingEmailMembers.length > 0;
    let message = `Invites sent: ${sentCount}`;
    if (hasMissing) {
      message += `. ${missingEmailMembers.length} member(s) skipped (no email: ${missingEmailMembers.join(", ")})`;
    }
    if (failedCount > 0) {
      message += `. Failed: ${failedCount}`;
      if (errors.length > 0) {
        message += ` — ${errors[0]}`;
      }
    }

    if (sentCount > 0) {
      emitToAll({
        type: "sync",
        actorUserId: req.user._id,
        scopes: ["members", "users"],
      });
    }

    res.json({
      success: sentCount > 0,
      message,
      sentCount,
      failedCount,
      missingEmailMembers,
      errorDetail: errors[0] || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Check if an email already belongs to a registered member
// @route   GET /api/members/check-email
const checkMemberEmail = async (req, res) => {
  try {
    const { email } = req.query;
    if (!email || !email.trim()) {
      return res.json({ success: true, exists: false });
    }

    const cleanEmail = email.trim().toLowerCase();
    const currentUserId = req.user ? req.user._id : null;

    if (req.user && req.user.email && req.user.email.toLowerCase().trim() === cleanEmail) {
      return res.json({
        success: true,
        exists: true,
        isOwnEmail: true,
        message: "You cannot add your own email address.",
      });
    }

    const existingMember = await Member.findOne({
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    });

    if (!existingMember) {
      return res.json({ success: true, exists: false });
    }

    let isAlreadyInDirectory = false;
    if (currentUserId) {
      const currentUser = await getOrSyncCurrentUser(req.user);
      if (currentUser && currentUser.members) {
        isAlreadyInDirectory = currentUser.members.some((mId) => String(mId) === String(existingMember._id));
      }
    }

    const isActiveJoinedUser = Boolean(!existingMember.isUserDeleted && (existingMember.hasLoggedIn || existingMember.joinDate));

    if (!isAlreadyInDirectory && !isActiveJoinedUser) {
      return res.json({ success: true, exists: false });
    }

    return res.json({
      success: true,
      exists: true,
      isAlreadyInDirectory,
      member: {
        _id: existingMember._id,
        fullName: existingMember.fullName,
        phoneNumber: existingMember.phoneNumber || "",
        username: existingMember.username || "",
        email: existingMember.email,
        hasLoggedIn: isActiveJoinedUser,
      },
      message: isAlreadyInDirectory ? "This member is already in your members list." : "This member is already registered on MoneyFlow.",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get detailed entries and stats for a specific member
// @route   GET /api/members/:id/entries
const getMemberEntriesDetail = async (req, res) => {
  try {
    const currentUserId = req.user ? req.user._id : null;
    if (!currentUserId) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found." });
    }

    const currentUser = await getOrSyncCurrentUser(req.user);
    const mIdStr = member._id.toString();
    const customNames = currentUser && currentUser.memberCustomNames ? currentUser.memberCustomNames : null;
    const customPhones = currentUser && currentUser.memberCustomPhoneNumbers ? currentUser.memberCustomPhoneNumbers : null;
    let customName = null;
    if (customNames) {
      customName = typeof customNames.get === "function" ? customNames.get(mIdStr) : customNames[mIdStr];
    }
    const displayName = customName ? capitalizeName(customName) : capitalizeName(member.fullName);

    let customPhone = null;
    if (customPhones) {
      customPhone = typeof customPhones.get === "function" ? customPhones.get(mIdStr) : customPhones[mIdStr];
    }
    const displayPhone = customPhone !== undefined && customPhone !== null ? customPhone : member.phoneNumber || "";

    const mOrigName = (member.fullName || "").toLowerCase().trim();
    const mCustName = (customName || "").toLowerCase().trim();

    const isMatch = (e) => doesEntryMatchMember(e, mIdStr, mOrigName, mCustName);

    const [rawReceive, rawPay] = await Promise.all([Entry.find({ userId: currentUserId }).sort({ date: -1, time: -1, createdAt: -1 }).lean(), ToPay.find({ userId: currentUserId }).sort({ date: -1, time: -1, createdAt: -1 }).lean()]);

    const mReceive = rawReceive.filter(isMatch);
    const mPay = rawPay.filter(isMatch);

    let { pendingReceiveAmount, pendingPayAmount } = computeMemberPendingBalances(mReceive, mPay);

    if (pendingReceiveAmount > 0 && Math.abs(pendingReceiveAmount - pendingPayAmount) < 0.01) {
      const settleResult = await autoSettleMemberEntriesIfBalanced(currentUserId, currentUser, member);
      pendingReceiveAmount = 0;
      pendingPayAmount = 0;
      const settlementGroupId = settleResult?.settlementGroupId || null;
      mReceive.forEach((e) => {
        if ((e.paymentStatus || "Pending") === "Pending" && e.type !== "Add Balance" && e.type !== "Installment") {
          e.paymentStatus = "Received";
          e.status = "Received";
          e.isAutoSettled = true;
          e.settlementGroupId = settlementGroupId;
        } else if (e.type === "Installment" && !e.isAutoSettled) {
          e.isAutoSettled = true;
          e.settlementGroupId = settlementGroupId;
        }
      });
      mPay.forEach((p) => {
        if ((p.paymentStatus || "Pending") === "Pending" && p.type !== "Add Balance" && p.type !== "Installment") {
          p.paymentStatus = "Paid";
          p.status = "Paid";
          p.isAutoSettled = true;
          p.settlementGroupId = settlementGroupId;
        } else if (p.type === "Installment" && !p.isAutoSettled) {
          p.isAutoSettled = true;
          p.settlementGroupId = settlementGroupId;
        }
      });
    }

    const receiveMapped = mReceive.map((e) => {
      const isMine = !e.creatorUserId || String(e.creatorUserId) === String(currentUserId);
      return {
        _id: e._id,
        direction: "To Receive",
        directionType: "receive",
        type: e.type || (["Expense", "Loan", "Split"].includes(e.status) ? e.status : "Expense"),
        amount: Math.trunc(e.amount || 0),
        date: e.date,
        time: e.time,
        paymentStatus: e.paymentStatus || "Pending",
        status: e.status,
        isSplit: Boolean(e.isSplit),
        splitGroupId: e.splitGroupId,
        originalTotalAmount: e.originalTotalAmount,
        creatorUserId: e.creatorUserId,
        creatorName: isMine ? "You" : displayName,
        isMine,
        canEdit: isMine,
        isAutoSettled: Boolean(e.isAutoSettled),
        entryCreator: e.entryCreator || (isMine ? currentUser?.fullName || "You" : displayName),
        receiver: e.receiver || (isMine ? currentUser?.fullName || "You" : displayName),
        fromReceive: e.fromReceive || e.fromName || e.forFromName,
        fromName: e.fromReceive || e.fromName || e.forFromName,
        forName: e.entryCreator || e.forName || (isMine ? currentUser?.fullName || "You" : displayName),
        forFromName: e.fromReceive || e.fromName || e.forFromName,
        description: e.description || "",
        createdAt: e.createdAt,
      };
    });

    const payMapped = mPay.map((p) => {
      const isMine = !p.creatorUserId || String(p.creatorUserId) === String(currentUserId);
      return {
        _id: p._id,
        direction: "To Pay",
        directionType: "pay",
        type: p.type || (["Expense", "Loan", "Split"].includes(p.status) ? p.status : "Expense"),
        amount: Math.trunc(p.amount || 0),
        date: p.date,
        time: p.time,
        paymentStatus: p.paymentStatus || "Pending",
        status: p.status,
        isSplit: Boolean(p.isSplit),
        splitGroupId: p.splitGroupId,
        originalTotalAmount: p.originalTotalAmount,
        creatorUserId: p.creatorUserId,
        creatorName: isMine ? "You" : displayName,
        isMine,
        canEdit: isMine,
        isAutoSettled: Boolean(p.isAutoSettled),
        entryCreator: p.entryCreator || (isMine ? currentUser?.fullName || "You" : displayName),
        payer: p.payer || (isMine ? currentUser?.fullName || "You" : displayName),
        toPay: p.toPay || p.forName || p.fromName || p.forFromName,
        fromName: p.fromName || p.entryCreator || p.forFromName,
        forName: p.toPay || p.forName || (isMine ? currentUser?.fullName || "You" : displayName),
        forFromName: p.fromName || p.forFromName || p.entryCreator,
        description: p.description || "",
        createdAt: p.createdAt,
      };
    });

    const combinedEntries = [...receiveMapped, ...payMapped].sort(compareEntriesLatestFirst);

    // Determine invite status
    const inviteDates = currentUser && currentUser.memberInviteDates ? currentUser.memberInviteDates : null;
    let callerInviteDate = null;
    if (inviteDates) {
      callerInviteDate = typeof inviteDates.get === "function" ? inviteDates.get(mIdStr) : inviteDates[mIdStr];
    }
    const hasJoined = Boolean(member.hasLoggedIn || member.joinDate);

    res.json({
      success: true,
      data: {
        member: {
          _id: member._id,
          fullName: displayName,
          rawFullName: member.fullName,
          email: member.email,
          phoneNumber: displayPhone,
          username: member.username || "",
          avatarColor: member.avatarColor || "#1976d2",
          joinDate: member.joinDate || null,
          lastInviteSentAt: callerInviteDate || null,
          inviteSent: Boolean(callerInviteDate),
          hasJoined,
          role: member.role || "Member",
        },
        stats: {
          pendingReceiveAmount: Math.trunc(pendingReceiveAmount),
          pendingPayAmount: Math.trunc(pendingPayAmount),
          netBalance: Math.trunc(pendingReceiveAmount - pendingPayAmount),
          totalEntries: combinedEntries.length,
          receiveEntriesCount: receiveMapped.length,
          payEntriesCount: payMapped.length,
        },
        entries: combinedEntries,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getMembers,
  getMemberEntriesDetail,
  getMemberEntriesSummary,
  getBulkMembersEntriesSummary,
  createMember,
  updateMember,
  deleteMember,
  bulkDeleteMembers,
  sendInviteToMember,
  bulkInviteMembers,
  checkMemberEmail,
  autoSettleMemberEntriesIfBalanced,
  mergePlaceholderIntoJoinedMember,
};
