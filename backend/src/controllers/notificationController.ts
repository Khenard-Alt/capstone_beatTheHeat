import { Request, Response, NextFunction } from 'express';
import { sendHeatAlertEmail, sendAdvisoryNotificationEmail } from '../services/email.service';
import { getSupabaseAdminClient } from '../config/supabase';
import { getSmsGatewayHealth, sendHeatAlertSms } from '../services/sms.service';
import { formatScheduledNotificationTitle } from '../utils/notificationFormatting';

const toPriority = (level?: string): 'low' | 'medium' | 'high' => {
  const normalized = String(level ?? '').toLowerCase();
  if (['danger', 'extreme-danger', 'critical', 'high'].includes(normalized)) {
    return 'high';
  }
  if (['caution', 'extreme-caution', 'medium'].includes(normalized)) {
    return 'medium';
  }
  return 'low';
};

const insertNotifications = async (
  userIds: string[],
  payload: { type: 'heat-alert' | 'advisory' | 'system' | 'info'; title: string; message: string; priority: 'low' | 'medium' | 'high' }
): Promise<void> => {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return;
  }

  const title = formatScheduledNotificationTitle(payload.title);
  const rows = userIds.map((userId) => ({
    user_id: userId,
    type: payload.type,
    title,
    message: payload.message,
    status: 'unread',
    priority: payload.priority,
  }));

  const { error } = await supabase.from('notifications').insert(rows);
  if (error) {
    console.error('Failed to insert notifications:', error.message);
  }
};

