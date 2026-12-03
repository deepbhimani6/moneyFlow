const mongoose = require('mongoose');
const { emitToUsers } = require('../utils/realtimeHub');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Member',
      required: true,
      index: true,
    },
    creatorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Member',
      default: null,
    },
    creatorName: {
      type: String,
      default: '',
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    entryType: {
      type: String,
      default: 'Expense', // Split, Expense, Loan, Add Balance, To Pay, To Receive
    },
    amount: {
      type: Number,
      default: 0,
    },
    reason: {
      type: String, // Reason / purpose / description of why entry was added
      default: '',
      trim: true,
    },
    date: {
      type: String,
      default: '',
    },
    time: {
      type: String,
      default: '',
    },
    splitGroupId: {
      type: String,
      default: null,
      index: true,
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1 });

notificationSchema.post('save', function (doc) {
  if (!doc || !doc.userId) return;
  emitToUsers([doc.userId], {
    type: 'notification',
    scopes: ['notifications'],
    actorUserId: doc.creatorUserId || null,
    notification: {
      _id: doc._id,
      title: doc.title,
      message: doc.message,
      entryType: doc.entryType,
      amount: doc.amount,
      creatorUserId: doc.creatorUserId ? String(doc.creatorUserId) : null,
      creatorName: doc.creatorName || '',
    },
  });
});

module.exports = mongoose.model('Notification', notificationSchema);
