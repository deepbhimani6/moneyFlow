const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Member = require('../models/Member');
const Profile = require('../models/Profile');
const { sendPasswordResetEmail } = require('../utils/email');
const { capitalizeName } = require('../utils/formatters');
const { JWT_SECRET } = require('../middleware/authMiddleware');
const { emitToAll, emitToUsers } = require('../utils/realtimeHub');

const generateToken = (user) => {
  return jwt.sign(
    {
      id: user._id,
      email: user.email,
      username: user.username,
      tokenVersion: Number(user.tokenVersion) || 0,
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
};

const getSanitizedUser = (user) => {
  return {
    _id: user._id,
    fullName: user.fullName || '',
    email: user.email || '',
    username: user.username || '',
    phoneNumber: user.phoneNumber || '',
    bio: user.bio || '',
    avatarColor: user.avatarColor || '#1976d2',
    joinDate: user.joinDate || user.createdAt,
    createdAt: user.createdAt,
  };
};

// Link member and inviter directories reciprocally while preserving existing custom contact overrides
const ensureDirectoryContact = (owner, contact) => {
  const contactIdStr = contact._id.toString();
  if (!owner.members) owner.members = [];
  if (!owner.memberCustomNames) owner.memberCustomNames = new Map();
  if (!owner.memberCustomPhoneNumbers) owner.memberCustomPhoneNumbers = new Map();

  if (!owner.members.some((id) => String(id) === contactIdStr)) {
    owner.members.push(contact._id);
  }
  const hasCustomName = typeof owner.memberCustomNames.get === 'function'
    ? owner.memberCustomNames.has(contactIdStr)
    : owner.memberCustomNames[contactIdStr] !== undefined;
  if (!hasCustomName) {
    owner.memberCustomNames.set(contactIdStr, contact.fullName);
  }
  const hasCustomPhone = typeof owner.memberCustomPhoneNumbers.get === 'function'
    ? owner.memberCustomPhoneNumbers.has(contactIdStr)
    : owner.memberCustomPhoneNumbers[contactIdStr] !== undefined;
  if (!hasCustomPhone) {
    owner.memberCustomPhoneNumbers.set(contactIdStr, contact.phoneNumber || '');
  }
};

const linkMemberWithInviter = async (member) => {
  if (!member.invitedBy || member.inviterLinked) return;
  const inviter = await Member.findById(member.invitedBy);
  if (inviter) {
    ensureDirectoryContact(member, inviter);
    member.inviterLinked = true;
    await member.save();

    ensureDirectoryContact(inviter, member);
    await inviter.save();
  } else {
    member.inviterLinked = true;
    await member.save();
  }
};

// @desc    Register a new user
// @route   POST /api/auth/register
const register = async (req, res) => {
  try {
    const { fullName, email, username, phoneNumber, password } = req.body;

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ success: false, message: 'Full name is required.' });
    }

    if (!email || !email.trim()) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    let cleanUsername = username ? username.trim() : '';
    const existingEmail = await Member.findOne({
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });
    if (existingEmail) {
      if (!existingEmail.isUserDeleted && (existingEmail.hasLoggedIn || existingEmail.joinDate)) {
        return res.status(400).json({
          success: false,
          message: 'This email address already exists.',
        });
      }

      if (cleanUsername && cleanUsername.toLowerCase() !== (existingEmail.username || '').toLowerCase()) {
        const existingUsername = await Member.findOne({
          username: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          _id: { $ne: existingEmail._id },
        });
        if (existingUsername) {
          return res.status(400).json({
            success: false,
            message: 'This username already exists.',
          });
        }
      }

      // If member was previously invited/added or removed from Users, allow them to join and set their own personal profile
      existingEmail.fullName = capitalizeName(fullName);
      existingEmail.phoneNumber = phoneNumber ? phoneNumber.trim() : '';
      if (cleanUsername) {
        existingEmail.username = cleanUsername;
      } else if (!existingEmail.username) {
        existingEmail.username = cleanEmail.split('@')[0];
      }
      existingEmail.password = password;
      existingEmail.hasLoggedIn = true;
      existingEmail.joinDate = new Date();
      existingEmail.isUserDeleted = false;
      await existingEmail.save();

      // Reciprocal link between inviter and new member
      await linkMemberWithInviter(existingEmail);

      const token = generateToken(existingEmail);
      return res.status(201).json({
        success: true,
        message: 'Account created successfully.',
        token,
        user: getSanitizedUser(existingEmail),
      });
    }

    if (cleanUsername) {
      const existingUsername = await Member.findOne({
        username: { $regex: new RegExp(`^${cleanUsername}$`, 'i') },
      });
      if (existingUsername) {
        return res.status(400).json({
          success: false,
          message: 'This username already exists.',
        });
      }
    } else {
      cleanUsername = cleanEmail.split('@')[0];
    }

    const newMember = new Member({
      fullName: capitalizeName(fullName),
      email: cleanEmail,
      username: cleanUsername,
      phoneNumber: phoneNumber ? phoneNumber.trim() : '',
      password,
      avatarColor: '#1976d2',
      joinDate: new Date(),
      hasLoggedIn: true,
    });

    await newMember.save();

    const token = generateToken(newMember);

    emitToAll({
      type: 'sync',
      actorUserId: newMember._id,
      scopes: ['users', 'members'],
    });

    res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: getSanitizedUser(newMember),
    });
  } catch (error) {
    console.error('[Auth Register Error]:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error during registration' });
  }
};

