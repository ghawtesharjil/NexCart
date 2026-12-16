import { Suspense } from "react";
import { VendorProductEditor } from "@/components/vendor/vendor-product-editor";

import { LoadingIndicator } from "@/components/ui/loading-indicator";

type EditVendorProductPageProps = {
  params: Promise<{ productId: string }>;
};

export default function EditVendorProductPage({
  params,
}: EditVendorProductPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-64 items-center justify-center">
          <LoadingIndicator label="Loading product editor..." />
        </div>
      }
    >
      <EditVendorProductPageContent params={params} />
    </Suspense>
  );
}

async function EditVendorProductPageContent({
  params,
}: EditVendorProductPageProps) {
  const { productId } = await params;

  return <VendorProductEditor productId={productId} />;
}
