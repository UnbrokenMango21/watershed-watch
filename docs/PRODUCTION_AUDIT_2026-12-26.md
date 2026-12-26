# Production audit, December 26, 2026

Every point from an outside review by Gemini, checked against the live services, plus what that review missed. Reads were counts and settings only. No research record was changed or shown to any AI service.

## Was the site out of date?

No. Both websites sent all visitors to `build-2026-12-25-002`, built December 25 from `41896af`. The live dashboard has Download data, which exists only in that release.

Three things in the console look like an August release: the traffic settings still carry their first dates, August 14 and 17. The rollout setting named old branches. August versions stay listed with no visitors. This is the likely cause of the mistake. The ArcGIS addresses it called missing are present in the serving build.

## Verified and resolved, one part waiting to go live

| Finding | What was done |
| --- | --- |
| Automatic rollouts followed old branches. A push to one would have replaced the public site with August code | Turned off on both websites. Traffic unchanged |
| Six functions ran code from November 30 to December 15. The publisher lacked its own check that the reviewer is independent. Review itself always enforced it, and no approved record breaks the rule | Deployed |
| A visit whose automatic check failed was put back to submitted, which started the check again, without end if the fault lasted | **Merged in #106, not live yet.** It waits for the owner's yes to deploy `validateSubmittedObservation`. The fault has not happened in the last 30 days |
| No way to see what is live | `scripts/ops/live_state.mjs`, `/release.json` on each site from the next release, `scripts/ops/release_app.sh` |
| Monitoring did not notice lost public records | The six-hourly check now fails below 5 sites, 103 visits, 968 readings |

## Verified, no change needed

| Subject | Evidence |
| --- | --- |
| Database rules and indexes | Live rules equal the repository. Four indexes ready. Signed-out reads refused |
| Functions | 14 active, each with a limit on instances. 12 callable functions refuse signed-out calls |
| Secrets | Two ArcGIS secrets, one version each, read only by the function account. No downloaded service account keys. No private key in Git history |
| Backups exist | Weekly, kept 30 days, four ready. Deletion protection on |
| Public map layers | Four, query only, allowed fields only |

## Verified, waiting for the owner

| Subject | Today | Proposal | Cost or risk |
| --- | --- | --- | --- |
| Backups | Up to 7 days could be lost. No restore ever tried | Daily backups, point-in-time recovery, one restore into a separate database | Small storage cost |
| Alerts | No alert if a function fails. Spending budget not visible from here | Email alert on failures, monthly budget alert | Free or close to it |
| Ownership | One person owns the project | Add a second owner from the lab | Access change |
| Function account | Has Editor, far more than it needs | Its own account with only the needed rights | Must be tested on a copy first |
| `github-watershed-ops` account | Broad deployment rights, workflow unused | Reduce or disable | None known |
| Second sign-in step | Off | For administrators and supervisors. Needs the Identity Platform upgrade | Can be billed above a free tier. People must enroll |
| Passwords | No rule beyond Firebase's minimum | Longer minimum for new passwords | New sign-ups only, if set that way |
| App Check | Off | Watch first, enforce only when old phone builds are gone | Enforcing early locks phones out |
| Read logging | Off | Turn on for the database only | Can be costly |
| `localhost` as a sign-in domain | Allowed | Remove | Local sign-in tests stop |
| Web key | Works from any website. This is normal for Firebase, and rules protect the data | Limit it to the project's sites and services | A wrong list breaks sign-in |
| Test project | None. Production is the only project | Create one | Small cost, some setup |
| Six old visits | Two resubmitted, one submitted and three approved visits have not moved since August. Probably early tests | The lab says what they are | Records are untouched |

## Not yet verified

- Spending budget, and the exact limits on the web key. Both need a Google service that is off in this project.
- GitHub branch protection and repository secrets. Not readable from here.
- A real sign-up with a real inbox, and signed-in use by a real lab member. No account has lab access yet.
- Restoring a production backup.
- iPhone build 22 and Android build 10003 on real phones. Their code points to the same project, region and rules.
- The Wix site on its public address. It is saved, not published.
