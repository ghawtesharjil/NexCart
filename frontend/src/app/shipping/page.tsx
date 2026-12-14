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
      <PolicySection title="Delivery estimates and order updates">
        <p>
          Estimated delivery times depend on the destination address and
          product availability. An estimate is confirmed after order placement;
          delivery times are not guaranteed upfront.
        </p>
        <p>
          You can check the order status and available updates in My Orders.
          For help with a delayed shipment, include your order ID when emailing
          support@sarvify.in.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
