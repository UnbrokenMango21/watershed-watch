# Website source for Wix

How the Watershed Watch website was built on December 26, 2026. The site itself lives in Wix and is edited there. See `docs/WEBSITE_GUIDE.md` on main.

- `builder/build.py` holds every page's words and layout. `builder/apply.mjs` sets the theme, header, menu and footer. `builder/media.json` maps pictures to their Wix ids.
- `media/web` has the pictures as used. `media/prepare.py` made them from `media/src`, without location data.
- Running the builder replaces the pages in Wix. Don't run it after someone has edited the site by hand.
