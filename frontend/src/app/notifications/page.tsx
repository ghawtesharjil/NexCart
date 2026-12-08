import { RoleGuard } from "@/components/auth/role-guard";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { Container } from "@/components/ui/container";

export default function NotificationsPage() {
  return (
    <main className="flex-1 py-12 sm:py-16">
      <Container className="max-w-4xl">
        <RoleGuard role="customer">
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Your account
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Notifications
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Order, return, and refund status updates from NexCart.
            </p>
          </div>
          <NotificationCenter />
        </RoleGuard>
      </Container>
    </main>
  );
}
