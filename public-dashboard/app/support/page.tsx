import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";
import { channels } from "@/lib/site/distribution";

export const metadata: Metadata = {
  title: "Support",
  description: "Help with the Watershed Watch field app, the web collector, the dashboard and your account.",
  alternates: { canonical: "/support" },
};

const ISSUES = "https://github.com/UnbrokenMango21/watershed-watch/issues";

export default function SupportPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>Support</h1>
        <p className="ww-lead">For the field team, and for anyone reading the dashboard.</p>
      </header>

      <div className="ww-wrap ww-prose">
        <section id="app" aria-labelledby="access">
          <h2 id="access">Get the field app</h2>
          <p>The app is for the research team and works by invitation. Ask the project team to add you.</p>
          {channels.map((channel) => (
            <p key={channel.platform}>
              <strong>{channel.platform}.</strong> {channel.detail}
              {channel.status === "public" && channel.storeUrl ? <> <a href={channel.storeUrl}>Download for {channel.platform}</a></> : null}
            </p>
          ))}
          <p><strong>Forgot your password?</strong> Choose “Forgot password” when you sign in. If the email doesn’t arrive, check your spam folder, then ask the project team.</p>
        </section>

        <section aria-labelledby="field">
          <h2 id="field">At the stream</h2>
          <p><strong>Location won’t settle.</strong> Step away from tall banks, bridges and trees and give it a few more seconds. If Approximate Location is on for the app in Settings, switch on Precise Location.</p>
          <p><strong>No signal.</strong> Keep going. Your visit is saved on the phone and sends when you’re back online.</p>
          <p><strong>Lab results come later.</strong> Turn on “Laboratory results pending” and choose “Save field collection for later.” Reconnect so the visit reaches the lab.</p>
          <p><strong>Something is wrong after you submit.</strong> Message the reviewer from the visit. They can send it back for a correction, and the original stays on record.</p>
        </section>

        <section aria-labelledby="lab">
          <h2 id="lab">On a computer</h2>
          <p>Open <a href="/collect" className="ww-text-link">Collector</a> with the account you use on your phone and find the visit by site or date. It is for lab members, reviewers and administrators. Volunteers finish on the phone. To get access, ask a project administrator.</p>
          <p>If a visit is missing, reconnect the phone and check that the field collection was saved for later.</p>
          <p>Once you save on the web, the phone’s older copy can’t overwrite it. Add results under “Lab and flow” with their original units and analysis times. Leave missing readings empty.</p>
          <p>Finished visits go to a separate reviewer in <a href="/review" className="ww-text-link">Quality review</a>.</p>
        </section>

        <section aria-labelledby="readings">
          <h2 id="readings">Reading the dashboard</h2>
          <p>The <Link href="/dashboard" className="ww-text-link">dashboard</Link> shows reviewed readings and needs no account. <Link href="/research#data" className="ww-text-link">Using the readings</Link> explains what they can and can’t tell you.</p>
          <p>Every chart has a table view and a Download button for a picture, its readings or the whole public dataset.</p>
        </section>

        <section aria-labelledby="account">
          <h2 id="account">Your account</h2>
          <p>Delete your account in the app under Account, then Delete Account. <Link href="/privacy#delete" className="ww-text-link">Privacy</Link> explains what is kept and what is removed.</p>
        </section>

        <section aria-labelledby="contact">
          <h2 id="contact">Contact</h2>
          <p>Field team members can message the project team the way they usually reach the lab. For anything else, <a href={ISSUES} className="ww-text-link" rel="noopener noreferrer">open an issue on GitHub</a>. Issues are public, so leave out names, locations, sign-in details and unpublished readings.</p>
        </section>
      </div>
    </SitePage>
  );
}
