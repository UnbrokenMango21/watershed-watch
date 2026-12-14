import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = {
  title: "Support",
  description: "Help with the Watershed Watch field app, the dashboard and your account.",
  alternates: { canonical: "/support" },
};

const ISSUES = "https://github.com/UnbrokenMango21/watershed-watch/issues";

export default function SupportPage() {
  return (
    <SitePage>
      <header className="ww-wrap ww-page-head">
        <h1>Support</h1>
        <p className="ww-lead">Help for the field team using the app, and for anyone reading the dashboard.</p>
      </header>

      <div className="ww-wrap ww-prose">
        <section aria-labelledby="access">
          <h2 id="access">Getting Into the App</h2>
          <p>The field app is for the research team and works by invitation. The project adds you as a tester, and Apple’s TestFlight or Google Play sends you an install link by email. Once you sign in, confirm the name that will appear on your observations and you’re ready to collect.</p>
          <p>Forgot your password? Use “Forgot password” on the sign-in screen and follow the email. If the email doesn’t arrive, check your spam folder, then ask the project team.</p>
        </section>

        <section aria-labelledby="field">
          <h2 id="field">At the Stream</h2>
          <p><strong>Location won’t settle.</strong> Step away from tall banks, bridges and tree cover, and give it a few more seconds. The app keeps the best fix it gets and turns green once it’s accurate enough. If you turned on Approximate Location for the app in Settings, switch on Precise Location.</p>
          <p><strong>No signal.</strong> Keep going. Your visit is saved on the phone and sends when you’re back online.</p>
          <p><strong>Lab results come later.</strong> Turn on “Laboratory results pending” and choose “Save field collection for later.” Reconnect before opening the visit on your computer.</p>
          <p><strong>Something needs fixing after you submit.</strong> Message the reviewer from the visit. They send it back to you for a correction, and the original stays on record next to the new version.</p>
        </section>

        <section aria-labelledby="lab">
          <h2 id="lab">Continue on a Computer</h2>
          <p>Open <a href="/collect" className="ww-text-link">Collector</a> with the account you used on your phone. Find the visit by site or date. If it is missing, reconnect the phone and check that you saved the field collection for later. An automatic local save alone stays on the device.</p>
          <p>Save a draft on the web to continue editing it there. Older copies on the phone can no longer overwrite it. Use “Lab and flow” to add results, keeping each original unit and analysis time. Leave missing readings empty.</p>
          <p>To work on another collector’s visit or import a workbook, ask a project administrator for shared lab access. A shared link still requires permission. A separate reviewer checks completed visits in <a href="/review" className="ww-text-link">Quality review</a>.</p>
        </section>

        <section aria-labelledby="readings">
          <h2 id="readings">Reading the Dashboard</h2>
          <p>The <Link href="/dashboard" className="ww-text-link">dashboard</Link> shows only readings a reviewer has approved. It needs no account. Readings are field samples, not live sensors, and the dashboard doesn’t tell you whether water is safe to drink or swim in.</p>
        </section>

        <section aria-labelledby="account">
          <h2 id="account">Your Account and Data</h2>
          <p>You can delete your account in the app under Account, then Delete Account. <Link href="/privacy" className="ww-text-link">Privacy</Link> explains what is kept and what is removed.</p>
        </section>

        <section aria-labelledby="contact">
          <h2 id="contact">Contact</h2>
          <p>If you’re on the field team, message the project team the way you usually reach the lab. For anything else, including problems with the website or dashboard, <a href={ISSUES} className="ww-text-link" rel="noopener noreferrer">open an issue on the project’s GitHub page</a>. Keep names, locations, sign-in details and unpublished readings out of public issues.</p>
        </section>
      </div>
    </SitePage>
  );
}
