import { apiClient } from "@/lib/api/client";
import { NOTIFICATION_ENDPOINTS } from "@/lib/api/endpoints";
import type { CustomerNotification, NotificationList } from "@/types/phase6";

function requireNotification(
  value: CustomerNotification | undefined,
): CustomerNotification {
  if (!value || typeof value !== "object") {
    throw new Error("The notification service did not return notification details.");
  }
  return value;
}

export async function getMyNotifications(
  sessionActive: boolean,
  options: { limit?: number; beforeId?: number; signal?: AbortSignal } = {},
): Promise<NotificationList> {
  const { limit = 20, beforeId, signal } = options;
  const query = new URLSearchParams({ limit: String(limit) });
  if (beforeId) {
    query.set("before_id", String(beforeId));
  }
  const result = await apiClient.get<NotificationList>(
    `${NOTIFICATION_ENDPOINTS.mine}?${query.toString()}`,
    { sessionActive, signal },
  );
  if (!result || !Array.isArray(result.items)) {
    throw new Error("The notification service did not return a notification list.");
  }
  return result;
}

export async function markNotificationRead(
  sessionActive: boolean,
  notificationId: number,
): Promise<CustomerNotification> {
  return requireNotification(
    await apiClient.patch<CustomerNotification>(
      NOTIFICATION_ENDPOINTS.markRead(notificationId),
      undefined,
      { sessionActive },
    ),
  );
}

export async function markAllNotificationsRead(
  sessionActive: boolean,
): Promise<void> {
  await apiClient.post<void>(
    NOTIFICATION_ENDPOINTS.markAllRead,
    undefined,
    { sessionActive },
  );
}
