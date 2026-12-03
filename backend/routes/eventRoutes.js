const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { addClient } = require('../utils/realtimeHub');

// @desc    Open real-time SSE stream for authenticated user
// @route   GET /api/events/stream
router.get('/stream', protect, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const cleanup = addClient(req.user._id, res);

  req.on('close', () => {
    cleanup();
    if (!res.writableEnded) {
      res.end();
    }
  });
});

module.exports = router;
