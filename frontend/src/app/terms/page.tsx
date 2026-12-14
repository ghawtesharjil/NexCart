import { PolicyPage, PolicySection } from "@/components/policies/policy-page";

export default function TermsPage() {
  return (
    <PolicyPage
      title="Terms of Service"
      introduction="These terms describe the basic rules for using Sarvify and placing marketplace orders in India."
    >
      <PolicySection title="Accounts and use of Sarvify">
        <p>
          Provide accurate account and delivery information and keep your
          password and payment credentials private. Customer and vendor
          accounts have different permissions; vendor access may require
          approval.
        </p>
        <p>
          Sarvify brings customers and independent sellers together. Product
          availability and seller-provided product information may change.
        </p>
      </PolicySection>
      <PolicySection title="Prices, delivery, and orders">
        <p>
          Displayed product prices include applicable taxes. Delivery is ₹49
          when the merchandise subtotal before coupons is below ₹499, and free
          at ₹499 or above, across supported delivery locations in India.
          Coupons apply to merchandise only.
        </p>
        <p>
          Sarvify verifies the cart, coupon, stock, and payable total when an
          order is placed. Razorpay processes payments, and an order is marked
          paid only after payment verification succeeds.
        </p>
      </PolicySection>
      <PolicySection title="Cancellation, returns, and refunds">
        <p>
          The self-service cancellation action is available only while an
          order is pending and unpaid, before a Razorpay checkout order has
          been created. Paid orders and orders with a Razorpay checkout order
          cannot be cancelled through the current order flow.
        </p>
        <p>
          Return requests are available for eligible paid and delivered orders
          within seven calendar days of delivery and are subject to review.
          See the Returns, Refunds &amp; Payments Policy for the process and
          refund timing.
        </p>
      </PolicySection>
      <PolicySection title="Governing law">
        <p>
          These terms are governed by the laws of India. The competent courts
          located in Thane, Maharashtra, India have exclusive jurisdiction.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
