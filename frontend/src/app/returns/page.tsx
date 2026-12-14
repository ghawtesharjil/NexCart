import { RoleGuard } from "@/components/auth/role-guard";
import { ReturnsCenter } from "@/components/orders/returns-center";
import { Container } from "@/components/ui/container";
import Link from "next/link";

export default function ReturnsPage() {
  return (
    <main className="flex-1 py-12 sm:py-16">
      <Container className="max-w-4xl">
        <RoleGuard role="customer">
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              Customer care
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Returns and refunds
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Follow your return request and refund status. Approved full-order
              refunds go to the original payment method and are expected within
              5–7 business days, subject to bank and payment-provider
              processing times.
            </p>
            <Link
              className="mt-3 inline-flex text-sm font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
              href="/returns-policy"
            >
              Read the Returns, Refunds &amp; Payments Policy
            </Link>
          </div>
          <ReturnsCenter />
        </RoleGuard>
      </Container>
    </main>
  );
}
