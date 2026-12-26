# Looking after Watershed Watch

For the lab member who takes over. No programming needed for anything on this page.

## Every week

- Open [the workspace](https://review.watershedwatch.app/). Numbers in the menu are work waiting for someone.
- A second person reviews each visit. Whoever entered or edited it cannot approve it.
- Open Calendar to see which sites have gone without a visit.

## Common jobs

| Job | Where |
| --- | --- |
| Change words or photos on the website | Wix, then Publish. [Website guide](WEBSITE_GUIDE.md) |
| Add a publication, project or photograph | Wix, CMS, pick the collection, add a row |
| Add a lab workbook | Workspace, Data, Import. Good rows become drafts. Held rows say why, and can wait in Lab, Held rows |
| Follow a bottle | Workspace, Lab. Add samples, enter results, then add them to the visit |
| Download private data | Workspace, Export |
| Give someone access | Workspace, People. Choose a level. If their email never arrives, confirm them there |
| Take someone's access away | Workspace, People. Set them to Volunteer. They keep only their own phone visits. Closing an account completely needs a developer |
| Download the public data | Dashboard, Download data |
| Correct an approved reading | Open the visit in Data, Start correction. It needs a new review. The old version is kept |

## Accounts that keep it running

Each needs an owner who stays after Parth graduates, and a second person who can get in.

| Service | What stops without it |
| --- | --- |
| Google Firebase | Sign-in, all records, the workspace and dashboard. Billed by use |
| ArcGIS Online | The public map and data |
| Domain watershedwatch.app and Cloudflare | Every web address. Renews yearly |
| Wix | The website pages, once published |
| GitHub | The code and its checks |
| Apple Developer and Google Play | Phone app updates. Apple renews yearly |

Today only one person can open the Firebase project as owner. Add the second before graduation.

## If something breaks

1. Open the dashboard and the workspace in a private window. If one loads, the other is the problem.
2. Do not delete or edit records to fix a screen.
3. Records are backed up every week. Restoring is a job for a developer, into a separate copy first. [Backup and recovery](BACKUP_AND_RECOVERY.md).
4. Give a developer this folder. They start with [HANDOFF.md](HANDOFF.md).

## If a report says the site is out of date

Open the site's address with `/release.json` at the end. It names the version being served, from the next release on. In Firebase, only the current traffic split counts. Older versions stay listed with no visitors, and the date on the traffic settings is not a release date.

## Never

- Share a password, or let two people use one account. Review depends on knowing who did what.
- Edit the ArcGIS layers by hand. Approved corrections go through the workspace.
