"use client";

import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { Bell, CheckSquare, MessageSquare, Folder } from "lucide-react";

import { useWorkspaceId } from "@/features/workspaces/hooks/use-workspace-id";
import { useGetNotifications } from "@/features/notifications/api/use-get-notifications";
import { useMarkNotificationRead } from "@/features/notifications/api/use-mark-notification-read";
import { useMarkAllNotificationsRead } from "@/features/notifications/api/use-mark-all-notifications-read";
import { Notification } from "@/features/notifications/types";
import { notificationHref } from "@/features/notifications/utils";

import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageLoader } from "@/components/page-loader";
import { InlineError } from "@/components/inline-state";
import { formatActivityText } from "@/lib/activity-text";

const NotificationsPage = () => {
  const workspaceId = useWorkspaceId();

  const { data: notificationsData, isLoading, isError, refetch } = useGetNotifications({ workspaceId });
  const { mutate: markRead } = useMarkNotificationRead();
  const { mutate: markAllRead, isPending: isMarkingAll } = useMarkAllNotificationsRead();

  const notifications = notificationsData?.documents || [];
  const unreadCount = notifications.filter((n: Notification) => !n.isRead).length;

  const handleNotificationClick = (notification: Notification) => {
    if (!notification.isRead) {
      markRead({ param: { notificationId: notification.$id } });
    }
  };

  const handleMarkAllRead = () => {
    markAllRead({ json: { workspaceId } });
  };

  if (isLoading) {
    return <PageLoader />;
  }

  if (isError) {
    return <InlineError className="mx-auto max-w-4xl" message="Notifications could not be loaded." onRetry={() => refetch()} />;
  }

  return (
    <div className="w-full h-full max-w-4xl mx-auto flex flex-col gap-y-4">
      <Card className="border-none shadow-none">
        <CardHeader className="flex flex-row items-center justify-between p-7">
          <CardTitle className="text-xl font-bold flex items-center gap-x-2">
            <Bell className="w-5 h-5" />
            Notifications
            {unreadCount > 0 && (
              <span className="bg-destructive text-destructive-foreground text-xs px-2 py-0.5 rounded-full ml-2">
                {unreadCount} new
              </span>
            )}
          </CardTitle>
          {unreadCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleMarkAllRead}
              disabled={isMarkingAll}
            >
              Mark all as read
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-7 pt-0">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
              <Bell className="w-12 h-12 mb-4 opacity-20" aria-hidden />
              <p>You have no notifications in this workspace.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-y-4">
              {notifications.map((notification: Notification) => {
                const isUnread = !notification.isRead;

                let Icon = Bell;
                if (notification.type === "TASK_ASSIGNED" || notification.type === "TASK_STATUS_CHANGED") Icon = CheckSquare;
                if (notification.type === "TASK_COMMENTED" || notification.type === "COMMENT_MENTIONED") Icon = MessageSquare;
                if (notification.type === "PROJECT_UPDATED") Icon = Folder;

                // BUG-17: every notification is a real link to its story or project.
                const href = notificationHref(notification, workspaceId);
                const Item = href ? Link : "div";
                return (
                  <Item
                    key={notification.$id}
                    href={href ?? ""}
                    onClick={() => handleNotificationClick(notification)}
                    className={`flex items-start gap-x-4 p-4 rounded-lg border transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      href ? "cursor-pointer" : ""
                    } ${
                      isUnread ? "bg-primary/5 border-primary/20" : "bg-card border-border"
                    }`}
                  >
                    <div className={`p-2 rounded-full ${isUnread ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                      <Icon className="w-4 h-4" aria-hidden />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between">
                        <p className={`text-sm ${isUnread ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}>
                          {isUnread && <span className="sr-only">Unread: </span>}
                          {formatActivityText(notification.title)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(notification.$createdAt), { addSuffix: true })}
                        </p>
                      </div>
                      <p className="text-sm text-neutral-600 break-words">
                        {formatActivityText(notification.message)}
                      </p>
                    </div>
                    {isUnread && (
                      <div className="flex items-center self-center justify-center">
                        <div className="w-2.5 h-2.5 bg-blue-500 rounded-full" />
                      </div>
                    )}
                  </Item>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default NotificationsPage;
