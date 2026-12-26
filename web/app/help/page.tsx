import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Help | Watershed Watch' };

/**
 * How the private workspace works, for every role. It describes rules that are already built in
 * (firebase/firestore.rules, the callables and the review API) and sets no scientific policy.
 * Public on purpose: it holds no data and helps before sign-in.
 */
export default function HelpPage() {
  return (
    <div className="app">
      <header className="appbar">
        <a className="brand" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG mark */}
          <img className="brand-mark" src="/brand/pww-mark-master.svg" alt="" width={22} height={26} />
          <span className="brand-text">
            <strong>Watershed Watch</strong>
            <span>Help</span>
          </span>
        </a>
        <div className="appbar-spacer" />
        <a className="btn" href="/">Back to the workspace</a>
      </header>

      <main className="help">
        <h1>Using the workspace</h1>
        <p className="help-lede">
          Field visits start in the phone app or here. Lab members add results, supervisors review them, and only an
          approved revision can be published. Times are Eastern.
        </p>

        <section aria-labelledby="help-access">
          <h2 id="help-access">Access</h2>
          <p>
            Sign in with the same account as the phone app. A new account confirms its email, adds a name and then asks
            for access. An admin sets each person’s role on the People page.
          </p>
          <dl className="help-list">
            <dt>Volunteer</dt>
            <dd>Records visits in the phone app and sees only their own.</dd>
            <dt>Lab member</dt>
            <dd>Also opens the shared Data workspace: edits drafts, adds lab results, imports and exports.</dd>
            <dt>Supervisor</dt>
            <dd>Also reviews visits, except any they collected or edited.</dd>
            <dt>Admin</dt>
            <dd>Also manages people.</dd>
          </dl>
        </section>

        <section aria-labelledby="help-data">
          <h2 id="help-data">Entering data</h2>
          <p>
            The Data page shows visits as a spreadsheet or a list. Edits in the sheet are not saved until you choose
            Save. A saved visit is a draft. Nothing is reviewed until someone opens the visit and submits it.
          </p>
          <dl className="help-list">
            <dt>Changed</dt>
            <dd>A small corner mark. The cell differs from the saved value.</dd>
            <dt>Conflict</dt>
            <dd>A bar and a larger corner mark. Someone else saved the same cell first. Keep the saved value or yours before saving.</dd>
            <dt>To fix</dt>
            <dd>A wavy underline. The value cannot be saved as typed. The line under the sheet says why.</dd>
          </dl>
          <p>
            Check data compares each value with the others shown. An unusual value can be real, and the check never
            changes data. After a visit is saved here, the phone app can no longer overwrite it.
          </p>
        </section>

        <section aria-labelledby="help-import">
          <h2 id="help-import">Importing a workbook</h2>
          <p>
            Import on the Data page lays workbook results over saved visits as unsaved cells, so you can compare them and
            save the ones you want. New visits become private drafts. Confirm the reporting basis for nitrate and phosphate
            first. If a heading is not recognized, choose its field or leave the column out.
          </p>
          <p>
            Rows with a doubt are held, and never stop the others. Download the list, or keep the rows in Lab, Held rows,
            until somebody decides. If an import stops part way, choose the file again. Visits already saved are recognized.
          </p>
        </section>

        <section aria-labelledby="help-lab">
          <h2 id="help-lab">Working with samples</h2>
          <p>
            A sample is a bottle with its own label. Add samples from field visits, or by label when nobody knows the visit
            yet. Enter results for a whole run at once, or paste them from Excel with the label in the first column.
          </p>
          <p>
            Results stay with the sample until you add them to the visit. Adding them makes a draft, which a second person
            reviews. A reading from the field is never replaced. A negative result, or a number below its own detection
            limit, is kept as written and held back until the lab decides what it means.
          </p>
          <p>
            When the lab found nothing, type what it reported, such as ND, BDL or &lt;0.05, in the result cell. It stays in
            those words, has no number and is not published. The collector&rsquo;s phone shows where a bottle is, not its
            results.
          </p>
        </section>

        <section aria-labelledby="help-review">
          <h2 id="help-review">Reviewing a visit</h2>
          <p>
            The review queue lists submitted visits, longest wait first. A record shows what was collected, the entered
            value and unit beside the stored value, and the validation findings.
          </p>
          <dl className="help-list">
            <dt>Blocking errors</dt>
            <dd>Break a validation rule. Approval waits for a corrected revision.</dd>
            <dt>Plausibility warnings</dt>
            <dd>Possible but unusual for the site. They do not block approval.</dd>
            <dt>Environmental alerts</dt>
            <dd>A notable condition in the water. A finding about the stream, not a problem with the record.</dd>
            <dt>Information</dt>
            <dd>Context from the validation service.</dd>
          </dl>
          <dl className="help-list">
            <dt>Approve</dt>
            <dd>Accepts the revision. Approval is not publication; the public release happens separately.</dd>
            <dt>Request correction</dt>
            <dd>Sends it back with a reason the collector can read.</dd>
            <dt>Reject</dt>
            <dd>Permanent. The reason is kept in the audit trail.</dd>
          </dl>
          <p>
            A decision applies to the revision on screen. If a newer revision arrives first, the decision is not applied.
            Reload and review the newer one.
          </p>
        </section>

        <section aria-labelledby="help-revisions">
          <h2 id="help-revisions">Revisions</h2>
          <p>
            A submitted revision never changes. A correction becomes the next revision and keeps every earlier one.
            Published values stay as they are until the new revision is approved and then published.
          </p>
        </section>
      </main>
    </div>
  );
}
