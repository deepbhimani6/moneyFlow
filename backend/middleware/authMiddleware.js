const jwt = require('jsonwebtoken');
const Member = require('../models/Member');
const Profile = require('../models/Profile');

const JWT_SECRET = process.env.JWT_SECRET || 'moneyflow_super_secret_jwt_key_2026';

const isTokenValidForUser = (user, decoded) => {
  if (!user || user.isUserDeleted) return false;
  if (!user.hasLoggedIn && !user.joinDate) return false;
  const userTokenVersion = Number(user.tokenVersion) || 0;
  const decodedTokenVersion = Number(decoded?.tokenVersion) || 0;
  return userTokenVersion === decodedTokenVersion;
};

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);

      let user = null;
      if (decoded.id) {
        user = await Member.findById(decoded.id).select('-password');
      }

      if (!user && decoded.email) {
        user = await Member.findOne({ email: decoded.email.toLowerCase() }).select('-password');
      }

      if (user && !isTokenValidForUser(user, decoded)) {
        return res.status(401).json({
          success: false,
          message: 'User account has been removed or session expired. Please log in again.',
        });
      }

      // Fallback check in Profile if member record isn't found
      if (!user) {
        const profile = await Profile.findOne();
        if (profile && (String(profile._id) === String(decoded.id) || profile.email === decoded.email)) {
          // Check if a Member record exists for this profile
          user = await Member.findOne({
            $or: [
              { _id: profile._id },
              { email: profile.email.toLowerCase().trim() },
            ],
          }).select('-password');

          if (!user) {
            // Auto-create matching Member document so all controllers work seamlessly
            user = new Member({
              _id: profile._id,
              fullName: profile.fullName || 'Admin',
              email: profile.email.toLowerCase().trim(),
              username: profile.username || profile.email.split('@')[0],
              phoneNumber: profile.phoneNumber || '',
              avatarColor: profile.avatarColor || '#1976d2',
              bio: profile.bio || '',
              hasLoggedIn: true,
              joinDate: new Date(),
              members: [],
            });
            try {
              await user.save();
            } catch (createErr) {
              console.warn('[Auth Middleware] Auto-create member document warning:', createErr.message);
            }
          }
        }
      }

      if (!user) {
        return res.status(401).json({ success: false, message: 'User not found or session expired' });
      }

      req.user = user;
      return next();
    } catch (error) {
      console.error('[Auth Middleware Error]:', error.message);
      return res.status(401).json({ success: false, message: 'Session expired or invalid token. Please log in again.' });
    }
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized, no token provided' });
  }
};

const adminOnly = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  const email = (req.user.email || '').toLowerCase().trim();
  const isAdmin = email === 'deepbhimani6@gmail.com' || req.user.role === 'Admin';
  if (!isAdmin) {
    return res.status(403).json({ success: false, message: 'Access denied: Admin only portal' });
  }
  next();
};

// Optional auth middleware: attaches req.user if valid token provided without blocking unauthenticated requests
const resolveAuthUser = async (req, res, next) => {
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      const token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);

      let user = null;
      if (decoded.id) {
        user = await Member.findById(decoded.id).select('-password');
      }

      if (!user && decoded.email) {
        user = await Member.findOne({ email: decoded.email.toLowerCase() }).select('-password');
      }

      if (user && isTokenValidForUser(user, decoded)) {
        req.user = user;
      }
    } catch {
      // Ignore token verification errors for optional auth
    }
  }
  next();
};

module.exports = {
  protect,
  resolveAuthUser,
  adminOnly,
  JWT_SECRET,
};
