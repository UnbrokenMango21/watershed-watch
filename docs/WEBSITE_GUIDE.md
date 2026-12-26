# Editing the Watershed Watch website

For the person who looks after the public website. You don't need to know any code.

The website lives in Wix, in a site called **Watershed Watch**. It tells the story and sends people to the right place. The readings themselves live on the [public dashboard](https://watershedwatch.app/dashboard), and the team's records in the [workspace](https://review.watershedwatch.app/). Nothing you do in Wix can change a reading.

## Open it

1. Sign in to Wix and open the site's [editor](https://manage.wix.com/editor/e6e9b362-567f-4a9f-a282-d90dd1369eed).
2. Pick a page: Home, Research, Photographs, Field app, Privacy or Accessibility.

Wix saves as you go. Visitors see nothing new until you press **Publish**.

## Everyday changes

| To change | Do this |
| --- | --- |
| Words | Double-click the text and type |
| A picture | Click it and choose Change. Then update its description, which screen readers read aloud |
| A button's destination | Click the button, then its link |
| The menu | Click the menu at the top. A change there appears on every page |
| Colors or fonts everywhere | Change the site's theme, not one piece of text at a time |

## Lists that fill themselves in

Some parts come from a table, so you never touch the page. Open **CMS** in Wix, choose the collection, and add or edit a row.

| Collection | Appears on | Fields |
| --- | --- | --- |
| Publications | Research, newest year first | title, authors, journal, year, link |
| Projects | Research | title, summary |
| Photographs | Photographs, lowest order first | photo, title (the caption), description, order |
| Updates | Nowhere yet. It is empty and ready if the lab wants a news section | none yet |

If a row doesn't show on the website, check that its status is Published.

## Before you publish

1. Press **Preview** and look at the page on a computer and on a phone. Phones have their own layout, so moving something on one may not move it on the other.
2. Press **Publish**.

Changed your mind? Click **Studio Two** at the top left, then Site, then Site History, and restore an earlier version.

## Keep it honest

- Don't type readings into the website. Link to the dashboard, which is always current.
- App and lab screens show practice records and say so underneath. Keep that line if you replace one.
- The dashboard pictures are real, but they are snapshots. Replace them now and then.
- Never add a person's name, an exact stream location or a landowner to a photograph's caption without asking.
- This is a project site, not an official Penn State website. Keep the line in the footer that says so.
- Reviewers decide what is published on the dashboard. The website shouldn't say water is safe or unsafe.

## Design notes

| | |
| --- | --- |
| Colors | Pool `#0B2A2D`, limestone `#F0F0EA`, silt `#DEDCD0`, hemlock `#0D5C4B` for links and buttons on light, amber `#E8A93E` for buttons on dark |
| Fonts | Clarendon for headings. Public Sans for everything else, the same as the apps |
| Channel shape on Home | A stream bed in cross-section, like the one the team measures. It is decoration, not data |
| Photographs | From the lab's own visits, approved for the website. The large ones were cropped and their blues softened. Nothing in them was added or removed |

## For a developer

The source, the photographs and the build script are on the [`design/wix-website`](https://github.com/UnbrokenMango21/watershed-watch/tree/design/wix-website/website/wix) branch. Once someone has edited the site in Wix, don't run the build script again, because it would replace their changes. Export the site from Wix and work from that.
