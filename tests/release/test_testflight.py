import os
import unittest
from unittest.mock import patch

from scripts.testflight_identity import check_capabilities, check_distribution, check_identity


class ReleaseIdentity(unittest.TestCase):
    def setUp(self):
        self.signed = {
            "application-identifier": "TEAM.org.example.app",
            "com.apple.developer.team-identifier": "TEAM",
            "com.apple.developer.applesignin": ["Default"],
            "get-task-allow": False,
        }
        self.profile = {
            "TeamIdentifier": ["TEAM"],
            "Entitlements": {**self.signed, "beta-reports-active": True},
        }

    def validate(self):
        check_distribution(self.signed, self.profile, "TEAM", "org.example.app")

    def test_app_store_profile(self):
        self.validate()

    def test_reject_wrong_identity_or_debug(self):
        for key, value in [
            ("application-identifier", "TEAM.org.example.other"),
            ("com.apple.developer.team-identifier", "OTHER"),
            ("get-task-allow", True),
        ]:
            with self.subTest(key=key), patch.dict(self.signed, {key: value}), self.assertRaises(SystemExit):
                self.validate()

    def test_reject_non_store_profiles(self):
        for key, value in [
            ("TeamIdentifier", ["OTHER"]),
            ("ProvisionedDevices", ["example"]),
            ("ProvisionsAllDevices", True),
            ("Entitlements", {"application-identifier": "TEAM.org.example.app"}),
        ]:
            with self.subTest(key=key), patch.dict(self.profile, {key: value}), self.assertRaises(SystemExit):
                self.validate()

    def test_apple_sign_in_survives_distribution(self):
        request = {"com.apple.developer.applesignin": ["Default"]}
        check_capabilities(self.signed, request)
        with self.assertRaises(SystemExit):
            check_capabilities({}, request)
        with self.assertRaises(SystemExit):
            check_capabilities(self.signed, {})

    @patch.dict(os.environ, BUNDLE_ID="org.example.app", EXPECTED_VERSION="1.0.0", EXPECTED_BUILD="21")
    def test_exact_build_and_bundle(self):
        info = {"CFBundleIdentifier": "org.example.app", "CFBundleShortVersionString": "1.0.0", "CFBundleVersion": "21"}
        check_identity(info)
        for key in info:
            with self.subTest(key=key), self.assertRaises(SystemExit):
                check_identity({**info, key: "unreviewed"})
