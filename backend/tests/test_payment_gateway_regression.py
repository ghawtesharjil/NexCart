import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.core.payment_gateway import (
    TEST_MODE_ERROR,
    _get_test_mode_credentials,
    get_razorpay_client,
)


class PaymentGatewayRegressionTests(unittest.TestCase):
    def test_gateway_refuses_live_keys_and_missing_test_configuration(self):
        configurations = (
            {},
            {
                "RAZORPAY_KEY_ID": "rzp_live_regression_only",
                "RAZORPAY_KEY_SECRET": "not-a-real-secret",
            },
            {
                "RAZORPAY_KEY_ID": "rzp_test_regression_only",
            },
        )
        for configuration in configurations:
            with self.subTest(configuration=configuration):
                with patch.dict(os.environ, configuration, clear=True):
                    with self.assertRaises(HTTPException) as unavailable:
                        _get_test_mode_credentials()
                    self.assertEqual(unavailable.exception.status_code, 503)
                    self.assertEqual(
                        unavailable.exception.detail,
                        TEST_MODE_ERROR,
                    )

    def test_client_does_not_initialize_with_live_key_prefix(self):
        with patch.dict(
            os.environ,
            {
                "RAZORPAY_KEY_ID": "rzp_live_regression_only",
                "RAZORPAY_KEY_SECRET": "not-a-real-secret",
            },
            clear=True,
        ):
            with self.assertRaises(HTTPException) as unavailable:
                get_razorpay_client()
        self.assertEqual(unavailable.exception.status_code, 503)

    def test_live_credentials_are_available_only_in_production_mode(self):
        configuration = {
            "APP_ENV": "production",
            "RAZORPAY_KEY_ID": "rzp_live_regression_only",
            "RAZORPAY_KEY_SECRET": "not-a-real-secret",
        }
        client_instance = object()
        with (
            patch.dict(os.environ, configuration, clear=True),
            patch(
                "app.core.payment_gateway.razorpay.Client",
                return_value=client_instance,
            ) as razorpay_client,
        ):
            result = get_razorpay_client()

        self.assertIs(result, client_instance)
        razorpay_client.assert_called_once_with(
            auth=(
                "rzp_live_regression_only",
                "not-a-real-secret",
            )
        )

    def test_production_mode_rejects_test_credentials(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "production",
                "RAZORPAY_KEY_ID": "rzp_test_regression_only",
                "RAZORPAY_KEY_SECRET": "not-a-real-secret",
            },
            clear=True,
        ):
            with self.assertRaises(HTTPException) as unavailable:
                get_razorpay_client()
        self.assertEqual(unavailable.exception.status_code, 503)