export const notificationController = {
  getSmsGatewayHealth: async (_req: Request, res: Response): Promise<void> => {
    const health = await getSmsGatewayHealth();
    res.status(200).json({
      success: true,
      data: health,
    });
  },

  sendSmsTest: async (req: Request, res: Response): Promise<void> => {
    const { phone, recipientName } = req.body ?? {};
    if (!phone) {
      res.status(400).json({ success: false, message: 'phone is required' });
      return;
    }

    const sent = await sendHeatAlertSms(String(phone), String(recipientName ?? 'Parent'), 'danger', 42);
    if (!sent) {
      const health = await getSmsGatewayHealth();
      res.status(503).json({
        success: false,
        message: 'SMS test failed. Gateway may be offline or has no load.',
        data: health,
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'SMS test sent successfully.',
    });
  },

  /**
   * Send heat alert email to users
   */
  sendHeatAlert: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId, heatLevel, heatIndex, recommendations, schoolName } = req.body;

      if (!userId || !heatLevel || heatIndex === undefined) {
        res.status(400).json({
          success: false,
          message: 'Missing required fields: userId, heatLevel, heatIndex',
        });
        return;
      }

      // Get user email from Supabase
      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(503).json({ success: false, message: 'Database not available (fallback mode)' });
        return;
      }
      const { data: user, error: userError } = await supabase
        .from('users')
        .select('email, first_name')
        .eq('id', userId)
        .single();

      if (userError || !user) {
        res.status(404).json({
          success: false,
          message: 'User not found',
        });
        return;
      }

      // Send email
      const emailSent = await sendHeatAlertEmail(
        user.email,
        user.first_name || 'User',
        schoolName || 'Your School',
        heatLevel,
        heatIndex,
        recommendations || []
      );

      if (!emailSent) {
        res.status(500).json({
          success: false,
          message: 'Failed to send heat alert email',
        });
        return;
      }

      await insertNotifications([userId], {
        type: 'heat-alert',
        title: `Heat Alert: ${String(heatLevel).toUpperCase()}`,
        message: `Current heat index is ${heatIndex}°C. Please follow the recommended safety measures.`,
        priority: toPriority(heatLevel),
      });

      res.json({
        success: true,
        message: 'Heat alert email sent successfully',
        data: { userId, email: user.email },
      });
      return;
    } catch (error) {
      next(error);
      return;
    }
  },

  /**
   * Send health advisory notification email
   */
  sendAdvisoryNotification: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userIds, advisoryTitle, advisoryText, riskLevel, schoolName } = req.body;

      if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
        res.status(400).json({
          success: false,
          message: 'userIds must be a non-empty array',
        });
        return;
      }

      if (!advisoryTitle || !advisoryText) {
        res.status(400).json({
          success: false,
          message: 'Missing required fields: advisoryTitle, advisoryText',
        });
        return;
      }

      // Get user emails from Supabase
      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(503).json({ success: false, message: 'Database not available (fallback mode)' });
        return;
      }
      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('id, email, first_name')
        .in('id', userIds);

      if (usersError || !users || users.length === 0) {
        res.status(404).json({
          success: false,
          message: 'No users found',
        });
        return;
      }

      // Send emails to all users
      const results = await Promise.all(
        users.map((user) =>
          sendAdvisoryNotificationEmail(
            user.email,
            user.first_name || 'User',
            schoolName || 'Your School',
            advisoryTitle,
            advisoryText,
            (riskLevel as 'low' | 'medium' | 'high' | 'critical') || 'medium'
          )
        )
      );

      const successCount = results.filter((r) => r).length;

      await insertNotifications(
        users.map((user) => user.id),
        {
          type: 'advisory',
          title: advisoryTitle,
          message: advisoryText,
          priority: toPriority(riskLevel),
        }
      );

      res.json({
        success: true,
        message: `Advisory notification sent to ${successCount} of ${users.length} users`,
        data: {
          totalUsers: users.length,
          successCount,
          failedCount: users.length - successCount,
        },
      });
      return;
    } catch (error) {
      next(error);
      return;
    }
  },

  /**
   * Broadcast heat alert to all users in a school
   */
  broadcastHeatAlert: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { schoolId, heatLevel, heatIndex, recommendations } = req.body;

      if (!schoolId || !heatLevel || heatIndex === undefined) {
        res.status(400).json({
          success: false,
          message: 'Missing required fields: schoolId, heatLevel, heatIndex',
        });
        return;
      }

      // Get all users for the school
      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(503).json({ success: false, message: 'Database not available (fallback mode)' });
        return;
      }
      const { data: school } = await supabase
        .from('schools')
        .select('name')
        .eq('id', schoolId)
        .single();

      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('id, email, first_name')
        .eq('school_id', schoolId);

      if (usersError || !users || users.length === 0) {
        res.status(404).json({
          success: false,
          message: 'No users found for this school',
        });
        return;
      }

      // Send heat alert emails to all users
      const results = await Promise.all(
        users.map((user) =>
          sendHeatAlertEmail(
            user.email,
            user.first_name || 'User',
            school?.name || 'Your School',
            heatLevel,
            heatIndex,
            recommendations || []
          )
        )
      );

      const successCount = results.filter((r) => r).length;

      await insertNotifications(
        users.map((user) => user.id),
        {
          type: 'heat-alert',
          title: `Heat Alert: ${String(heatLevel).toUpperCase()}`,
          message: `Current heat index is ${heatIndex}°C. Please follow the recommended safety measures.`,
          priority: toPriority(heatLevel),
        }
      );

      res.json({
        success: true,
        message: `Heat alert broadcast to ${successCount} of ${users.length} users`,
        data: {
          schoolId,
          totalUsers: users.length,
          successCount,
          failedCount: users.length - successCount,
        },
      });
      return;
    } catch (error) {
      next(error);
      return;
    }
  },
  /**
   * Get notifications for a user
   */
  getNotifications: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Derived from the verified session (requireAuth), not the client-
      // supplied query param - otherwise any caller could read any other
      // user's notifications just by passing a different ?userId=.
      const userId = req.user!.id;
      const parsedLimit = parseInt(req.query.limit as string);
      const limit = Number.isFinite(parsedLimit) && parsedLimit >= 0 ? parsedLimit : 50;
      const offset = parseInt(req.query.offset as string) || 0;

      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(200).json({ success: true, data: [] });
        return;
      }

      const { data, error } = await supabase
        .from('notifications')
        .select('id, user_id, type, title, message, status, priority, sent_at, read_at')
        .eq('user_id', userId)
        .order('sent_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
          console.error('Failed to fetch notifications from database:', error.message);
          res.status(200).json({
            success: true,
            data: [],
            message: 'Serving empty notifications fallback',
          });
        return;
      }

      res.status(200).json({
        success: true,
        data: (data || []).map((row: any) => ({
          id: row.id,
          userId: row.user_id,
          type: row.type,
          title: row.title,
          message: row.message,
          status: row.status,
          priority: row.priority,
          sentAt: row.sent_at,
          readAt: row.read_at ?? undefined,
        })),
      });
    } catch (error) {
      next(error);
    }
  },
  /**
   * Mark notification as read
   */
  markAsRead: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!id) {
        res.status(400).json({ success: false, message: 'Notification id is required' });
        return;
      }

      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(200).json({ success: true });
        return;
      }

      const { error } = await supabase
        .from('notifications')
        .update({ status: 'read', read_at: new Date().toISOString() })
        .eq('id', id)
        // Scoped to the caller's own notifications - without this, a logged-in
        // user could mark (or, by extension, probe the existence of) any
        // other user's notification just by guessing/enumerating its id.
        .eq('user_id', req.user!.id);

      if (error) {
        res.status(500).json({ success: false, message: 'Failed to update notification', error: error.message });
        return;
      }

      res.status(200).json({ success: true });
    } catch (error) {
      next(error);
    }
  },
  /**
   * Clear notifications for a user
   */
  clearAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Derived from the verified session, same reasoning as getNotifications.
      const userId = req.user!.id;

      const supabase = getSupabaseAdminClient();
      if (!supabase) {
        res.status(200).json({ success: true });
        return;
      }

      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('user_id', userId);

      if (error) {
        res.status(500).json({ success: false, message: 'Failed to clear notifications', error: error.message });
        return;
      }

      res.status(200).json({ success: true });
    } catch (error) {
      next(error);
    }
  },
};
