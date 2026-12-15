import type { Metadata } from "next";
import Image from "next/image";
import { DashboardLink } from "@/components/site/DashboardLink";
import { FieldStory } from "@/components/site/FieldStory";
import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = {
  title: "How It Works",
  description: "Follow one water quality reading from field collection and laboratory analysis to independent review and the public dashboard.",
};

export default function HowItWorksPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>How It Works</h1>
        <p className="ww-lead">A visit starts at the stream. Some results arrive days later. A reviewer checks the complete record before publication.</p>
      </header>

      <section className="ww-wrap ww-section" aria-label="Four steps from stream to dashboard">
        <FieldStory />
        <p className="ww-section-foot"><DashboardLink className="ww-button ww-button-large">Explore the Dashboard</DashboardLink></p>
      </section>

      <section className="ww-wrap ww-section ww-details" aria-labelledby="details-title">
        <header className="ww-section-head">
          <h2 id="details-title">Methodology Details</h2>
          
        </header>
      <div className="ww-chapters">
        <details className="ww-chapter" id="at-the-stream">
          <summary>At the Stream</summary>
          <div className="ww-chapter-copy">
            <p>A collector opens the app at a monitoring site, confirms the site and their GPS position, and records the method and instrument they used.</p>
            <p>They enter only the measurements they made. A new visit records weather, water clarity, precipitation and flow. Collectors can choose “Unknown” when the field notes do not say.</p>
            <p>Each value keeps the unit the collector chose, alongside a standard unit for comparison. Chloride, sulfate, nitrate, phosphate and sediment readings include where and when the analysis took place.</p>
            <p>Everything is saved on the phone first and sent when there is a connection.</p>

          </div>
          <div className="ww-chapter-figures ww-pair">
            <figure className="ww-figure ww-figure-phone">
              <Image src="/media/interface/phone-optional-measurements.webp" alt="Phone app measurement list with turbidity, salinity, total suspended solids and alkalinity, each with its own unit menu." width={640} height={1391} sizes="(min-width: 960px) 240px, 44vw" />
              <figcaption>Units are chosen per measurement. Interface illustration.</figcaption>
            </figure>
            <figure className="ww-figure ww-figure-phone">
              <Image src="/media/interface/phone-offline-sync.webp" alt="Phone app sync steps: saved on this phone and waiting to sync are checked; syncing and synced are not yet reached; a retry sync button below." width={640} height={480} sizes="(min-width: 960px) 240px, 44vw" />
              <figcaption>Saved on the phone, waiting for a connection. Interface illustration.</figcaption>
            </figure>
          </div>
        </details>

        <details className="ww-chapter" id="frozen">
          <summary>Submitted, Then Frozen</summary>
          <div className="ww-chapter-copy">
            <p>Submitting freezes that version of the record. Nobody can edit it afterwards, including the collector.</p>
            <p>If something needs fixing, the collector submits a correction as a new version. The original stays on file, unchanged, so the history of a reading is never lost.</p>
          </div>
          <div className="ww-chapter-figures">
            <figure className="ww-figure ww-figure-phone">
              <Image src="/media/interface/phone-correction-revision.webp" alt="Phone app correction screen: the submitted dissolved oxygen value of 91 mg/L is retained as revision 1 while 9 mg/L is resubmitted as revision 2 with a note about a calibration check." width={640} height={1391} sizes="(min-width: 960px) 240px, 60vw" />
              <figcaption>A mistyped value corrected as revision 2. Revision 1 is retained. Test values.</figcaption>
            </figure>
          </div>
        </details>

        <details className="ww-chapter" id="laboratory">
          <summary>Back in the Lab</summary>
          <div className="ww-chapter-copy">
            <p>Once a saved visit syncs, its collector or an authorized lab member can open it in the <a href="/collect" className="ww-text-link">web collector</a>. They can calculate discharge from measured areas and velocities, add sediment and chemistry results, and record each analysis time and method.</p>
            <p>Notebook observations can start on the web. Spreadsheet imports check the site and date against existing visits so a researcher can compare changes. A blank result stays blank.</p>
            <p>When the record is complete, the team submits it for validation and independent review.</p>
          </div>
        </details>

        <details className="ww-chapter" id="checked">
          <summary>Checked Automatically</summary>
          <div className="ww-chapter-copy">
            <p>A server process checks each submission for missing details, unit problems, timing and whether the recorded position matches the site. The results are attached for the reviewer.</p>
            <p>The checks can flag a submission but cannot approve it, and the phone cannot write check results or review decisions.</p>
          </div>
        </details>

        <details className="ww-chapter" id="reviewed">
          <summary>Reviewed by a Person</summary>
          <div className="ww-chapter-copy">
            <p>A reviewer opens the submission in the review console. They see the entered and standard values side by side, with the results of the checks.</p>
            <p>They make one decision: approve, request a correction with a reason the collector will see, or reject. Reviewers can’t change scientific values, and if a newer version arrives while they are deciding, the older decision is refused.</p>
          </div>
          <div className="ww-chapter-figures ww-stack">
            <figure className="ww-figure">
              <Image src="/media/interface/qc-entered-canonical.webp" alt="Review console: water temperature entered as 68 °F with a standard value of 20 °C, and a measurements table listing entered and standard values for conductivity, dissolved oxygen and pH." width={706} height={402} sizes="(min-width: 960px) 520px, calc(100vw - 40px)" />
              <figcaption>Entered and standard values. Test record in a local test environment.</figcaption>
            </figure>
          </div>
        </details>

        <details className="ww-chapter" id="published">
          <summary>Published as a Separate Step</summary>
          <div className="ww-chapter-copy">
            <p>Approval makes the current version eligible for publication. A server-side publisher then copies its public fields to the project’s map service.</p>
            <p>Approval and publication are kept apart. If publishing fails, the approval still stands and publishing is tried again. Only the latest approved version of a reading can be published.</p>
          </div>
        </details>

        <details className="ww-chapter" id="public">
          <summary>Open to Everyone</summary>
          <div className="ww-chapter-copy">
            <p>The dashboard reads public views that contain only allowed fields. If a view ever returns a field that isn’t on that list, the dashboard shows nothing rather than risk showing it.</p>
          </div>
        </details>
      </div>
      </section>

      <section className="ww-band" aria-labelledby="privacy-title">
        <div className="ww-wrap">
          <h2 id="privacy-title">What Is Public and What Stays Private</h2>
          <div className="ww-columns">
            <div>
              <h3>On the Public Dashboard</h3>
              <ul className="ww-list">
                <li>Published monitoring sites and their locations</li>
                <li>When each sample was collected and approved</li>
                <li>Approved measurements with their units</li>
                <li>A quality score for each published sample</li>
              </ul>
            </div>
            <div>
              <h3>Never Published</h3>
              <ul className="ww-list">
                <li>Collector and reviewer names or accounts</li>
                <li>Notes, comments and correction reasons</li>
                <li>Drafts, rejected and test submissions</li>
                <li>Private site labels and internal record IDs</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

    </SitePage>
  );
}
