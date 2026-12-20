import unittest
from unittest.mock import Mock, patch

from tiktok_account import AccountError, AccountSession, LOGIN_URL, ROOM_INFO_URL, select_authorized_stream


HLS = "https://pull-hls-example.tiktokcdn.com/live/stream.m3u8?temporary_token=fictional"
FLV = "https://pull-flv-example.tiktokcdn-eu.com/live/stream.flv"


def room_info(**room):
    return {
        "status_code": 0,
        "data": {"status": 2, "title": "Test LIVE", **room},
    }


class AccountMetadataTests(unittest.TestCase):
    def test_selects_secure_hls(self):
        response = room_info(stream_url={"hls_pull_url": HLS, "flv_pull_url": {"HD": FLV}})
        self.assertEqual(select_authorized_stream(response), {"url": HLS, "title": "Test LIVE"})

    def test_flv_fallback(self):
        response = room_info(stream_url={"flv_pull_url": {"HD": FLV}})
        self.assertEqual(select_authorized_stream(response)["url"], FLV)

    def test_sdk_variant(self):
        response = room_info(stream_url={
            "live_core_sdk_data": {
                "pull_data": {"stream_data": '{"data":{"sd":{"main":{"hls":"' + HLS + '"}}}}'}
            }
        })
        self.assertEqual(select_authorized_stream(response)["url"], HLS)

    def test_access_denied_cannot_return_stream(self):
        response = room_info(stream_url={"hls_pull_url": HLS})
        response["status_code"] = 4003110
        with self.assertRaises(AccountError):
            select_authorized_stream(response)

    def test_not_live(self):
        with self.assertRaises(AccountError):
            select_authorized_stream(room_info(status=4, stream_url={"hls_pull_url": HLS}))

    def test_unsafe_urls_rejected(self):
        for value in [
            "https://tiktokcdn.com.invalid.example/live/stream.m3u8",
            "https://127.0.0.1/live/stream.m3u8",
            "https://tiktokcdn.com:8765/live/stream.m3u8",
            "https://name:password@tiktokcdn.com/live/stream.m3u8",
            "http://tiktokcdn.com/live/stream.m3u8",
            "https://tiktokcdn.com/live/index.html",
            "https://tiktokcdn.com/live/index.m3u8\n",
        ]:
            with self.subTest(value=value), self.assertRaises(AccountError):
                select_authorized_stream(room_info(stream_url={"hls_pull_url": value}))

    def test_rejects_malformed_metadata(self):
        for payload in [None, [], {}, {"data": {}}, {"status_code": 0, "data": {}}]:
            with self.subTest(payload=payload), self.assertRaises(AccountError):
                select_authorized_stream(payload)


class AccountSessionTests(unittest.TestCase):
    def test_sandbox_login_has_clear_user_run_remediation(self):
        account = AccountSession()
        with patch.dict("os.environ", {"CODEX_SANDBOX_NETWORK_DISABLED": "1"}):
            with self.assertRaisesRegex(AccountError, "Start-Live-Viewer.cmd"):
                account._login(0)
        self.assertIsNone(account._context)
        self.assertIsNone(account._profile)
        account.close()

    def test_requires_explicit_login_and_valid_identifier(self):
        account = AccountSession()
        try:
            with self.assertRaises(AccountError):
                account.resolve("@example")
            with self.assertRaises(AccountError):
                account.resolve("https://example.invalid/")
            with self.assertRaises(AccountError):
                account.start_login("not-an-email")
            self.assertEqual(account.status()["state"], "idle")
        finally:
            account.close()

    def test_direct_room_request_only(self):
        account = AccountSession()
        context = Mock()
        page = Mock(url="https://www.tiktok.com/foryou")
        context.pages = [page]
        response = context.request.get.return_value
        response.status = 200
        response.json.return_value = room_info(stream_url={"hls_pull_url": HLS})
        account._context = context
        result = account._resolve("example", 0)
        self.assertEqual(result["url"], HLS)
        context.request.get.assert_called_once_with(
            ROOM_INFO_URL,
            params={"aid": "1988", "unique_id": "example"},
            headers={"Referer": "https://www.tiktok.com/"},
            timeout=12000,
            max_redirects=0,
        )
        response.dispose.assert_called_once()
        context.cookies.assert_not_called()
        page.goto.assert_not_called()
        account._cleanup()
        context.close.assert_called_once()

    def test_http_refusal_not_retrieved_or_retried(self):
        account = AccountSession()
        context = Mock()
        context.pages = [Mock(url="https://www.tiktok.com/")]
        context.request.get.return_value.status = 403
        account._context = context
        with self.assertRaises(AccountError):
            account._resolve("example", 0)
        context.request.get.assert_called_once()
        context.request.get.return_value.json.assert_not_called()
        context.cookies.assert_not_called()
        account._cleanup()

    def test_still_on_login_does_not_request_metadata(self):
        account = AccountSession()
        context = Mock()
        context.pages = [Mock(url=LOGIN_URL)]
        account._context = context
        with self.assertRaises(AccountError):
            account._resolve("example", 0)
        context.request.get.assert_not_called()
        account._cleanup()

    def test_email_prefill_only_on_official_login_path(self):
        page = Mock(url="https://www.tiktok.com/login/phone-or-email/email")
        page.locator.return_value.first.is_visible.return_value = True
        AccountSession._prefill_email(page, "fictional@example.invalid")
        page.locator.return_value.first.fill.assert_called_once_with("fictional@example.invalid", timeout=3500)
        page.locator.return_value.first.press.assert_not_called()
        page.locator.return_value.first.click.assert_not_called()
        for url in [
            "https://www.tiktok.com.example.invalid/login/phone-or-email/email",
            "https://www.tiktok.com/foryou",
            "http://www.tiktok.com/login/phone-or-email/email",
        ]:
            other_page = Mock(url=url)
            AccountSession._prefill_email(other_page, "fictional@example.invalid")
            other_page.locator.assert_not_called()

    def test_worker_lifecycle_is_lazy_and_resolves_on_owner_thread(self):
        account = AccountSession()
        self.assertIsNone(account._thread)

        def fake_login(generation, email=None):
            account._set_status("ready", "Test ready", generation)

        def fake_resolve(username, generation):
            return {"url": HLS}

        with patch.object(account, "_login", side_effect=fake_login), patch.object(
            account, "_resolve", side_effect=fake_resolve
        ):
            account.start_login()
            # Use a queued request to prove command serialization without running a browser.
            with account._lock:
                # The mocked login may not have run yet; in either case the
                # subsequent resolve command gets processed after the login command.
                account._state = "login_required"
            self.assertEqual(account.resolve("example"), {"url": HLS})
            account.logout()
        account.close()
        self.assertFalse(account._thread.is_alive())


if __name__ == "__main__":
    unittest.main()
