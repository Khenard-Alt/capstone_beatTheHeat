import { Router } from 'express';
import { notificationController } from '../controllers/notificationController';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

/**
 * Check SMS gateway heartbeat/readiness
 * GET /api/notifications/sms/health
 */
router.get('/sms/health', notificationController.getSmsGatewayHealth);

/**
 * Send test SMS through configured provider
 * POST /api/notifications/sms/test
 */
router.post('/sms/test', notificationController.sendSmsTest);

/**
 * Get notifications for the logged-in user (identity comes from the
 * Authorization token, not a query param - see auth.middleware.ts)
 * GET /api/notifications?limit=...&offset=...
 */
router.get('/', requireAuth, notificationController.getNotifications);

/**
 * Send heat alert email to a specific user
 * POST /api/notifications/heat-alert
 */
router.post('/heat-alert', notificationController.sendHeatAlert);

/**
 * Send advisory notification to multiple users
 * POST /api/notifications/advisory
 */
router.post('/advisory', notificationController.sendAdvisoryNotification);

/**
 * Broadcast heat alert to all users in a school
 * POST /api/notifications/broadcast-heat-alert
 */
router.post('/broadcast-heat-alert', notificationController.broadcastHeatAlert);

/**
 * Mark notification as read (must belong to the logged-in user)
 * PATCH /api/notifications/:id/read
 */
router.patch('/:id/read', requireAuth, notificationController.markAsRead);

/**
 * Clear notifications for the logged-in user
 * DELETE /api/notifications/clear
 */
router.delete('/clear', requireAuth, notificationController.clearAll);

export default router;
