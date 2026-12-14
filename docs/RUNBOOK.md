# Watershed Watch runbook

For whoever keeps Watershed Watch running. Most months need about two hours. Anything marked
**Owner approval** changes accounts, permissions or data, so the project owner (or the lab admin
who inherits the accounts) says yes first.

Where things live:

| What | Where |
| --- | --- |
| Website and public dashboard | https://watershedwatch.app (App Hosting backend `public-dashboard-dev`) |
| Review console | https://review.watershedwatch.app (App Hosting backend `qc-console-dev`) |
| Data and accounts | Firebase project `central-pa-watershed-dev` (Firestore, Authentication, Functions) |
| Published readings | ArcGIS Online public views `Central_PA_Watershed_Public_{Sites,Observations,Measurements,Latest}` |
| iPhone app | App Store Connect app 6800149959, bundle `org.centralpawatershed.mobile`, TestFlight |
| Android app | Google Play package `org.watershed.pawatershedwatch`, internal testing |
| Code | GitHub `UnbrokenMango21/watershed-watch` (renamed from `watershed-water-quality-dashboard` in December 2026; old links redirect). `main` is what should be live. |

## Every month (about two hours)

1. **Public safety check.** Open Actions → "Public safety and uptime". Every run should be green. A red run means a public view showed an unexpected field, gained an editing capability, or a site stopped answering. Run `node scripts/ops/public_monitor.mjs` locally to see the same report.
2. **Review queue.** Open the review console. Nothing should wait more than two weeks. The Calendar page shows sites nobody has visited recently.
3. **App builds.** In TestFlight and Play Console, check that the newest build is the one testers have, and read any tester feedback.
4. **Accounts.** On the Access page of the review console (`/admin/access`), handle access requests and remove access for people who have left the team. Their submitted data stays.
5. **Dependencies.** Read open security alerts on GitHub. Update only what an alert names, in its own pull request, and let CI run.
6. **Costs.** Look at the Firebase and Google Cloud billing pages. A normal month is close to zero; anything unexpected is worth a look the same day.

## Deploying the website, dashboard and review console

Merging to `main` does **not** deploy yet. Until automatic deploys are switched on (below), deploy from a Mac that is signed in to Firebase:

```sh
zsh ~/Desktop/Watershed\ Watch/.ww-ops/ww-deploy-web.command
```

It deploys both App Hosting backends and the `importWorkbook`, `decideSiteCoordinates` and `lookupSiteGeography` functions. Point its `B=` line at `main`. It prints `DEPLOY-DONE` at the end, and a rollout takes five to ten minutes after that. Then run the public safety check.

### Switching on automatic deploys (Owner approval)

`.github/workflows/deploy-web.yml` deploys after every merge to `main`, once two repository variables exist. It uses Workload Identity Federation, so no key file is ever stored. Run these once, as a project owner:

```sh
PROJECT=central-pa-watershed-dev
REPO=UnbrokenMango21/watershed-watch
NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud iam service-accounts create github-deploy --project $PROJECT --display-name "GitHub deploy"
SA=github-deploy@$PROJECT.iam.gserviceaccount.com
for ROLE in roles/firebase.admin roles/iam.serviceAccountUser roles/cloudfunctions.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding $PROJECT --member serviceAccount:$SA --role $ROLE
done
gcloud iam workload-identity-pools create github --project $PROJECT --location global
gcloud iam workload-identity-pools providers create-oidc github --project $PROJECT --location global \
  --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping google.subject=assertion.sub,attribute.repository=assertion.repository \
  --attribute-condition "assertion.repository=='$REPO'"
gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT --role roles/iam.workloadIdentityUser \
  --member principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO
gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --body projects/$NUMBER/locations/global/workloadIdentityPools/github/providers/github
gh variable set GCP_DEPLOY_SERVICE_ACCOUNT --body $SA
```

Then run the workflow once by hand (Actions → Deploy → Run workflow) and watch it finish. If a role turns out to be missing, the log names it. To switch automatic deploys off again, delete the two variables.

## Backups

