import { PolicyPage, PolicySection } from "@/components/policies/policy-page";

export default function ShippingPolicyPage() {
  return (
    <PolicyPage
      title="Shipping & Delivery Policy"
      introduction="Delivery is available across supported Indian delivery locations. The checkout total uses the merchandise subtotal before coupons."
    >
      <PolicySection title="Delivery charges">
        <p>
          All displayed product prices include applicable taxes. Standard
          delivery is ₹49 when the merchandise subtotal before coupons is under
          ₹499. Delivery is free (₹0) when that pre-coupon merchandise subtotal
          is ₹499 or above.
        </p>
        <p>
          Coupons apply to merchandise only and do not reduce the delivery
          charge. The applicable delivery charge and final payable total are
          calculated by Sarvify when the order is placed.
        </p>
      </PolicySection>
      <PolicySection title="Delivery updates and order status">
        <p>
          Sarvify does not currently provide carrier tracking or a delivery ETA.
          Order status in My Orders reflects Sarvify&apos;s internal fulfillment
          stages and does not show live carrier movement.
        </p>
        <p>
          You can check Order status and available updates in My Orders. For
          help with an order, include your order ID when emailing
          support@sarvify.in.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
