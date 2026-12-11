import unittest

from google.genai.errors import ClientError, ServerError

from agents.llm import provider_error_code, provider_error_message


class ProviderFeedbackTests(unittest.TestCase):
    def test_wrapped_gemini_failures_give_safe_recovery_reason(self):
        cases = [
            (400, "API_KEY_INVALID", "API_KEY_INVALID"),
            (403, "PERMISSION_DENIED", "API_KEY_ACCESS_DENIED"),
            (404, "model unavailable", "MODEL_UNAVAILABLE"),
            (429, "daily quota exceeded", "API_KEY_QUOTA_EXCEEDED"),
            (429, "RESOURCE_EXHAUSTED", "API_RATE_LIMITED"),
            (503, "UNAVAILABLE", "PROVIDER_UNAVAILABLE"),
        ]
        for status, reason, expected in cases:
            with self.subTest(status=status, reason=reason):
                error_type = ServerError if status >= 500 else ClientError
                wrapped = ValueError("Document processing failed")
                wrapped.__cause__ = error_type(status, {"error": {"message": reason + " private-fixture"}})
                self.assertEqual(provider_error_code(wrapped), expected)
                message = provider_error_message(expected, wrapped)
                self.assertIn(f"Gemini (HTTP {status})", message)
                self.assertNotIn("private-fixture", message)

    def test_local_exam_limit_is_separate(self):
        self.assertIsNone(provider_error_code(ValueError("Exam processing limit reached.")))
