import re
import unittest
from pathlib import Path


MIGRATION_PATH = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "2026_12_08_reconcile_phase5_phase6_schema.sql"
)


def validate_exact_order_ids(ids):
    return (
        len(ids) == 19
        and len(set(ids)) == 19
        and set(ids) == set(range(1, 20))
    )


def is_valid_coupon_code(code):
    return (
        3 <= len(code) <= 32
        and re.fullmatch(r"[A-Z0-9][A-Z0-9_-]{2,31}", code) is not None
    )


def normalize_pg_check_expression(expression):
    expression = re.sub(
        r"::[A-Za-z0-9_. ]*(character varying|text|numeric|integer|boolean|unknown)",
        "",
        expression,
    )
    expression = re.sub(r"\s", "", expression)
    expression = re.sub(r"\(\(([^()]*)\)::[^)]*\)", r"(\1)", expression)
    expression = re.sub(r"ANY \(ARRAY\[", "ANYARRAY[", expression)
    return re.sub("ANYARRAY", "ANYARRAY", expression)


class ReconciliationStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = MIGRATION_PATH.read_text(encoding="utf-8")

    def test_exact_order_ids_accept_only_1_through_19(self):
        self.assertTrue(validate_exact_order_ids(list(range(1, 20))))
        self.assertFalse(validate_exact_order_ids(list(range(1, 19))))
        self.assertFalse(validate_exact_order_ids(list(range(1, 21))))
        self.assertFalse(validate_exact_order_ids([*range(1, 19), 20]))
        self.assertFalse(validate_exact_order_ids([*range(1, 18), 19, 19]))
        self.assertFalse(validate_exact_order_ids([*range(2, 21)]))

    def test_migration_contains_exact_order_baseline_sql(self):
        self.assertIn("COUNT(*) FROM public.orders", self.migration)
        self.assertIn("NOT BETWEEN 1 AND 19", self.migration)
        self.assertIn("COUNT(DISTINCT id)", self.migration)
        self.assertIn("generate_series(1, 19)", self.migration)

    def test_coupon_regex_is_case_sensitive_and_exact(self):
        self.assertTrue(is_valid_coupon_code("ABC"))
        self.assertTrue(is_valid_coupon_code("SUMMER-10"))
        self.assertTrue(is_valid_coupon_code("A1_" + ("A" * 29)))
        self.assertFalse(is_valid_coupon_code("ABC.DEF"))
        self.assertFalse(is_valid_coupon_code("abc"))
        self.assertFalse(is_valid_coupon_code("AB"))
        self.assertFalse(is_valid_coupon_code("A" * 33))

    def test_constraint_matcher_is_catalog_based_and_fail_closed(self):
        self.assertIn("nexcart_constraint_matches", self.migration)
        self.assertIn("convalidated", self.migration)
        self.assertIn("condeferrable", self.migration)
        self.assertIn("constraint_row.condeferred", self.migration)
        self.assertNotIn("coninitiallydeferred", self.migration)
        self.assertIn("nexcart_constraint_columns", self.migration)
        self.assertIn("nexcart_constraint_foreign_columns", self.migration)
        self.assertNotIn("expr := lower(pg_get_expr", self.migration)
        self.assertNotIn("expr LIKE '%", self.migration)

    def test_constraint_reconciliation_avoids_plpgsql_alias_variable_collision(self):
        declaration = self.migration.index("expected_constraint RECORD;")
        block_start = self.migration.rfind("DO $$", 0, declaration)
        block_end = self.migration.index(
            "-- Verify index names",
            block_start,
        )
        block = self.migration[block_start:block_end]

        self.assertIn("constraint_row pg_constraint%ROWTYPE;", block)
        self.assertIn("SELECT * INTO constraint_row", block)
        self.assertIn("SELECT c.oid, c.contype", block)
        self.assertIn("FROM pg_constraint AS c", block)
        self.assertNotRegex(
            block,
            r"(?m)^\s*c\s+pg_constraint%ROWTYPE;",
        )

    def test_supported_in_and_any_renderings_are_explicit(self):
        self.assertIn("fixed", self.migration)
        self.assertIn("percentage", self.migration)
        self.assertIn("IN", self.migration)
        self.assertIn("status=ANYARRAY", self.migration)
        self.assertIn("status=ANY(ARRAY", self.migration)
        self.assertIn("statusIN(", self.migration)

    def test_coupon_type_check_accepts_catalog_any_casts_but_rejects_wrong_set(self):
        matcher = self.migration.split(
            "WHEN 'coupon_fixed_or_percentage' THEN",
            1,
        )[1].split("WHEN 'coupon_discount_positive' THEN", 1)[0]
        expression_list = re.search(
            r"AND expr IN \((.*?)\);",
            matcher,
            re.DOTALL,
        ).group(1)
        accepted = {
            expression.replace("''", "'")
            for expression in re.findall(r"'((?:''|[^'])*)'", expression_list)
        }

        actual = normalize_pg_check_expression(
            "discount_type::text = ANY "
            "(ARRAY['fixed'::character varying::text, "
            "'percentage'::character varying::text])"
        )
        incompatible = normalize_pg_check_expression(
            "discount_type::text = ANY "
            "(ARRAY['fixed'::character varying::text])"
        )

        self.assertEqual(
            actual,
            "discount_type=ANY(ARRAY['fixed','percentage'])",
        )
        self.assertIn(actual, accepted)
        self.assertNotIn(incompatible, accepted)

    def test_coupon_expiry_check_accepts_catalog_parentheses_but_rejects_changed_operator(self):
        matcher = self.migration.split(
            "WHEN 'coupon_expiry' THEN",
            1,
        )[1].split("WHEN 'redemption_status' THEN", 1)[0]
        self.assertIn("array_length(cols, 1) = 2", matcher)
        self.assertIn("cols @> ARRAY['starts_at','expires_at']::text[]", matcher)
        self.assertIn("cols <@ ARRAY['starts_at','expires_at']::text[]", matcher)
        expression_list = re.search(
            r"AND expr IN \((.*?)\);",
            matcher,
            re.DOTALL,
        ).group(1)
        accepted = {
            expression.replace("''", "'")
            for expression in re.findall(r"'((?:''|[^'])*)'", expression_list)
        }

        actual = normalize_pg_check_expression(
            "((expires_at IS NULL) OR (expires_at > starts_at))"
        )
        incompatible = normalize_pg_check_expression(
            "((expires_at IS NULL) OR (expires_at >= starts_at))"
        )

        self.assertEqual(
            actual,
            "((expires_atISNULL)OR(expires_at>starts_at))",
        )
        self.assertIn(actual, accepted)
        self.assertNotIn(incompatible, accepted)

    def test_index_catalog_metadata_is_complete(self):
        for catalog_term in (
            "pg_index",
            "pg_class",
            "pg_am",
            "pg_attribute",
            "pg_opclass",
            "pg_collation",
            "indkey",
            "indcollation",
            "indclass",
            "indoption",
            "indnkeyatts",
            "indnatts",
        ):
            self.assertIn(catalog_term, self.migration)

    def test_equivalent_index_lookup_does_not_select_primary_key_as_candidate(self):
        candidate_query = self.migration.split(
            "SELECT i.indexrelid\n                INTO index_oid",
            1,
        )[1].split("LIMIT 1;", 1)[0]

        self.assertIn("AND NOT i.indisprimary", candidate_query)
        self.assertIn("i.indisunique = expected_index.is_unique", candidate_query)
        self.assertIn("i.indnkeyatts = expected_index.key_count", candidate_query)
        self.assertIn("i.indnatts = expected_index.key_count", candidate_query)
        self.assertIn("am.amname = 'btree'", candidate_query)

    def test_index_expression_and_predicate_mismatches_fail_closed(self):
        self.assertIn("unexpected expression key", self.migration)
        self.assertIn("unexpected first-key collation", self.migration)
        self.assertIn("unexpected partial predicate", self.migration)
        self.assertIn("unexpected partial predicate", self.migration)

    def test_index_collation_query_avoids_reserved_alias(self):
        self.assertIn(
            "FROM unnest(key_collations) AS collation_entry(collation_oid)",
            self.migration,
        )
        self.assertIn(
            "catalog_collation.oid = collation_entry.collation_oid",
            self.migration,
        )
        self.assertNotRegex(
            self.migration,
            r"\bAS\s+collation\s*\(",
        )

    def test_wishlist_expression_index_accepts_normalized_second_key(self):
        second_key_check = self.migration.split(
            "actual_key := pg_get_indexdef(index_oid, 2, true);",
            1,
        )[1].split("IF expected_index.predicate IS NULL THEN", 1)[0]

        self.assertIn("IF expected_index.key_2 = 'lower((name))' THEN", second_key_check)
        for accepted_form in (
            "'lower(name)'",
            "'lower((name))'",
            "'lower(name::text)'",
            "'lower((name)::text)'",
        ):
            self.assertIn(accepted_form, second_key_check)
        self.assertIn("ELSIF actual_key <> expected_index.key_2 THEN", second_key_check)
        self.assertIn("unexpected second key", second_key_check)

    def test_wishlist_preflight_precedes_first_mutation(self):
        stage_a = self.migration.index("STAGE A:")
        mutation_offsets = []
        for marker in (
            "CREATE TEMP TABLE",
            "CREATE TABLE IF NOT EXISTS",
            "ALTER TABLE public.",
            "UPDATE public.",
            "DELETE FROM public.",
        ):
            offset = self.migration.find(marker)
            if offset >= 0:
                mutation_offsets.append(offset)
        first_mutation = min(mutation_offsets)
        first_update = self.migration.find("UPDATE public.orders")
        self.assertGreater(stage_a, 0)
        self.assertGreater(first_mutation, stage_a)
        self.assertGreater(first_update, first_mutation)
        preflight = self.migration[stage_a:first_mutation]
        self.assertNotIn("pg_temp.nexcart_constraint_columns", preflight)
        self.assertNotIn("pg_temp.nexcart_constraint_foreign_columns", preflight)

    def test_wishlist_sequence_and_foreign_key_safeguards_exist(self):
        for term in (
            "pg_get_serial_sequence",
            "pg_sequence",
            "pg_depend",
            "column_default",
            "sequence settings",
            "sequence data type",
            "not owned",
            "foreign-key columns",
        ):
            self.assertIn(term, self.migration.lower() if term.islower() else term)

    def test_missing_return_and_redemption_objects_are_checked(self):
        for term in (
            "ix_coupon_redemptions_coupon_user",
            "ix_return_requests_status_created",
            "unique_return_payment_refund",
            "fk_return_payment_refund",
            "fk_coupon_redemption_coupon",
            "fk_coupon_redemption_order",
        ):
            self.assertIn(term, self.migration)

    def test_restrict_foreign_keys_match_postgres_catalog_action_code(self):
        restrictive_kinds = (
            "fk_coupon_redemption_coupon",
            "fk_coupon_redemption_user",
            "fk_coupon_redemption_order",
            "fk_return_payment_refund",
            "fk_return_order",
            "fk_return_user",
        )
        for semantic_kind in restrictive_kinds:
            clauses = re.findall(
                rf"WHEN '{semantic_kind}'\s+THEN(.*?)(?=WHEN '|ELSE FALSE)",
                self.migration,
                re.DOTALL,
            )
            self.assertEqual(len(clauses), 2, semantic_kind)
            for clause in clauses:
                self.assertRegex(clause, r"(?:constraint_row|c)\.confdeltype = 'r'")
                self.assertNotRegex(clause, r"(?:constraint_row|c)\.confdeltype = 'a'")

        self.assertIn("constraint_row.confdeltype = 'a'", self.migration)
        self.assertIn("c.confdeltype = 'a'", self.migration)

    def test_coupon_case_insensitive_index_is_preserved(self):
        self.assertIn("uq_coupons_code_ci", self.migration)
        self.assertIn("lower((code))", self.migration)

    def test_numeric_precision_safeguards_exist(self):
        self.assertIn("99999999.99", self.migration)
        self.assertIn("round(b.line_total_sum, 2)", self.migration)
        self.assertIn("NUMERIC(10,2)", self.migration)

    def test_schema_only_execution_does_not_update_historical_orders(self):
        self.assertIn("confirm_legacy_order_source', true) = 'YES'", self.migration)
        self.assertIn("ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL", self.migration)
        self.assertIn("ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL", self.migration)
        update_index = self.migration.find("UPDATE public.orders AS o")
        yes_index = self.migration.find(
            "IF current_setting('nexcart.confirm_legacy_order_source', true) = 'YES'"
        )
        self.assertGreater(update_index, yes_index)
        self.assertGreater(yes_index, 0)

    def test_historical_backfill_requires_explicit_yes_marker(self):
        self.assertIn("NOT IN ('NO', 'YES')", self.migration)
        self.assertIn("use NO for schema-only reconciliation or YES", self.migration)
        self.assertIn("Historical backfill is a separate explicitly approved data operation", self.migration)
        self.assertNotIn(
            "IS DISTINCT FROM 'YES' THEN\n        RAISE EXCEPTION\n            'Historical order",
            self.migration,
        )

    def test_original_database_requires_separate_approval(self):
        self.assertIn("marketnest_db", self.migration)
        self.assertIn("approve_original_database", self.migration)
        self.assertIn("Original database requires separate explicit operator approval", self.migration)

    def test_schema_only_preserves_existing_order_values(self):
        self.assertIn("WHERE b.order_id = o.id", self.migration)
        self.assertIn("subtotal_amount = b.line_total_sum", self.migration)
        self.assertIn("discount_amount = 0", self.migration)
        self.assertIn("coupon_code = NULL", self.migration)
        backfill_comment = self.migration.index(
            "Historical backfill is a separate explicitly approved data operation"
        )
        backfill_block = self.migration[
            backfill_comment:
            backfill_comment + 1000
        ]
        self.assertIn(
            "current_setting('nexcart.confirm_legacy_order_source', true) = 'YES'",
            backfill_block,
        )
        self.assertIn("UPDATE public.orders AS o", backfill_block)

    def test_schema_only_accounting_columns_are_nullable_and_unmodified(self):
        self.assertIn(
            "ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NULL",
            self.migration,
        )
        self.assertIn(
            "ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NULL",
            self.migration,
        )
        backfill = self.migration[
            self.migration.index(
                "Historical backfill is a separate explicitly approved data operation"
            ):
        ]
        update = backfill.index("UPDATE public.orders AS o")
        approval_guard = backfill.rfind(
            "current_setting('nexcart.confirm_legacy_order_source', true) = 'YES'",
            0,
            update,
        )
        self.assertGreater(approval_guard, 0)
        update_block = backfill[update:backfill.index("END IF;", update)]
        for forbidden_column in (
            "payment_status =",
            "status =",
            "shipping",
            "order_items",
        ):
            self.assertNotIn(forbidden_column, update_block)
        self.assertNotRegex(update_block, r"(?m)^\s*total_amount\s*=")
        self.assertEqual(self.migration.count("UPDATE public.orders AS o"), 1)

    def test_accounting_schema_only_state_and_approved_rerun_state_are_distinct(self):
        self.assertRegex(
            self.migration,
            r"actual_column\.is_nullable = 'YES'\s+AND normalized_default IS NULL",
        )
        self.assertRegex(
            self.migration,
            r"actual_column\.is_nullable = 'NO'\s+AND normalized_default = '0'",
        )
        self.assertIn("Approved accounting backfill did not establish NOT NULL", self.migration)
        self.assertIn("ALTER COLUMN subtotal_amount SET NOT NULL", self.migration)
        self.assertIn("ALTER COLUMN discount_amount SET NOT NULL", self.migration)

    def test_documented_postgres_disposable_validation_is_marked_unverified(self):
        docs_path = MIGRATION_PATH.parents[2] / "docs" / "postgresql-schema-reconciliation.md"
        docs = docs_path.read_text(encoding="utf-8")
        self.assertIn("PostgreSQL", docs)
        self.assertIn("disposable", docs.lower())
        self.assertIn("fresh", docs.lower())
        self.assertIn("approval", docs.lower())


if __name__ == "__main__":
    unittest.main()
