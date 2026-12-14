import { PolicyPage, PolicySection } from "@/components/policies/policy-page";

export default function ReturnsPolicyPage() {
  return (
    <PolicyPage
      title="Returns, Refunds & Payments"
      introduction="Review return eligibility, cancellation limits, payment verification, and refund timing before placing an order."
    >
      <PolicySection title="Returns">
        <p>
          A return request may be submitted within seven calendar days of
          delivery for an order that is both paid and marked delivered. The
          delivery date must be available to verify the return window.
        </p>
        <p>
          Submit a request from the Returns area or eligible order details.
          Requests are subject to eligibility checks and review. An active
          return request already exists for an order, another request cannot
          be submitted until it is resolved.
        </p>
      </PolicySection>
      <PolicySection title="Refunds">
        <p>
          If a return is approved, the refund is for the full order and is
          issued to the original payment method through Razorpay. The expected
          processing time is 5–7 business days after approval, subject to bank
          and payment-provider processing times.
        </p>
        <p>
          Check the return or order status and notifications for updates. For
          help, email support@sarvify.in with your order ID.
        </p>
      </PolicySection>
      <PolicySection title="Payments and order confirmation">
        <p>
          Payments are processed securely through Razorpay. Available methods,
          including UPI, depend on what Razorpay offers for the transaction.
          Sarvify marks an order paid only after payment verification succeeds.
        </p>
        <p>
          Never share your password, card security code, UPI PIN, or one-time
          password with anyone, including customer support.
        </p>
      </PolicySection>
      <PolicySection title="Cancellations">
        <p>
          The cancellation action is available only for a pending, unpaid
          order before a Razorpay checkout order has been created. Paid orders
          and orders with an existing Razorpay checkout order cannot be
          cancelled through the current order flow.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
