# Phase 6 Schema Findings

Audit target: marketnest_reconciliation_test

Confirmed absent from query results:
- coupon_redemptions.status
- orders.subtotal_amount

These are observations from the schema audit, not authorization to modify the database.

Next:
- Inspect the complete coupon_redemptions definition.
- Inspect the complete orders definition.
- Compare against migration SQL and ORM models.
- Determine safe historical data handling.
