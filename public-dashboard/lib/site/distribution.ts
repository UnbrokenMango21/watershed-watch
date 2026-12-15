/**
 * App distribution status shown on /get-the-app. Change a channel here when its real status changes.
 * A store link appears only for status "public" with a verified URL and the date it was checked.
 */
export type ChannelStatus = "public" | "invitation" | "in-development";

export type Channel = {
  platform: "iPhone" | "Android";
  status: ChannelStatus;
  headline: string;
  detail: string;
  storeUrl?: string;
  verifiedOn?: string;
};

export const channels: readonly Channel[] = [
  {
    platform: "iPhone",
    status: "invitation",
    headline: "In testing, by invitation",
    detail: "Open your project invitation on your iPhone. Follow the link to install Watershed Watch through Apple’s TestFlight.",
  },
  {
    platform: "Android",
    status: "invitation",
    headline: "In testing, by invitation",
    detail: "Use the Google account you gave the field team. Open the testing link on your Android phone and install Watershed Watch from Google Play.",
  },
];
