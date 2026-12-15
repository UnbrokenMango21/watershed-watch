#!/usr/bin/env python3
"""Preserve capabilities during archive staging. Require Apple distribution signing before upload."""

import argparse
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def run(*args):
    return subprocess.check_output(args)


def load(path):
    return plistlib.loads(path.read_bytes())


def check_identity(info):
    for key, name in (("CFBundleIdentifier", "BUNDLE_ID"),
                      ("CFBundleShortVersionString", "EXPECTED_VERSION"),
                      ("CFBundleVersion", "EXPECTED_BUILD")):
        require(info.get(key) == os.environ[name], f"Unexpected {key}")


def read_entitlements(app):
    return plistlib.loads(run("codesign", "-d", "--entitlements", "-", "--xml", app))


def check_capabilities(actual, requested):
    require(requested.get("com.apple.developer.applesignin") == ["Default"],
            "Sign in with Apple must be declared by the release target")
    for key, value in requested.items():
        require(actual.get(key) == value, f"Missing or changed capability: {key}")


def stage(archive, entitlements):
    # An ephemeral CI runner has no development identity. Preserve the target's
    # entitlement request in a local signature so Xcode can sign it at export.
    # No staging signature is a distribution identity or eligible for upload.
    properties = load(archive / "Info.plist")["ApplicationProperties"]
    check_identity(properties)
    require(properties["ApplicationPath"] == "Applications/PAWatershedWatch.app", "Unexpected archive")
    app = archive / "Products" / properties["ApplicationPath"]
    check_identity(load(app / "Info.plist"))
    require(not (app / "embedded.mobileprovision").exists(), "Expected an unsigned archive")
    require(not list(app.rglob("*.appex")), "Review extension capabilities before staging")
    requested = load(entitlements)
    for framework in sorted((app / "Frameworks").glob("*.framework")):
        run("codesign", "--force", "--sign", "-", "--timestamp=none", framework)
    run("codesign", "--force", "--sign", "-", "--timestamp=none", "--entitlements", entitlements,
        "--generate-entitlement-der", app)
    run("codesign", "--verify", "--strict", "--deep", app)
    check_capabilities(read_entitlements(app), requested)
    print("Archive identity and requested capabilities verified. Distribution signature still required.")


def check_distribution(signed, profile, team, bundle):
    identifier = team + "." + bundle
    require(signed.get("application-identifier") == identifier, "Wrong signed application ID")
    require(signed.get("com.apple.developer.team-identifier") == team, "Wrong signing team")
    require(profile.get("TeamIdentifier") == [team], "Wrong provisioning team")
    approved = profile["Entitlements"]
    require(approved.get("application-identifier") == identifier, "Wrong provisioning application ID")
    require(not signed.get("get-task-allow") and not approved.get("get-task-allow"),
            "Debug signing is forbidden")
    require(not profile.get("ProvisionedDevices") and not profile.get("ProvisionsAllDevices"),
            "A device or enterprise profile cannot be used for TestFlight")
    require(approved.get("beta-reports-active") is True, "Missing App Store provisioning")


def verify(ipa, entitlements):
    with tempfile.TemporaryDirectory() as work:
        run("ditto", "-x", "-k", ipa, work)
        apps = list((Path(work) / "Payload").glob("*.app"))
        require(len(apps) == 1, "Expected a single application")
        app = apps[0]
        check_identity(load(app / "Info.plist"))
        run("codesign", "--verify", "--deep", "--strict", app)
        info = subprocess.run(["codesign", "-dvv", app], check=True, capture_output=True, text=True).stderr
        require("Authority=Apple Distribution:" in info or "Authority=iPhone Distribution:" in info,
                "Missing Apple distribution identity")
        signed = read_entitlements(app)
        check_capabilities(signed, load(entitlements))
        profile = plistlib.loads(run("security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
        check_distribution(signed, profile, os.environ["APPLE_TEAM_ID"], os.environ["BUNDLE_ID"])
        print("Verified Apple distribution signature, team, build, profile and Sign in with Apple.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("stage", "verify"))
    parser.add_argument("path", type=Path)
    parser.add_argument("entitlements", type=Path)
    args = parser.parse_args()
    if args.mode == "stage":
        stage(args.path, args.entitlements)
    else:
        verify(args.path, args.entitlements)
