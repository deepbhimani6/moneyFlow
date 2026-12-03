const Member = require('../models/Member');
const Entry = require('../models/Entry');
const ToPay = require('../models/ToPay');
const ForSelf = require('../models/ForSelf');
const { sendInviteEmail } = require('../utils/email');
const { capitalizeName } = require('../utils/formatters');
const { mergePlaceholderIntoJoinedMember } = require('./memberController');
const crypto = require('crypto');
const { emitToUsers, emitToAll } = require('../utils/realtimeHub');

// Generate secure random password
const generateSecurePassword = (length = 10) => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*';
  let pwd = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
    special[crypto.randomInt(0, special.length)],
  ];
  const allChars = upper + lower + digits + special;
  for (let i = pwd.length; i < length; i++) {
    pwd.push(allChars[crypto.randomInt(0, allChars.length)]);
  }
  return pwd.sort(() => Math.random() - 0.5).join('');
};

const getAppUrl = (req) => {
  const origin = req ? (typeof req.get === 'function' ? req.get('origin') : (req.headers && req.headers.origin)) : null;
  if (origin) {
    return origin.replace(/\/+$/, '');
  }
  if (
    process.env.APP_URL &&
    !process.env.APP_URL.includes('moneyflow.onrender.com') &&
    !process.env.APP_URL.includes('localhost')
  ) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  return process.env.APP_URL || 'https://moneyflow-5a2a.onrender.com';
};

