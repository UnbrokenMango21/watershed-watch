# Handover and long-term operation

How the lab can own and run Watershed Watch after Parth leaves. Nothing here has been transferred. Facts checked December 26, 2026. [Audit](PRODUCTION_AUDIT_2026-12-26.md).

Status words: **VERIFIED** (read from the live service), **FIXED** (changed and live), **TESTED** (passes tests, not live), **BLOCKED** (cannot be reached or done from here), **OWNER DECISION**.

## 1. Who holds what

| Service | Today | Status |
| --- | --- | --- |
| Firebase and Google Cloud project | One person is the only owner. Five service accounts, none with a downloaded key | VERIFIED |
| GitHub repository | A personal account. Public, MIT license | VERIFIED |
| GitHub collaborators, branch protection, secrets | | BLOCKED, not readable from here |
| ArcGIS items, Apple, Google Play, Cloudflare, Wix | Personal accounts, as the project records say | BLOCKED, the owner confirms each |
| Recovery email and phone of each account | | BLOCKED, only the holder can see them |

Correction to the Gemini review: if the GitHub account closed, the websites would keep running. Releases are sent from a computer, not pulled from GitHub. What would stop is releasing and the automatic checks.

### Order of transfer

Do one step at a time. Finish its check before the next. Keep the old holder until the last step.

| Step | Action | Check | Risk |
| --- | --- | --- | --- |
| 1 | The lab names a responsible person and a second one, with a shared lab mailbox for notices | Both can read the mailbox | None |
| 2 | Add the responsible person as a second Firebase owner. Parth stays | They open the project and see both websites | They can change anything |
| 3 | Add the lab mailbox as a contact for billing and security | A test notice arrives | None |
| 4 | Move billing to a university account, if the university agrees | Next invoice goes there. Websites still answer | If billing stops, everything stops. Never remove the old one first |
| 5 | Create a GitHub organization for the lab, two owners. Transfer the repository there | Checks pass on a small change. Old links redirect | Actions secrets and app connections need checking |
| 6 | ArcGIS: second administrator for the items and the publishing sign-in | `node scripts/ops/public_monitor.mjs` passes | A changed sign-in stops new publications, not the public map |
| 7 | Domain, Wix, Apple and Google Play: add the lab, then change the holder | Site opens. Next test build installs | Apple transfer has its own conditions. Ask Apple first |
| 8 | A lab member releases a small change using only the runbook | They finish without Parth | This is the real test |
| 9 | Parth's access is reduced, by the lab, on a date both agree | The monitor and one release still work | Do last |

Moving the Google project into a Penn State organization is possible but needs Penn State IT. Their rules could then restrict sharing or services. Ask before step 4, and do not move it during field season.

## 2. Phone versions and data formats

All three formats are accepted by the live rules. The Gemini review said older formats are rejected. They are not.

| App | Build | Writes | First visits | Corrections |
| --- | --- | --- | --- | --- |
| iPhone | 17 and older | 0.1.0 | Accepted | Refused |
| iPhone | 18 to 20 | 0.3.0 | Accepted | Refused |
| iPhone | 21 (in testing), 22 (next) | 0.3.0 | Accepted | Accepted |
| Android | 10000 and 10001 | 0.3.0 from November 28 | Accepted | Refused |
| Android | 10002, 10003 (next) | 0.3.0 | Accepted | Accepted |

- A visit waiting on a phone keeps the format it was recorded in, also after an update. Records are never rewritten to a newer format.
- Water oxidation potential is no longer collected. Old values stay and still publish.
- **TESTED, not live:** both apps ask Firebase Remote Config for the oldest supported build and show a notice below it. They never block recording. Minimums: iPhone 21, Android 10002, in `firebase/remoteconfig.template.json`.
- The notice first exists in builds 22 and 10003. Older ones must be reached by message, or by expiring them in TestFlight.
- To raise a minimum: change the template, have it reviewed, then deploy only `remoteconfig`. Raise it only after the newer build is available to everyone.
- **OWNER DECISION:** turn on Remote Config and publish the template. No charge. It uses an installation number, so the privacy answers in both stores must mention it before builds with it go out.

