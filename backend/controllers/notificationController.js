const Notification = require('../models/Notification');
const { normalizeDateToISO, normalizeTimeTo24h } = require('../utils/formatters');
const { emitToUsers } = require('../utils/realtimeHub');

const compareNotificationsLatestFirst = (a, b) => {
  const createdA = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
  const createdB = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (createdA !== createdB) return createdB - createdA;

  const dateA = normalizeDateToISO(a?.date);
  const dateB = normalizeDateToISO(b?.date);
  if (dateA !== dateB) return (dateB || '').localeCompare(dateA || '');

  const timeA = normalizeTimeTo24h(a?.time);
  const timeB = normalizeTimeTo24h(b?.time);
  if (timeA !== timeB) return (timeB || '').localeCompare(timeA || '');

  return String(b?._id || '').localeCompare(String(a?._id || ''));
};

// @desc    Get user notifications & unread count
// @route   GET /api/notifications
const getNotifications = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 50;
    const unreadOnly = req.query.unreadOnly === 'true';

    const filter = { userId: req.user._id };
    if (unreadOnly) {
      filter.read = false;
    }

    const [notifications, unreadCount, totalCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .lean(),
      Notification.countDocuments({ userId: req.user._id, read: false }),
      Notification.countDocuments({ userId: req.user._id }),
    ]);

    notifications.sort(compareNotificationsLatestFirst);

    res.json({
      success: true,
      unreadCount,
      totalCount,
      data: notifications,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Mark a specific notification as read
// @route   PUT /api/notifications/:id/read
const markAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { read: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    const unreadCount = await Notification.countDocuments({ userId: req.user._id, read: false });

    emitToUsers([req.user._id], { type: 'sync', actorUserId: req.user._id, scopes: ['notifications'] });

    res.json({
      success: true,
      unreadCount,
      data: notification,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Mark all user notifications as read
// @route   PUT /api/notifications/read-all
const markAllAsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { userId: req.user._id, read: false },
      { $set: { read: true } }
    );

    emitToUsers([req.user._id], { type: 'sync', actorUserId: req.user._id, scopes: ['notifications'] });

    res.json({
      success: true,
      unreadCount: 0,
      message: 'All notifications marked as read',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Delete a notification
// @route   DELETE /api/notifications/:id
const deleteNotification = async (req, res) => {
  try {
    const result = await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });

    if (!result) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    const unreadCount = await Notification.countDocuments({ userId: req.user._id, read: false });

    emitToUsers([req.user._id], { type: 'sync', actorUserId: req.user._id, scopes: ['notifications'] });

    res.json({
      success: true,
      unreadCount,
      message: 'Notification removed successfully',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Clear all notifications for user
// @route   DELETE /api/notifications
const clearAllNotifications = async (req, res) => {
  try {
    await Notification.deleteMany({ userId: req.user._id });

    emitToUsers([req.user._id], { type: 'sync', actorUserId: req.user._id, scopes: ['notifications'] });

    res.json({
      success: true,
      unreadCount: 0,
      message: 'All notifications cleared successfully',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearAllNotifications,
};
