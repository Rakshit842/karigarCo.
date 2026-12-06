import { AuditLog, Notification } from '../models';
import { logger } from './logger';

/** Record an important event (who / what / when). Never throws - auditing must not break a request. */
export async function audit(
  userId: any, action: string, entity: string, entityId?: any, metadata?: Record<string, unknown>
) {
  try {
    await AuditLog.create({ userId, action, entity, entityId: entityId ? String(entityId) : undefined, metadata });
  } catch (e) {
    logger.warn(`audit failed: ${(e as Error).message}`);
  }
}

/** In-app notification for a user. Never throws. */
export async function notify(userId: any, title: string, message: string, type: string, link?: string) {
  try {
    await Notification.create({ userId, title, message, type, link });
  } catch (e) {
    logger.warn(`notify failed: ${(e as Error).message}`);
  }
}
