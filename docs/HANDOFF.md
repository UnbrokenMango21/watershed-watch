# Handoff, December 25, 2026

A save point for whoever continues, human or assistant. Read [AGENTS.md](../AGENTS.md) first.

## Where things stand

- #103 is merged as `8e65a24` and released to production on December 25. What was deployed and how to undo it: [engineering ledger](ENGINEERING_LEDGER.md#production-on-december-25-2026).
- [#104](https://github.com/UnbrokenMango21/watershed-watch/pull/104) closed gaps from the December 16 feedback. Merged as `41896af` and live on the web. The ledger has every request with its status and evidence.
- The new public website is built in Wix and not published. The dashboard, workspace and phone apps stay in this repository.
- Someone who does not program starts with [the owner guide](OWNER_GUIDE.md).

## Decisions in the research workspace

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

## Next, in order

1. A real sign-up with a real inbox, then delete that account.
2. Grant shared lab access by name on People. Until then collectors use the phone app only.
3. Publish the Wix site, then decide on the plan and the domain.
4. Phone builds 22 and 10003, then the checks on real phones in the candidate report.
5. Choose a mail provider or push keys if notices should leave the workspace.

Use the [release runbook](RELEASE_RUNBOOK.md) for every deployment. The publisher is a separate step.

Human decisions still open: questionable published values, one site's location, nitrate and phosphate basis, the below-detection rule, a second reviewer, Android signing and the recovery drill.