## 3. App Check

**VERIFIED:** the service is off. The phone apps already contain it, App Attest on iPhone and Play Integrity on Android, with a debug version for development. The website does not contain it.

Turning on enforcement today would lock out every person on the web.

| Stage | What | Go on when |
| --- | --- | --- |
| 1 | Turn on the service. Register both apps and the workspace. Enforce nothing | Registration shows for all three |
| 2 | Add the web part, and send the App Check header on the iPhone's direct server calls, which it lacks today. Add Apple's App Attest capability, also missing, and make a new signing profile | Tests pass, builds are out |
| 3 | Watch for four weeks, including a real field week | Nearly all requests are verified, and the rest are explained |
| 4 | Enforce on the database | No one reports a refusal for a week |
| 5 | Enforce on functions | As above |

Emulators need no registration. Developers use debug tokens, kept private. There is no staging project, so stage 1 would be in production, but it changes nothing for users. To undo stage 4 or 5, turn enforcement off.

## 4. Sign-in protection

**VERIFIED:** second step off, account existence is not revealed at sign-in, Google and Apple work, roles are set only by the server and checked on each call.

| Step | Who | Cost |
| --- | --- | --- |
| Use Google or Apple sign-in for administrators and supervisors, with two-step verification on that account | Now, no change needed | None |
| Upgrade to Identity Platform. Offer an authenticator app to administrators and supervisors. Require it after all have enrolled | Volunteers unaffected | Free below 50,000 monthly users for the sign-in methods in use. Text messages cost, so use authenticator apps |

A person who loses their second step needs an administrator who still has theirs. So enroll two administrators before requiring it.

## 5. Warnings and spending

**VERIFIED:** in the last 30 days, 203 publisher errors, all from the bulk publication on November 30, with the last at 20:01 UTC. The publisher tried again and all 103 visits were published. No other function failed. The database had 32,126 reads and 7,582 writes. See it any time: `node scripts/ops/usage.mjs`.

**VERIFIED:** no failure alerts, uptime alerts in Google Cloud, or readable budget. The public monitor on GitHub runs every six hours and emails its owner.

**FIXED:** a failed automatic check is retried for up to an hour, then stops, live since December 26. After that the visit stays submitted, with the failure in its history and an error in the log saying the check gave up. Nobody is told today, which is why alert 2 matters. To undo, deploy only `validateSubmittedObservation` from `41896af`. That brings the endless repeat back.

Proposed, each to the lab mailbox:

1. Monthly budget with notices at 50, 80 and 100 percent. It warns. It does not stop spending.
2. Alert when `publishApprovedObservation` or `validateSubmittedObservation` fails.
3. Alert when the public site stops answering.

Do not use a spending cap on functions. It pauses them for the rest of the month, so visits would stop being checked and published.

## 6. App crashes

**VERIFIED:** no Crashlytics, Performance Monitoring or push in either app. The iPhone release sends its symbols to Apple, and the Android release is minified, with the mapping saved at release. So App Store Connect and Play Console can show readable crashes without another service.

Recommendation: use those two first. Add Crashlytics only if testers report crashes they cannot explain, because it adds a data collection statement in both stores. Push needs an Apple key and an owner.

## 7. Yearly calendar

| When | What |
| --- | --- |
| Every week | Someone opens the workspace and reads the monitor result |
| Every month | `node scripts/ops/usage.mjs` and the invoice |
| Every three months | `node scripts/ops/live_state.mjs`. Restore practice into a separate database, once approved |
| Every six months | Review who has access |
| Every year | Domain, Apple membership, ArcGIS license, Node version. A second person does one release |
