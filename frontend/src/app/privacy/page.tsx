import { PolicyPage, PolicySection } from "@/components/policies/policy-page";

export default function PrivacyPage() {
  return (
    <PolicyPage
      title="Privacy Policy"
      introduction="This policy explains what information Sarvify uses to operate accounts, process orders, and provide customer support."
    >
      <PolicySection title="Information used">
        <p>
          Account information includes your name, email address, account type,
          and password credential (stored as a hash). Order information can
          include cart items, delivery address, order history, coupon details,
          return requests, and payment references and status.
        </p>
        <p>
          If you use customer chat while signed in, your messages and the
          assistant replies are saved in chat history associated with your
          account.
        </p>
        <p>
          Payment transactions are processed by Razorpay. Sarvify records the
          order and payment references and verification status needed to
          confirm orders and manage refunds.
        </p>
      </PolicySection>
      <PolicySection title="How information is used">
        <p>
          Information is used to manage your account, validate and fulfil
          orders, verify payments, handle returns and refunds, respond to
          support requests, protect the service, and meet applicable legal,
          tax, accounting, audit, and dispute-resolution obligations.
        </p>
        <p>
          Information may be shared with payment and fulfilment service
          providers as needed to process a transaction or fulfil an order, and
          when disclosure is required for legal obligations.
        </p>
      </PolicySection>
      <PolicySection title="Retention and deletion requests">
        <p>
          Account and profile information is retained while the account
          remains active; saved chat history is treated as account data. Order,
          return, and payment or transaction records are retained as needed
          for fulfilment, support, statutory accounting, tax, audit,
          dispute-resolution, and fraud-prevention obligations.
        </p>
        <p>
          You may request account closure or personal-data deletion by emailing
          support@sarvify.in. Requests are reviewed and fulfilled where
          permitted by law. Records required for tax, financial audit, dispute
          resolution, or fraud prevention may be retained as required.
        </p>
      </PolicySection>
      <PolicySection title="Contact">
        <p>
          For questions or requests about your personal information, contact{" "}
          <a
            className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
            href="mailto:support@sarvify.in"
          >
            support@sarvify.in
          </a>
          . Our expected first response is within 24–48 hours, Monday through
          Saturday (IST).
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