// @desc    Authenticate user & get token
// @route   POST /api/auth/login
const login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email or username and password are required.',
      });
    }

    const cleanIdentifier = identifier.trim();

    // Search by email or username
    let user = await Member.findOne({
      $or: [
        { email: cleanIdentifier.toLowerCase() },
        { username: { $regex: new RegExp(`^${cleanIdentifier}$`, 'i') } },
      ],
    });

    // Fallback: If not found in Member, check Profile collection
    if (!user) {
      const profile = await Profile.findOne({
        $or: [
          { email: cleanIdentifier.toLowerCase() },
          { username: { $regex: new RegExp(`^${cleanIdentifier}$`, 'i') } },
        ],
      });

      if (profile) {
        // Find if a member exists with same email
        user = await Member.findOne({ email: profile.email.toLowerCase() });
        if (!user) {
          // Auto-seed this admin user into members so login works smoothly
          user = new Member({
            fullName: profile.fullName,
            email: profile.email.toLowerCase(),
            username: profile.username,
            phoneNumber: profile.phoneNumber,
            password: password, // will be hashed by pre-save hook
            avatarColor: profile.avatarColor || '#1976d2',
            bio: profile.bio || '',
          });
          await user.save();
        }
      }
    }

    if (!user || user.isUserDeleted) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email/username or password.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email/username or password.',
      });
    }

    // Silently upgrade plain-text passwords to bcrypt hash for enhanced security
    if (user.password && !user.password.startsWith('$2a$') && !user.password.startsWith('$2b$')) {
      const bcrypt = require('bcryptjs');
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);
      await Member.findByIdAndUpdate(user._id, { $set: { password: hashedPassword } });
    }

    // When an invited member logs in with email & password:
    // 1. Reciprocal linking between inviter and invited member
    await linkMemberWithInviter(user);

    // 2. When a member logs in for the first time, record their joinDate and mark as logged in
    let firstJoinUpdated = false;
    if (!user.hasLoggedIn || !user.joinDate || user.isUserDeleted) {
      firstJoinUpdated = true;
      const now = new Date();
      user.hasLoggedIn = true;
      user.joinDate = user.joinDate || now;
      user.isUserDeleted = false;
      await Member.findByIdAndUpdate(user._id, {
        $set: {
          hasLoggedIn: true,
          joinDate: user.joinDate,
          isUserDeleted: false,
        },
      });
    }

    if (firstJoinUpdated) {
      emitToAll({
        type: 'sync',
        actorUserId: user._id,
        scopes: ['users', 'members'],
      });
    }

    const token = generateToken(user);

    res.json({
      success: true,
      message: 'Logged in successfully.',
      token,
      user: getSanitizedUser(user),
    });
  } catch (error) {
    console.error('[Auth Login Error]:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error during login' });
  }
};

