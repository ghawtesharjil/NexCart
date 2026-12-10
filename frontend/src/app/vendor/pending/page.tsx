import { RoleGuard } from "@/components/auth/role-guard";
import { VendorStatusPage } from "@/components/vendor/vendor-status-page";

export default function PendingVendorPage() {
  return (
    <RoleGuard role="vendor">
      <VendorStatusPage status="pending" />
    </RoleGuard>
  );
}
