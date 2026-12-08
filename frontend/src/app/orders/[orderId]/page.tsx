import { Suspense } from "react";
import { OrderDetails } from "@/components/orders/order-details";
import { Container } from "@/components/ui/container";
import { LoadingIndicator } from "@/components/ui/loading-indicator";

interface OrderDetailsPageProps {
  params: Promise<{ orderId: string }>;
}

export default function OrderDetailsPage({
  params,
}: OrderDetailsPageProps) {
  return (
      <main className="flex-1 py-12 sm:py-16">
        <Container className="max-w-4xl">
          <Suspense
            fallback={
              <div className="flex min-h-64 items-center justify-center">
                <LoadingIndicator label="Loading order..." />
              </div>
            }
          >
            <OrderDetailsWithParams params={params} />
          </Suspense>
        </Container>
      </main>
  );
}

async function OrderDetailsWithParams({
  params,
}: OrderDetailsPageProps) {
  const { orderId } = await params;
  return <OrderDetails orderId={orderId} />;
}
