#!/usr/bin/env node
// Build documentation from shared product colors and the canonical stream mark.
// Run node scripts/diagrams.mjs --write after a change, or omit the flag to check for drift.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').trim();
const { palette: P, semantic } = JSON.parse(read('config/brand_tokens.json'));
const light = {
  bg: semantic.surface.light,
  panel: P.limestone50,
  ink: P.ink,
  mute: P.inkMuted,
  line: P.limestone300,
  green: P.hemlock,
  blue: P.deepWater,
  gold: P.goldenrodText,
  accent: P.hemlock,
  pale: '#E2EEE6',
};
const dark = {
  bg: P.night,
  panel: P.night2,
  ink: P.onDark,
  mute: '#C3CFC8',
  line: '#486356',
  green: P.hemlock300,
  blue: P.deepWater300,
  gold: P.goldenrod300,
  accent: P.hemlock300,
  pale: '#22352D',
};
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function sheet(title, description, section, theme = light) {
  const c = theme;
  const mark = read('web/public/brand/pww-mark-' + (theme === dark ? 'on-dark' : 'master') + '.svg').match(
    /<g[\s\S]*<\/g>/,
  )?.[0];
  if (!mark) throw new Error('Brand mark missing');
  const xml = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" role="img" aria-labelledby="title desc" font-family="Public Sans, Arial, sans-serif">
<title id="title">${escape(title)}</title>
<desc id="desc">${escape(description)}</desc>
<defs>${['green', 'blue', 'gold', 'mute'].map((key) => `<marker id="end-${key}" markerWidth="12" markerHeight="12" viewBox="0 0 12 12" refX="10" refY="6" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M2 1L10 6L2 11" fill="none" stroke="${c[key]}" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/></marker>`).join('')}</defs>
<rect width="1600" height="900" fill="${c.bg}"/>
<g transform="translate(52 30) scale(.34)">${mark}</g>`,
  ];
  const txt = (x, y, label, size = 23, fill = c.ink, weight = 400, align = 'start') =>
    xml.push(
      `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${align}" letter-spacing="${size > 40 ? '-1.8' : weight >= 600 ? '-0.5' : '0'}">${escape(label)}</text>`,
    );
  const lines = (x, y, labels, size = 22, color = c.mute, align = 'start') =>
    labels.forEach((s, i) => txt(x, y + i * (size + 9), s, size, color, 400, align));
  const box = (x, y, w, h, fill = c.panel, border = 'none', rx = 10) =>
    xml.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${border}" stroke-width="1.6"/>`,
    );
  const line = (d, color = c.line, width = 2) =>
    xml.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  const link = (d, key = 'green', both = false, dashed = false) =>
    xml.push(
      `<path d="${d}" fill="none" stroke="${c[key]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#end-${key})"${both ? ' marker-start="url(#end-' + key + ')"' : ''}${dashed ? ' stroke-dasharray="9 8"' : ''}/>`,
    );
  const dot = (x, y, color = c.green, r = 6) =>
    xml.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`);
  const write = (filename) => {
    const path = 'docs/figures/' + filename + '.svg';
    const data = xml.join('\n') + '\n</svg>';
    if (process.argv.includes('--write')) {
      mkdirSync(new URL('docs/figures/', root), { recursive: true });
      writeFileSync(new URL(path, root), data + '\n');
    } else if (read(path) !== data)
      throw new Error('Regenerate ' + path + ' with node scripts/diagrams.mjs --write');
    console.log(path);
  };
  txt(109, 60, 'Watershed Watch', 27, c.ink, 700);
  txt(1542, 60, section, 23, c.mute, 500, 'end');
  line('M58 94H1542', c.line, 1.6);
  txt(56, 164, title, 53, c.ink, 700);
  return { txt, lines, box, line, link, dot, write, c };
}

function architecture() {
  const { txt, lines, box, line, link, write, c } = sheet(
    'One visit across the field and lab',
    'Native apps use Firestore rules. Collector works through a callable and live reads. Review uses trusted checks. Only an approved revision enters the publisher. Public ArcGIS views isolate the dashboard from private records.',
    'System architecture',
  );
  box(56, 210, 995, 633, c.panel);
  txt(88, 262, 'Private workspace', 29, c.ink, 700);
  txt(1016, 261, 'Firebase Authentication', 23, c.green, 600, 'end');
  line('M88 287H1017');
  box(510, 312, 510, 497, c.bg, c.line);
  txt(540, 354, 'Firestore and Cloud Functions', 27, c.green, 700);
  txt(540, 387, 'One visit, its revisions and its audit trail', 21, c.mute);
  line('M539 412H991');
  const row = (y, client, app, action, title, detail) => {
    txt(90, y, client, 28, c.ink, 700);
    lines(90, y + 37, [app, action]);
    link(`M412 ${y + 25}H504`, 'green', true);
    txt(540, y + 8, title, 25, c.ink, 700);
    lines(540, y + 44, detail, 21);
  };
  row(353, 'Field apps', 'iPhone and Android', 'Save a field collection', '', []);
  row(526, 'Collector portal', 'Desktop entry and lab work', 'Compare spreadsheets', 'Collector service', [
    'Verify lab access and edit versions.',
    'Recheck rows before saving drafts.',
  ]);
  row(
    699,
    'Review console',
    'Reviewer and admin tools',
    'Decisions and feedback',
    'Validation and review API',
    ['Check readings and editor identities.', 'Record the independent decision.'],
  );
  txt(540, 454, 'Security rules', 25, c.ink, 700);
  txt(540, 488, 'Limit device writes to authorized work.', 21, c.mute);
  line('M88 469H379M88 642H379M539 645H991');
  link('M1022 733H1072Q1088 733 1088 717V282Q1088 266 1104 266H1125');
  box(1133, 210, 411, 119, c.pale);
  txt(1161, 254, 'Publisher', 28, c.green, 700);
  lines(1161, 293, ['Only the approved revision'], 22, c.ink);
  link('M1338 331V367');
  box(1133, 373, 411, 119, c.panel, c.line);
  txt(1161, 417, 'Private ArcGIS service', 27, c.ink, 700);
  txt(1161, 456, 'Approved geospatial records', 22, c.mute);
  link('M1338 494V560', 'blue');
  box(1133, 566, 411, 277, P.hemlock);
  txt(1161, 613, 'Public views', 28, '#FFFFFF', 700);
  lines(1161, 652, ['Allowlisted fields only', 'Query access'], 22, '#E2EEE6');
  line('M1161 710H1514', '#639A89', 1.6);
  txt(1161, 757, 'Water quality dashboard', 26, '#FFFFFF', 700);
  txt(1161, 798, 'Map, charts and CSV exports', 22, '#E2EEE6');
  write('architecture');
}
function flow() {
  const { txt, lines, box, line, link, write, c } = sheet(
    'How a reading reaches the map',
    'A saved visit stays private until explicit submission, validation, independent approval and publication. A blocked or returned record requires a new revision. Rejection ends review. A failed publication needs investigation. Only restricted ArcGIS views supply the public dashboard.',
    'Observation lifecycle',
  );
  const stage = (x, y, title, body, tone = c.panel, heading = c.ink) => {
    box(x, y, 331, 151, tone);
    txt(x + 22, y + 43, title, 27, heading, 700);
    lines(x + 22, y + 83, body, 21);
  };
  stage(56, 244, 'Private draft', ['Save a field visit or start', 'one in the lab.']);
  stage(442, 244, 'Submit', ['Freeze the readings and', 'keep their original units.']);
  stage(828, 244, 'Validate', ['Check values, timing', 'and completeness.']);
  stage(1214, 244, 'Review', ['An independent reviewer', 'examines the evidence.']);
  for (const x of [387, 773, 1159]) link('M' + (x + 3) + ' 320h44');
  txt(1187, 224, 'Ready for review', 20, c.green, 600, 'middle');
  link('M1380 398V580');
  txt(1400, 481, 'Approve', 22, c.green, 600);
  link('M995 397V477H625Q608 477 608 460V400', 'gold');
  link('M1245 397V460Q1245 477 1228 477H1000', 'gold');
  txt(917, 518, 'Blocking error or returned for correction', 22, c.gold, 600, 'middle');
  txt(789, 449, 'Revise and resubmit', 20, c.gold, 600, 'middle');
  txt(1124, 449, 'Return', 20, c.gold, 600, 'middle');
  line('M73 425V490Q73 508 91 508H368', c.line);
  lines(96, 458, ['A phone must finish syncing', 'before the lab can continue.'], 20);
  stage(1214, 586, 'Publish', ['Recheck the approval and', 'write to private ArcGIS.'], c.pale, c.green);
  stage(828, 586, 'Public views', ['Expose only approved', 'fields for querying.']);
  stage(442, 586, 'Dashboard', ['Show the current result in', 'the map, charts and CSV.'], c.pale, c.green);
  for (const x of [1214, 828]) link('M' + (x - 3) + ' 663h-45', 'blue');
  txt(1185, 565, 'Success', 20, c.blue, 600, 'middle');
  txt(56, 626, 'If a reviewer rejects', 24, c.ink, 700);
  lines(56, 666, ['The revision stays private.', 'Keep the decision on file.'], 21);
  line('M56 777H1544');
  txt(56, 827, 'If publishing fails', 24, c.gold, 700);
  txt(
    335,
    827,
    'Keep the approval on file. Inspect the failure and retry through the controlled publisher.',
    23,
    c.ink,
  );
  write('data-flow');
}

function mindMap() {
  const { txt, lines, box, line, dot, write, c } = sheet(
    'Who does what with a visit?',
    'Field collectors, lab editors and reviewers work on an observation with different permissions. Administrators manage access, operators maintain publication, and the public can explore approved results.',
    'People and responsibilities',
    dark,
  );
  const branch = (side, y, tone, owner, task, detail) => {
    const left = side === 'left',
      x = left ? 465 : 1097,
      base = left ? 56 : 1134;
    const a = left ? 663 : 937,
      b = left ? 538 : 1048,
      mid = 516;
    const y0 = y === mid ? mid : y < mid ? 455 : 577;
    line('M' + a + ' ' + y0 + 'C' + b + ' ' + y0 + ' ' + b + ' ' + y + ' ' + x + ' ' + y, c[tone], 3.4);
    dot(x, y, c[tone], 7);
    txt(base, y - 40, owner, 29, c[tone], 700);
    lines(base, y + 7, [task, detail], 22, c.ink);
  };
  branch(
    'left',
    287,
    'green',
    'Field collectors',
    'Record conditions and readings.',
    'Sync a private visit from a phone.',
  );
  branch(
    'left',
    516,
    'blue',
    'Lab editors',
    'Resume an authorized visit.',
    'Add results, check units and submit.',
  );
  branch(
    'left',
    745,
    'gold',
    'Reviewers',
    'Evaluate other people’s work.',
    'Approve, return or reject a revision.',
  );
  branch(
    'right',
    287,
    'blue',
    'Administrators',
    'Check accounts and lab grants.',
    'Keep reviewer roles in sync.',
  );
  branch(
    'right',
    516,
    'gold',
    'Release operators',
    'Monitor validation and publication.',
    'Maintain recovery procedures.',
  );
  branch(
    'right',
    745,
    'green',
    'Public visitors',
    'Explore approved site readings.',
    'Compare dates and export data.',
  );
  box(601, 397, 398, 238, c.panel, c.line, 119);
  txt(800, 489, 'One visit', 45, c.ink, 700, 'middle');
  lines(800, 538, ['A stable identity and a', 'history of scientific revisions'], 22, c.mute, 'middle');
  write('people');
}

architecture();
flow();
mindMap();
