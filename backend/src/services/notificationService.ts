import { v4 as uuidv4 } from 'uuid';
import { getDb, parseBoolColumn, parseJsonColumn } from '../database/client';

export interface NotificationDto {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

export async function createNotification(input: {
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const db = getDb();
  await db.execute(
    `INSERT INTO notifications (id, user_id, type, title, message, metadata) VALUES ($1,$2,$3,$4,$5,$6)`,
    [uuidv4(), input.userId, input.type, input.title, input.message, input.metadata ?? {}]
  );
}

export async function listNotifications(userId: string, unreadOnly = false): Promise<NotificationDto[]> {
  const db = getDb();
  const rows = await db.query<Record<string, unknown>>(
    unreadOnly
      ? `SELECT * FROM notifications WHERE user_id = $1 AND is_read = $2 ORDER BY created_at DESC LIMIT 100`
      : `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
    unreadOnly ? [userId, false] : [userId]
  );
  return rows.map((r) => ({
    id: String(r.id),
    user_id: String(r.user_id),
    type: String(r.type),
    title: String(r.title),
    message: String(r.message),
    metadata: parseJsonColumn<Record<string, unknown>>(r.metadata, {}),
    is_read: parseBoolColumn(r.is_read),
    created_at: String(r.created_at),
  }));
}

export async function markNotificationRead(userId: string, notificationId: string): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE notifications SET is_read = $1 WHERE id = $2 AND user_id = $3`,
    [true, notificationId, userId]
  );
}
