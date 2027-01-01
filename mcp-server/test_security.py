import unittest
from unittest.mock import patch

import main


class RateLimitTests(unittest.TestCase):
    def setUp(self):
        with main._rate_limit_lock:
            main._user_request_times.clear()

    def test_allows_requests_up_to_limit(self):
        for _ in range(main._RATE_LIMIT_MAX_REQUESTS):
            main._enforce_user_rate_limit("teacher-1")

    def test_rejects_request_over_limit(self):
        for _ in range(main._RATE_LIMIT_MAX_REQUESTS):
            main._enforce_user_rate_limit("teacher-1")
        with self.assertRaises(main.SupabaseRequestError) as caught:
            main._enforce_user_rate_limit("teacher-1")
        self.assertEqual(caught.exception.status, 429)

    def test_limits_are_separate_per_user(self):
        for _ in range(main._RATE_LIMIT_MAX_REQUESTS):
            main._enforce_user_rate_limit("teacher-1")
        main._enforce_user_rate_limit("teacher-2")


class _FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _size=-1):
        return self.payload


class ResponseSizeTests(unittest.TestCase):
    @patch("main._supabase_settings", return_value=("https://example.supabase.co", "public-key"))
    @patch("main.urlopen")
    def test_rejects_oversized_upstream_response(self, mocked_urlopen, _settings):
        mocked_urlopen.return_value = _FakeResponse(b"x" * (2 * 1024 * 1024 + 1))
        with self.assertRaises(main.SupabaseRequestError) as caught:
            main._request_json("rest/v1/example", "user-token")
        self.assertEqual(caught.exception.status, 502)

    @patch("main._supabase_settings", return_value=("https://example.supabase.co", "public-key"))
    @patch("main.urlopen")
    def test_accepts_small_json_response(self, mocked_urlopen, _settings):
        mocked_urlopen.return_value = _FakeResponse(b'{"ok":true}')
        self.assertEqual(main._request_json("rest/v1/example", "user-token"), {"ok": True})


if __name__ == "__main__":
    unittest.main()