Weekly Firestore backups (Sundays, kept 30 days) and deletion protection were turned on in September 2026 (issue #37). Check that the schedule still exists:

```sh
gcloud firestore backups schedules list --project central-pa-watershed-dev --database '(default)'
```

To back up daily instead (Owner approval):

```sh
gcloud firestore backups schedules create --project central-pa-watershed-dev --database '(default)' --recurrence daily --retention 14d
```

Practice a restore once, into a new database, so you know it works. Never restore over `(default)`.

```sh
gcloud firestore backups list --project central-pa-watershed-dev --format 'value(name)'
gcloud firestore databases restore --project central-pa-watershed-dev --source-backup <name-from-above> --destination-database restore-check
# Look at restore-check in the Firebase console, then delete it:
gcloud firestore databases delete --project central-pa-watershed-dev --database restore-check
```

## Web addresses

The real addresses are `watershedwatch.app` (website and dashboard) and `review.watershedwatch.app` (review console); `www.watershedwatch.app` redirects to the first. Firebase App Hosting also keeps a built-in address for each backend (`public-dashboard-dev--central-pa-watershed-dev.us-central1.hosted.app` and `qc-console-dev--central-pa-watershed-dev.us-central1.hosted.app`). They are the same live site, not old copies, and Firebase does not let you remove them. To send them to the real domains with a permanent redirect (Owner approval):

```sh
node scripts/ops/firebase_user_adc.mjs
GOOGLE_APPLICATION_CREDENTIALS=~/.config/ww-adc.json node scripts/ops/redirect_default_domains.mjs           # preview
GOOGLE_APPLICATION_CREDENTIALS=~/.config/ww-adc.json node scripts/ops/redirect_default_domains.mjs --apply   # change
```

`--undo` serves the backends on their built-in addresses again.

## Releasing the iPhone app

1. Raise `CURRENT_PROJECT_VERSION` in the Xcode project in a pull request, and merge it once iOS CI is green.
2. Actions → "iOS TestFlight Release" → Run workflow with `release_ref` `main`, `expected_sha` set to the full commit SHA of `main`, version `1.0.0` and the new build number.
3. About 20 minutes to upload, then 10–30 minutes of Apple processing. Internal testers get it automatically.

## Adding a person

1. They sign up in the app or the review console.
2. An admin gives them a role on the Access page of the review console (`/admin/access`): Collector, Reviewer or Admin. Roles live on the server; the apps cannot grant them.
3. For the iPhone app, add them in TestFlight (internal testers need an App Store Connect role; external testers need a Beta App Review). For Android, add their email to the Play internal testing list.

## Adding a site

Collectors propose a site from the app. A reviewer approves or corrects it on the **Site location proposals** page of the review console. "Fill from map data" suggests the county (US Census) and watershed (USGS Watershed Boundary Dataset, HUC10) from the coordinates; the reviewer checks them before approving. A proposal inside an existing site's tolerance is refused and names the existing site, so duplicates don't appear. Each site also has a public name (for example "Sampling Site 6"); private names never reach the public views.

## Importing a spreadsheet

Review console → **Import spreadsheet**. Choose the workbook, confirm the column mapping and the sites, and let it check every row. Nothing is written until every row passes. Imported visits are attributed to the spreadsheet, not to the person importing it, and still need review before they publish.

## When something breaks

| What you see | First thing to check |
| --- | --- |
| Dashboard says it can't load readings | Run the public safety check. If the views answer, open the browser console for the failing request. |
| A reading should be public but isn't | Its record in the review console: approved? publication status? A failed publish can be retried with `node scripts/retry_arcgis_publication.mjs <submission_id> <approved_revision_id>`. |
| The app can't sign in | Firebase Authentication status, then whether the person's account is active under Access requests. |
| Public safety check shows an unexpected field | Treat it as a possible leak. Stop sharing the affected view in ArcGIS first, then investigate. |
| A deploy fails | The workflow log or the Mac script output names the step. Rolling back is redeploying the previous commit. |

## Records are permanent

Submitted revisions are never edited. A correction creates a new revision and keeps the old one. Approval and publication are separate steps, and only the current approved revision can publish. Test data never becomes public. Keep these rules when changing anything; `AGENTS.md` lists them in full.
