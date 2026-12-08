import { RoleGuard } from "@/components/auth/role-guard";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { Container } from "@/components/ui/container";

export default function AdminPage() {
  return (
      <main className="flex-1 py-10 sm:py-14">
        <Container className="max-w-7xl">
          <RoleGuard role="admin">
            <AdminDashboard />
          </RoleGuard>
        </Container>
      </main>
  );
}
