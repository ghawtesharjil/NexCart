import { RoleGuard } from "@/components/auth/role-guard";
import { VendorStatusPage } from "@/components/vendor/vendor-status-page";

export default function RejectedVendorPage() {
  return (
    <RoleGuard role="vendor">
      <VendorStatusPage status="rejected" />
    </RoleGuard>
  );
}
