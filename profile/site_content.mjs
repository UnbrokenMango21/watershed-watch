// The words and photographs an editor can change on the public home page. One definition of the shape, its
// limits and its starting text. web/lib/site_content.mjs and public-dashboard/lib/site/site_content.mjs are
// exact copies (each site deploys from its own folder). A test compares them.
export const PHOTO_IDS = ['sampling-upstream', 'wading-measurement', 'sample-bottle', 'meter-case', 'rinse-and-sample', 'riparian-buffer', 'streambank-stabilization', 'young-buffer-plantings', 'restored-channel', 'forested-riffle', 'winter-meander', 'fallen-log-run', 'culvert-crossing', 'farmland-valley', 'dairy-barn'];
export const MAX_SECTIONS = 6;
export const STEP_NAMES = ['At the stream', 'In the lab', 'Second check', 'On the map'];

export const DEFAULT_CONTENT = {
  notice: '',
  hero: { title: 'Follow a reading downstream', text: 'Penn State measures the streams of Central Pennsylvania. Here is how.', button: 'See the map', photo: { id: 'wading-measurement' } },
  steps: [
    { title: 'Measure', text: 'Wade in. Record it on a phone, signal or not.', photo: { id: 'sample-bottle' } },
    { title: 'Add the lab results', text: 'The same visit, waiting on a computer.' },
    { title: 'Check', text: 'Someone else has to approve it.' },
    { title: 'Share', text: 'Now anyone can see it.' },
  ],
  data: { title: 'Every visit so far', text: 'Each mark is one trip to a stream.', button: 'Explore the data' },
  photos: { title: 'Out there', items: [{ id: 'rinse-and-sample' }, { id: 'riparian-buffer' }, { id: 'meter-case' }, { id: 'fallen-log-run' }, { id: 'young-buffer-plantings' }] },
  sections: [],
  team: { title: 'On the team?', text: '' },
};

export class SiteContentError extends Error {
  constructor(message) { super(message); this.name = 'SiteContentError'; this.code = 'invalid-argument'; }
}
const fail = (message) => { throw new SiteContentError(message); };
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function text(value, label, max, required = false) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') fail(`${label} must be text.`);
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (required && !clean) fail(`${label} cannot be empty.`);
  if (clean.length > max) fail(`${label} can have at most ${max} characters. It has ${clean.length}.`);
  return clean;
}

export const isUpload = (id) => /^up-[a-f0-9]{20}$/.test(id);
function photo(value, label) {
  if (!isObject(value) || typeof value.id !== 'string') fail(`Choose a photograph for ${label}.`);
  if (PHOTO_IDS.includes(value.id)) return { id: value.id };
  if (!isUpload(value.id)) fail(`Choose a photograph for ${label}.`);
  const side = (n) => (Number.isInteger(n) && n > 0 && n <= 4000 ? n : fail(`The photograph for ${label} has no size.`));
  return { id: value.id, alt: text(value.alt, `The description of the photograph for ${label}`, 200, true), width: side(value.width), height: side(value.height) };
}

function link(value, label) {
  const url = text(value, `The link in ${label}`, 300);
  if (!url || /^\/(?!\/)[^\s\\]*$/.test(url)) return url;
  let parsed;
  try { parsed = new URL(url); } catch { fail(`The link in ${label} must start with https:// or /.`); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) fail(`The link in ${label} must start with https:// or /.`);
  return parsed.href;
}

/** Returns a clean copy with only known fields, or throws a message an editor can act on. */
export function cleanContent(input) {
  if (!isObject(input)) fail('The page content is missing.');
  const { hero, steps, data, photos, sections, team } = input;
  if (![hero, data, photos, team].every(isObject) || !Array.isArray(steps) || steps.length !== STEP_NAMES.length || !Array.isArray(photos.items)) fail('Part of the page is missing.');
  if (photos.items.length < 3 || photos.items.length > 12) fail('Choose 3 to 12 photographs.');
  if (sections !== undefined && !Array.isArray(sections)) fail('Part of the page is missing.');
  if ((sections ?? []).length > MAX_SECTIONS) fail(`Add at most ${MAX_SECTIONS} sections.`);
  return {
    notice: text(input.notice, 'The announcement', 160),
    hero: { title: text(hero.title, 'The main heading', 60, true), text: text(hero.text, 'The introduction', 160), button: text(hero.button, 'The main button', 30, true), photo: photo(hero.photo, 'the top of the page') },
    steps: steps.map((step, i) => {
      if (!isObject(step)) fail('Part of the page is missing.');
      const name = `“${STEP_NAMES[i]}”`;
      return { title: text(step.title, `The heading for ${name}`, 40, true), text: text(step.text, `The text for ${name}`, 120), ...(i === 0 ? { photo: photo(step.photo, name) } : {}) };
    }),
    data: { title: text(data.title, 'The chart heading', 60, true), text: text(data.text, 'The chart text', 140), button: text(data.button, 'The chart button', 30, true) },
    photos: { title: text(photos.title, 'The photographs heading', 60, true), items: photos.items.map((item) => photo(item, 'the photograph row')) },
    sections: (sections ?? []).map((section, i) => {
      const name = `added section ${i + 1}`;
      if (!isObject(section)) fail('Part of the page is missing.');
      const url = link(section.url, name), label = text(section.label, `The link text in ${name}`, 40);
      if (Boolean(url) !== Boolean(label)) fail(`Give ${name} both a link and its text, or neither.`);
      return { title: text(section.title, `The heading of ${name}`, 60, true), text: text(section.text, `The text of ${name}`, 600), photo: section.photo ? photo(section.photo, name) : null, url, label };
    }),
    team: { title: text(team.title, 'The team heading', 60, true), text: text(team.text, 'The team text', 160) },
  };
}
