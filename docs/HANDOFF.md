# Handoff, December 25, 2026

A save point for whoever continues, human or assistant. Read [AGENTS.md](../AGENTS.md) first.

## Where things stand

- Everything unreleased is in one draft pull request, [#103](https://github.com/UnbrokenMango21/watershed-watch/pull/103), branch `integration/rc-2026-12-25`. It holds #93, #94, #96 and #101. Work there, one writer at a time.
- Nothing in it is merged or deployed. Production still runs what [ROADMAP](ROADMAP.md) lists.
- [Candidate report](RELEASE_CANDIDATE_2026-12-25.md): what was found, tested and left open. [Release runbook](RELEASE_RUNBOOK.md): every step that needs the owner's yes.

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

## Release order

Follow the [release runbook](RELEASE_RUNBOOK.md). It replaces the shorter list that was here, which left out the index, the rules and three functions.

## Next, in order

1. Write down the research meeting feedback and apply it. It is not recorded anywhere in this repository.
2. Merge and release #103, one approved step at a time.
3. Verification emails. The null MX record (`0 .`) was still published on December 25. Remove only that record, then test delivery to a university address.
4. New phone builds, then the checks on real phones in the candidate report.
5. Notices when a visit is returned, approved or published. Push notifications need Firebase and Apple setup.

Human decisions still open: questionable published values, one site's location, nitrate and phosphate basis, the below-detection rule, a second reviewer, Android signing and the recovery drill.