// @desc    Get currently logged-in user profile
// @route   GET /api/auth/me
const getMe = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    res.json({
      success: true,
      user: getSanitizedUser(req.user),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Initiate password reset request
// @route   POST /api/auth/forgot-password
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email || !email.trim()) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const member = await Member.findOne({ email: cleanEmail });

    if (!member || member.isUserDeleted) {
      return res.status(404).json({
        success: false,
        message: 'No account found with this email address.',
      });
    }

    // Generate secure random reset token and 6-digit verification code
    const token = crypto.randomBytes(32).toString('hex');
    const resetCode = Math.floor(100000 + Math.random() * 900000).toString();

    member.resetPasswordToken = token;
    member.resetPasswordCode = resetCode;
    member.resetPasswordExpires = new Date(Date.now() + 3600000); // 1 hour expiration
    await member.save();

    const emailResult = await sendPasswordResetEmail({
      toEmail: member.email,
      fullName: member.fullName,
      resetCode,
    });

    if (!emailResult.success) {
      console.warn('[Forgot Password Email Notice]:', emailResult.error);
    }

    res.json({
      success: true,
      message: 'Password reset instructions sent to your email.',
      email: member.email,
      resetCode: process.env.NODE_ENV !== 'production' ? resetCode : undefined,
    });
  } catch (error) {
    console.error('[Auth Forgot Password Error]:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error processing request' });
  }
};

// @desc    Verify if a password reset token or code is valid
// @route   GET /api/auth/verify-reset-token/:token
const verifyResetToken = async (req, res) => {
  try {
    const { token } = req.params;

    if (!token) {
      return res.status(400).json({ success: false, message: 'Reset code or token is required.' });
    }

    const cleanInput = token.trim();
    const member = await Member.findOne({
      resetPasswordExpires: { $gt: Date.now() },
      $or: [
        { resetPasswordToken: cleanInput },
        { resetPasswordCode: cleanInput },
        { resetPasswordCode: cleanInput.toUpperCase() },
      ],
    });

    if (!member) {
      return res.status(400).json({
        success: false,
        message: 'Password reset code is invalid or expired.',
      });
    }

    res.json({
      success: true,
      message: 'Code verified successfully.',
      email: member.email,
      fullName: member.fullName,
      token: member.resetPasswordToken,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Reset password using token or code
// @route   POST /api/auth/reset-password
const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Reset code or token is required.' });
    }

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters.',
      });
    }

    const cleanInput = token.trim();
    const member = await Member.findOne({
      resetPasswordExpires: { $gt: Date.now() },
      $or: [
        { resetPasswordToken: cleanInput },
        { resetPasswordCode: cleanInput },
        { resetPasswordCode: cleanInput.toUpperCase() },
      ],
    });

    if (!member) {
      return res.status(400).json({
        success: false,
        message: 'Password reset code is invalid or expired.',
      });
    }

    // Set new password (pre-save hook will hash it)
    member.password = newPassword;
    member.resetPasswordToken = null;
    member.resetPasswordCode = null;
    member.resetPasswordExpires = null;
    await member.save();

    res.json({
      success: true,
      message: 'Password reset successfully.',
    });
  } catch (error) {
    console.error('[Auth Reset Password Error]:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error resetting password' });
  }
};

// @desc    Change password while logged in
// @route   POST /api/auth/change-password
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters.',
      });
    }

    const member = await Member.findById(req.user._id);
    if (!member) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const isMatch = await member.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    member.password = newPassword;
    await member.save();

    res.json({
      success: true,
      message: 'Password updated successfully.',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  register,
  login,
  getMe,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  changePassword,
};