// @desc    Get all registered users in the app (Admin only)
// @route   GET /api/users
const getUsers = async (req, res) => {
  try {
    const { search } = req.query;
    const currentUserId = req.user ? req.user._id : null;

    const andConditions = [
      { _id: { $ne: currentUserId } },
      { isUserDeleted: { $ne: true } },
    ];

    if (search && search.trim()) {
      andConditions.push({
        $or: [
          { fullName: { $regex: search.trim(), $options: 'i' } },
          { email: { $regex: search.trim(), $options: 'i' } },
          { phoneNumber: { $regex: search.trim(), $options: 'i' } },
          { username: { $regex: search.trim(), $options: 'i' } },
        ],
      });
    }

    const users = await Member.find({ $and: andConditions }).sort({ createdAt: -1 });

    // Auto-heal capitalization
    for (const u of users) {
      if (u.fullName) {
        const capitalized = capitalizeName(u.fullName);
        if (u.fullName !== capitalized) {
          u.fullName = capitalized;
          Member.updateOne({ _id: u._id }, { $set: { fullName: capitalized } }).exec();
        }
      }
    }

    res.json({ success: true, count: users.length, data: users });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create new user & optionally send invite link (Admin only)
// @route   POST /api/users
const createUser = async (req, res) => {
  try {
    const { fullName, phoneNumber, email, username, password, sendLink } = req.body;

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ success: false, message: 'Full name is required.' });
    }

    const cleanEmail = email ? email.trim().toLowerCase() : '';
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    const existingUser = await Member.findOne({
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'This email address already exists.',
      });
    }

    let cleanUsername = username ? username.trim() : cleanEmail.split('@')[0];
    if (cleanUsername) {
      const existingUsername = await Member.findOne({
        username: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      });
      if (existingUsername) {
        cleanUsername = `${cleanUsername}${Math.floor(100 + Math.random() * 900)}`;
      }
    }

    const temporaryPassword = (password && password.trim().length >= 6)
      ? password.trim()
      : generateSecurePassword();

    const newUser = new Member({
      fullName: capitalizeName(fullName),
      phoneNumber: '', // Keep clean for user's own profile upon registration
      email: cleanEmail,
      username: cleanUsername,
      password: temporaryPassword,
      invitedBy: req.user ? req.user._id : null,
      createdBy: req.user ? req.user._id : null,
      joinDate: null,
      hasLoggedIn: false,
    });

    if (sendLink) {
      const appUrl = getAppUrl(req);
      const inviteLink = `${appUrl}/login?from=mail&invited=true${newUser.email ? `&email=${encodeURIComponent(newUser.email)}` : ''}`;
      const emailResult = await sendInviteEmail({
        toEmail: newUser.email,
        fullName: newUser.fullName,
        username: newUser.username,
        temporaryPassword: temporaryPassword,
        inviteLink,
      });

      if (emailResult.success) {
        newUser.inviteSent = true;
        newUser.lastInviteSentAt = new Date();
      }
    } else {
      newUser.inviteSent = false;
      newUser.lastInviteSentAt = null;
    }

    await newUser.save();

    // Auto-link to admin's directory with custom contact snapshot
    if (req.user && req.user._id) {
      const adminUser = await Member.findById(req.user._id);
      if (adminUser) {
        if (!adminUser.members) adminUser.members = [];
        if (!adminUser.memberCustomNames) adminUser.memberCustomNames = new Map();
        if (!adminUser.memberCustomPhoneNumbers) adminUser.memberCustomPhoneNumbers = new Map();
        const newIdStr = newUser._id.toString();
        if (!adminUser.members.some((id) => String(id) === newIdStr)) {
          adminUser.members.push(newUser._id);
        }
        adminUser.memberCustomNames.set(newIdStr, capitalizeName(fullName));
        adminUser.memberCustomPhoneNumbers.set(newIdStr, phoneNumber ? phoneNumber.trim() : '');
        await adminUser.save();
      }
    }

    emitToAll({
      type: 'sync',
      actorUserId: req.user?._id,
      scopes: ['users', 'members'],
    });

    res.status(201).json({
      success: true,
      data: newUser,
      message: 'User created successfully.',
      temporaryPassword,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Update user details (Admin only)
// @route   PUT /api/users/:id
const updateUser = async (req, res) => {
  try {
    const { fullName, phoneNumber, email, username } = req.body;
    const user = await Member.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const hasJoined = Boolean(user.hasLoggedIn || user.joinDate);
    if (hasJoined) {
      return res.status(403).json({
        success: false,
        message: 'Joined users can only update their profile from their own account.',
      });
    }

    const adminUser = req.user && req.user._id ? await Member.findById(req.user._id) : null;

    if (email !== undefined) {
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail) {
        if (adminUser && cleanEmail === (adminUser.email || '').toLowerCase().trim()) {
          return res.status(400).json({
            success: false,
            message: 'You cannot use your own email address.',
          });
        }

        const existingEmail = await Member.findOne({
          email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          _id: { $ne: user._id },
        });

        if (existingEmail) {
          const isExistingJoined = Boolean(!existingEmail.isUserDeleted && (existingEmail.hasLoggedIn || existingEmail.joinDate));
          if (isExistingJoined) {
            const { mergedFromId, data: returnData } = await mergePlaceholderIntoJoinedMember({
              placeholderMember: user,
              targetMember: existingEmail,
              currentUser: adminUser,
              fullName,
              phoneNumber,
            });
            emitToAll({
              type: 'sync',
              actorUserId: req.user?._id,
              scopes: ['users', 'members', 'to-receive', 'to-pay', 'dashboard', 'notifications'],
            });
            return res.json({
              success: true,
              alreadyRegistered: true,
              mergedFromId,
              data: returnData,
              message: `'${returnData.fullName}' is already registered on MoneyFlow and has been linked.`,
            });
          }

          return res.status(400).json({
            success: false,
            message: 'This email address already exists.',
          });
        }
      }
    }

    const uIdStr = user._id.toString();

    // If caller is logged in, preserve custom name and phone in caller's contact directory
    if (adminUser) {
      if (!adminUser.memberCustomNames) adminUser.memberCustomNames = new Map();
      if (!adminUser.memberCustomPhoneNumbers) adminUser.memberCustomPhoneNumbers = new Map();
      if (fullName !== undefined) {
        adminUser.memberCustomNames.set(uIdStr, capitalizeName(fullName));
      }
      if (phoneNumber !== undefined) {
        adminUser.memberCustomPhoneNumbers.set(uIdStr, phoneNumber ? phoneNumber.trim() : '');
      }
      await adminUser.save();
    }

    if (fullName !== undefined) user.fullName = capitalizeName(fullName);
    if (phoneNumber !== undefined) user.phoneNumber = phoneNumber ? phoneNumber.trim() : '';
    if (email !== undefined) {
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail && cleanEmail !== (user.email || '').toLowerCase()) {
        user.email = cleanEmail;
      } else if (!cleanEmail) {
        user.email = '';
      }
    }

    if (username !== undefined) {
      const cleanUsername = username.trim();
      if (cleanUsername && cleanUsername !== user.username) {
        const existingUsername = await Member.findOne({
          username: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          _id: { $ne: user._id },
        });
        if (existingUsername) {
          return res.status(400).json({
            success: false,
            message: 'This username already exists.',
          });
        }
        user.username = cleanUsername;
      }
    }

    await user.save();
    emitToAll({
      type: 'sync',
      actorUserId: req.user?._id,
      scopes: ['users', 'members', 'to-receive', 'to-pay', 'dashboard'],
    });
    res.json({ success: true, data: user, message: 'User updated successfully.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Revoke app login access while keeping member records and directory entries intact
const revokeUserAccounts = async (userIds) => {
  if (!userIds || userIds.length === 0) return;

  await Member.updateMany(
    { _id: { $in: userIds } },
    {
      $set: {
        hasLoggedIn: false,
        joinDate: null,
        inviteSent: false,
        lastInviteSentAt: null,
        invitedBy: null,
        inviterLinked: false,
        password: '',
        resetPasswordToken: null,
        resetPasswordCode: null,
        resetPasswordExpires: null,
        isUserDeleted: true,
      },
      $inc: { tokenVersion: 1 },
    }
  );

  const unsetInviteDates = {};
  for (const id of userIds) {
    unsetInviteDates[`memberInviteDates.${String(id)}`] = '';
  }
  await Member.updateMany({}, { $unset: unsetInviteDates });
};

// @desc    Remove user access while keeping member records intact (Admin only)
// @route   DELETE /api/users/:id
const deleteUser = async (req, res) => {
  try {
    const user = await Member.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // Never delete current logged in admin account
    const currentUserId = req.user ? String(req.user._id) : null;
    const currentUserEmail = req.user && req.user.email ? req.user.email.toLowerCase().trim() : null;

    if (
      (currentUserId && String(user._id) === currentUserId) ||
      (currentUserEmail && user.email && user.email.toLowerCase().trim() === currentUserEmail)
    ) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your logged-in account.',
      });
    }

    await revokeUserAccounts([user._id]);

    emitToUsers([user._id], {
      type: 'session-revoked',
      actorUserId: req.user?._id,
      scopes: ['all'],
    });
    emitToAll({
      type: 'sync',
      actorUserId: req.user?._id,
      scopes: ['users', 'members'],
    });

    res.json({
      success: true,
      message: `User '${user.fullName}' removed. They remain on Members page for re-inviting.`,
      deletedUserName: user.fullName,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk remove user access while keeping member records intact (Admin only)
// @route   POST /api/users/bulk-delete
const bulkDeleteUsers = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'No users selected.' });
    }

    const currentUserId = req.user ? String(req.user._id) : null;
    const currentUserEmail = req.user && req.user.email ? req.user.email.toLowerCase().trim() : null;

    const targetUsers = await Member.find({ _id: { $in: ids }, isUserDeleted: { $ne: true } }).select('_id email');
    const validIds = targetUsers
      .filter(
        (u) =>
          (!currentUserId || String(u._id) !== currentUserId) &&
          (!currentUserEmail || !u.email || u.email.toLowerCase().trim() !== currentUserEmail)
      )
      .map((u) => u._id);

    if (validIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No eligible users selected.' });
    }

    await revokeUserAccounts(validIds);

    emitToUsers(validIds, {
      type: 'session-revoked',
      actorUserId: req.user?._id,
      scopes: ['all'],
    });
    emitToAll({
      type: 'sync',
      actorUserId: req.user?._id,
      scopes: ['users', 'members'],
    });

    res.json({
      success: true,
      message: `${validIds.length} user(s) removed. They remain on Members page for re-inviting.`,
      deletedUsersCount: validIds.length,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Send invite email to a single user (Admin only)
// @route   POST /api/users/:id/invite
const sendInviteToUser = async (req, res) => {
  try {
    const user = await Member.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (!user.email || !user.email.trim()) {
      return res.status(400).json({
        success: false,
        message: `${user.fullName} does not have an email address.`,
      });
    }

    if (user.hasLoggedIn || user.joinDate) {
      return res.status(400).json({
        success: false,
        message: `${user.fullName} has already joined the app.`,
      });
    }

    const appUrl = getAppUrl(req);
    const inviteLink = `${appUrl}/login?from=mail&invited=true${user.email ? `&email=${encodeURIComponent(user.email)}` : ''}`;
    let temporaryPassword = user.password;
    if (!temporaryPassword || temporaryPassword.startsWith('$2a$') || temporaryPassword.startsWith('$2b$')) {
      temporaryPassword = generateSecurePassword();
      user.password = temporaryPassword;
    }

    const emailResult = await sendInviteEmail({
      toEmail: user.email,
      fullName: user.fullName,
      username: user.username,
      temporaryPassword,
      inviteLink,
    });

    if (!emailResult.success) {
      return res.status(500).json({ success: false, message: `Email failed: ${emailResult.error}` });
    }

    user.inviteSent = true;
    user.lastInviteSentAt = new Date();
    user.isUserDeleted = false;
    await user.save();

    emitToAll({
      type: 'sync',
      actorUserId: req.user?._id,
      scopes: ['users', 'members'],
    });

    res.json({ success: true, message: `Invite sent to ${user.email}.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Bulk send invite link to multiple users (Admin only)
// @route   POST /api/users/bulk-invite
const bulkInviteUsers = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'No users selected.' });
    }

    const users = await Member.find({ _id: { $in: ids } });
    const appUrl = getAppUrl(req);
    const missingEmailUsers = users.filter((u) => !u.email || !u.email.trim()).map((u) => u.fullName);
    const alreadyJoinedUsers = users.filter((u) => u.hasLoggedIn || u.joinDate).map((u) => u.fullName);
    const validUsers = users.filter((u) => u.email && u.email.trim() && !u.hasLoggedIn && !u.joinDate);

    if (validUsers.length === 0) {
      if (alreadyJoinedUsers.length > 0 && missingEmailUsers.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Selected user(s) have already joined the app.',
          sentCount: 0,
          failedCount: 0,
          alreadyJoinedUsers,
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Selected users do not have an email address or have already joined.',
        sentCount: 0,
        failedCount: 0,
        missingEmailUsers,
        alreadyJoinedUsers,
      });
    }

    const results = await Promise.allSettled(
      validUsers.map(async (user) => {
        let temporaryPassword = user.password;
        if (!temporaryPassword || temporaryPassword.startsWith('$2a$') || temporaryPassword.startsWith('$2b$')) {
          temporaryPassword = generateSecurePassword();
          user.password = temporaryPassword;
        }

        const inviteLink = `${appUrl}/login?from=mail&invited=true${user.email ? `&email=${encodeURIComponent(user.email)}` : ''}`;
        const emailResult = await sendInviteEmail({
          toEmail: user.email,
          fullName: user.fullName,
          username: user.username,
          temporaryPassword,
          inviteLink,
        });

        if (emailResult.success) {
          user.inviteSent = true;
          user.lastInviteSentAt = new Date();
          user.isUserDeleted = false;
          await user.save();
          return { success: true, email: user.email };
        } else {
          throw new Error(emailResult.error || 'Failed to deliver email');
        }
      })
    );

    let sentCount = 0;
    let failedCount = 0;
    results.forEach((r) => {
      if (r.status === 'fulfilled') sentCount++;
      else failedCount++;
    });

    if (sentCount > 0) {
      emitToAll({
        type: 'sync',
        actorUserId: req.user?._id,
        scopes: ['users', 'members'],
      });
    }

    res.json({
      success: true,
      message: `Sent ${sentCount} invite(s). ${failedCount > 0 ? `${failedCount} failed.` : ''}`,
      sentCount,
      failedCount,
      missingEmailUsers,
      alreadyJoinedUsers,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get summary of entries associated with a user before deletion (Admin only)
// @route   GET /api/users/:id/entries-summary
const getUserEntriesSummary = async (req, res) => {
  try {
    const userId = req.params.id;
    const user = await Member.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const entries = await Entry.find({ memberId: userId });
    const toPayEntries = await ToPay.find({ memberId: userId });
    const forSelfEntries = await ForSelf.find({ memberId: userId });

    const totalCount = entries.length + toPayEntries.length + forSelfEntries.length;
    const totalAmount =
      entries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) +
      toPayEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) +
      forSelfEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    res.json({
      success: true,
      data: {
        hasEntries: totalCount > 0,
        entryCount: totalCount,
        totalAmount,
        userName: user.fullName,
        entriesBreakdown: {
          toReceive: entries.length,
          toPay: toPayEntries.length,
          forSelf: forSelfEntries.length,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get bulk summary of entries for multiple users (Admin only)
// @route   POST /api/users/bulk-entries-summary
const getBulkUsersEntriesSummary = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'No user IDs provided.' });
    }

    const entries = await Entry.find({ memberId: { $in: ids } });
    const toPayEntries = await ToPay.find({ memberId: { $in: ids } });
    const forSelfEntries = await ForSelf.find({ memberId: { $in: ids } });

    const totalCount = entries.length + toPayEntries.length + forSelfEntries.length;
    const totalAmount =
      entries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) +
      toPayEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) +
      forSelfEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    res.json({
      success: true,
      data: {
        hasEntries: totalCount > 0,
        entryCount: totalCount,
        totalAmount,
        selectedUsersCount: ids.length,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getUsers,
  createUser,
  updateUser,
  deleteUser,
  bulkDeleteUsers,
  sendInviteToUser,
  bulkInviteUsers,
  getUserEntriesSummary,
  getBulkUsersEntriesSummary,
};
