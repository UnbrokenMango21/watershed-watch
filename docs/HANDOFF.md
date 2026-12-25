# Handoff, December 17, 2026

A save point for whoever continues, human or assistant. Read [AGENTS.md](../AGENTS.md) first. Nothing on these branches is merged or deployed. Production still runs what [ROADMAP](ROADMAP.md) lists.

## Branches

| Branch | State | What it holds |
| --- | --- | --- |
| `claude/research-workspace` | Built and tested. Ready for owner review | One private workspace with roles, invitations and the lab spreadsheet |
| `claude/field-offline` | Unfinished. Never built or tested | Android offline sync, location and reminders. No iOS changes yet |
| `claude/public-science` | Unfinished. Never reviewed | Scientific charts, dataset downloads and a simpler public site |

Use one writer per branch. Treat the two unfinished branches as drafts to read critically.

## Decisions in `claude/research-workspace`

- **Roles.** `profile/roles.mjs` is the only definition. `web/lib/roles.mjs` is an exact copy and a test compares them. Stored identifiers are unchanged.

  | Level | Stored as | Opens |
  | --- | --- | --- |
  | Volunteer | `COLLECTOR` | Phone app, own messages, site proposals |
  | Lab member | `COLLECTOR` with `lab_access` and a confirmed email | Data |
  | Supervisor | `QC_REVIEWER` | Data and Review |
  | Administrator | `ADMIN` | Data, Review and People |

- **Enforcement.** The `collectorWorkspace` function refuses volunteers. Hiding a link is never the control. Firestore rules did not need a change.
- **Independent review is unchanged.** Anyone who edits a visit becomes a science editor and cannot review it, supervisors included.
- **Invitations.** An administrator adds an email and a level. It applies once, after that person confirms the address, and only while the inviter is still an administrator. No email is sent. Administrators cannot be created here.
- **Sign-in.** The stored profile is watched live, so a role change opens or closes the workspace without signing in again.
- **Spreadsheet.** `web/lib/sheet.mjs` holds the rules, `useSheet.ts` the saving and merging, `Sheet.tsx` the screen. Entered values and units are never converted in place. Saving a reviewed visit makes a new draft and leaves the published revision alone. A phone save merges around unsaved cells and marks real conflicts.
- **Data checks are statistics, not a language model.** They point at unusual cells and never change or approve anything. Sending private data to an AI service needs an owner decision.
- **Excel.** Exports use headings the importer reads. A heading that states its nutrient basis must match the basis chosen for the import.

## Checks run on December 17

On local emulators with invented records: contracts 126 passed, publication 29 passed, access, invitation and collector workflow 17 passed, and the full Chrome journey passed with automated accessibility scans. `web` types and production build passed. The December lab workbook was parsed locally through the importer and data checks: 373 rows gave 304 visits, 56 rows without results and 13 rows held for a negative sediment value. It was not uploaded anywhere.

Not checked: production, real accounts, email delivery, a physical phone, or Safari and Firefox.

## Release order for the workspace

1. Give current lab members access first. After step 3 an account without it can no longer open the web Collector.
2. Review and merge the pull request.
3. Deploy only these functions, keeping the active publisher and its secrets as they are: `collectorWorkspace`, `initializeMyAccount`, `managePeopleAccess` (new) and `importWorkbook`, all in the `validation` codebase.
4. Deploy App Hosting backend `qc-console-dev`. The old People page cannot change lab access between steps 3 and 4.
5. Sign in as each level and confirm what opens. To roll back, return the backend to its previous rollout and redeploy those functions from the previous commit.

See [RUNBOOK](RUNBOOK.md). No script exists yet for an owner-run private release. `scripts/Publish website.command` covers only the public site.

## Next, in order

1. Apply the research meeting feedback. It has not been written down in this repository.
2. Release the workspace.
3. Verification emails. The sender domain publishes a null MX record (`0 .`), which can make mail servers refuse its messages. Likely cause, not proven. Remove only that record, then test delivery to a university address.
4. Finish `claude/field-offline`: build and test Android, then the same for iOS. Reliable GPS, typed location, location assigned later, and sync that cannot lose a visit.
5. Finish `claude/public-science`: review every removed page and chart before accepting it.
6. Notices when a visit is returned, approved or published. Push notifications need Firebase and Apple setup.
7. Bring `/help` and the second import page at `/import` in line with the new workspace.

Human decisions still open: questionable published values, one site's location, nitrate and phosphate basis, the below-detection rule, a second reviewer, Android signing and the recovery drill.
