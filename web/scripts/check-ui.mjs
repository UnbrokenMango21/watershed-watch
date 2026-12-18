#!/usr/bin/env node
/**
 * Static checks on the words and controls people see in the research workspace.
 *
 * Fails when a user-facing string or JSX text in app/, components/ or lib/ uses an em dash, an en dash
 * used as a dash, an exclamation mark, or a vague error phrase, and when a form control or an
 * icon-only button has no accessible name that can be found in the source, when a table heading has no
 * scope, and when a text colour falls below 4.5:1 on a surface it can sit on. Comments are not checked.
 *
 * Run: npm run check:ui (from web/). Exits 1 and lists every finding.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const folders = ['app', 'components', 'lib'];
const extensions = /\.(tsx|ts|mjs)$/;
const skip = /\.d\.(m?ts)$/;

/** Phrases that tell a person nothing about what happened or what to do next. */
const VAGUE = [/\boops\b/i, /something went wrong/i, /an error occurred/i, /unknown error/i, /please try again later/i];
const DASHES = [
  { pattern: /\u2014/, why: 'em dash; use a comma, a colon or a period' },
  { pattern: /\s\u2013\s/, why: 'en dash used as a dash; use a comma, a colon or a period' },
];
/** A word followed by "!" ends an exclamation. Code-like strings (!important, !==) do not match. */
const EXCLAIM = /[A-Za-z)][!](?=\s|$|["'”])/;

/** Strings that are never shown: imports, CSS class names, test ids, keys and URLs. */
function isCodeString(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) return true;
  if (ts.isLiteralTypeNode(parent)) return true;
  if (ts.isJsxAttribute(parent)) {
    const name = parent.name.getText();
    return !['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'label'].includes(name);
  }
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression.getText();
    if (/^(require|import|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|matchMedia|doc|collection|where|orderBy|httpsCallable)$/.test(callee.split('.').pop() ?? '')) return true;
  }
  return false;
}

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkFiles(path, out);
    else if (extensions.test(name) && !skip.test(name)) out.push(path);
  }
  return out;
}

const attributes = (element) => {
  const map = new Map();
  for (const attribute of element.attributes.properties) {
    if (ts.isJsxAttribute(attribute)) map.set(attribute.name.getText(), attribute.initializer);
    else map.set('...spread', attribute);
  }
  return map;
};
const literal = (initializer) => {
  if (!initializer) return true; // a bare attribute such as <input hidden />
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (ts.isJsxExpression(initializer) && initializer.expression && ts.isStringLiteralLike(initializer.expression)) return initializer.expression.text;
  return null; // an expression whose value is only known at run time
};
const tagOf = (node) => (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText();
const openingOf = (node) => (ts.isJsxElement(node) ? node.openingElement : node);

/** True when the element sits inside a <label> in the same component tree. */
function insideLabel(node) {
  for (let at = node.parent; at; at = at.parent) {
    if ((ts.isJsxElement(at) || ts.isJsxSelfClosingElement(at)) && tagOf(at) === 'label') return true;
    if (ts.isFunctionLike(at) && !ts.isArrowFunction(at)) return false;
  }
  return false;
}

/** True when the JSX children contain readable text (literal text or an expression that may be text). */
function hasText(element) {
  if (!ts.isJsxElement(element)) return false;
  for (const child of element.children) {
    if (ts.isJsxText(child) && child.text.trim()) return true;
    if (ts.isJsxExpression(child) && child.expression) {
      // {cond && <Icon />} is still an icon; anything else may produce text.
      const text = child.expression.getText();
      if (!/^[^<]*<Icon\b[^>]*\/>\s*\)?$/.test(text.replace(/\s+/g, ' ')) && !/^\(?\s*<Icon\b/.test(text)) return true;
    }
    if (ts.isJsxElement(child) && tagOf(child) !== 'Icon' && tagOf(child) !== 'svg' && hasText(child)) return true;
    if (ts.isJsxSelfClosingElement(child) && !['Icon', 'svg', 'img', 'IdentityReveal'].includes(tagOf(child))) return true;
  }
  return false;
}

const findings = [];
const files = folders.flatMap((folder) => walkFiles(join(root, folder)));
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const report = (node, message) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    findings.push(`${relative(root, file)}:${line + 1}: ${message}`);
  };
  const htmlFor = new Set();
  const labelledIds = new Set();
  const controls = [];
  const buttons = [];

  const checkWords = (node, value) => {
    for (const { pattern, why } of DASHES) if (pattern.test(value)) report(node, `${why}: ${JSON.stringify(value.trim().slice(0, 80))}`);
    for (const pattern of VAGUE) if (pattern.test(value)) report(node, `vague message, say what happened and what to do: ${JSON.stringify(value.trim().slice(0, 80))}`);
    if (EXCLAIM.test(value)) report(node, `exclamation mark: ${JSON.stringify(value.trim().slice(0, 80))}`);
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) checkWords(node, node.text);
    else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !isCodeString(node)) checkWords(node, node.text);
    else if (ts.isTemplateExpression(node)) {
      checkWords(node, [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('0'));
    }
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagOf(node);
      const attrs = attributes(openingOf(node));
      if (tag === 'label' && attrs.has('htmlFor')) {
        const value = literal(attrs.get('htmlFor'));
        htmlFor.add(typeof value === 'string' ? value : `expr:${attrs.get('htmlFor')?.getText()}`);
      }
      if (attrs.has('aria-labelledby')) {
        for (const id of String(literal(attrs.get('aria-labelledby')) ?? '').split(/\s+/)) labelledIds.add(id);
      }
      if (['input', 'select', 'textarea'].includes(tag)) controls.push(node);
      if (tag === 'button') buttons.push(node);
      if (tag === 'th' && !attrs.has('scope') && !attrs.has('...spread')) report(node, '<th> has no scope: use scope="col" for column headings and scope="row" for row headings');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  for (const node of controls) {
    const attrs = attributes(openingOf(node));
    const type = literal(attrs.get('type'));
    if (['hidden', 'submit', 'button', 'reset'].includes(String(type))) continue;
    if (attrs.has('...spread') || attrs.has('aria-label') || attrs.has('aria-labelledby') || insideLabel(node)) continue;
    const id = attrs.get('id');
    if (id) {
      const value = literal(id);
      if ((typeof value === 'string' && htmlFor.has(value)) || (value === null && htmlFor.has(`expr:${id.getText()}`))) continue;
      if (value === null && [...htmlFor].some((entry) => entry.startsWith('expr:'))) continue; // dynamic ids paired in the same file
    }
    report(node, `<${tagOf(node)}> has no label: wrap it in <label>, pair it with htmlFor, or give it aria-label`);
  }
  for (const node of buttons) {
    const attrs = attributes(openingOf(node));
    if (attrs.has('...spread') || attrs.has('aria-label') || attrs.has('aria-labelledby') || hasText(node)) continue;
    report(node, '<button> shows only an icon: give it an aria-label that says what it does');
  }
}

/* ------------------------------------------------------------ contrast
   Text colours from globals.css, resolved against the generated brand tokens in light and dark, must
   reach 4.5:1 on every surface and tinted panel they can sit on. */
const tokens = readFileSync(join(root, 'app/brand-tokens.css'), 'utf8');
const globals = readFileSync(join(root, 'app/globals.css'), 'utf8');
const block = (css, selector) => {
  const start = css.indexOf(selector + ' {');
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const lightTokens = block(tokens, ':root');
const darkTokens = { ...lightTokens, ...block(tokens, ':root[data-theme="dark"]') };
const consoleVars = block(globals, ':root');
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function resolve(value, theme, depth = 0) {
  if (depth > 8) throw new Error('check-ui: variable loop at ' + value);
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return rgb(v);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) return resolve(theme[ref[1]] ?? consoleVars[ref[1]] ?? '', theme, depth + 1);
  const mix = /^color-mix\(in srgb,\s*(var\(--[\w-]+\)|#[0-9a-f]{6})\s+(\d+)%,\s*(var\(--[\w-]+\)|#[0-9a-f]{6})\)$/i.exec(v);
  if (mix) {
    const a = resolve(mix[1], theme, depth + 1), b = resolve(mix[3], theme, depth + 1), p = Number(mix[2]) / 100;
    return a.map((x, i) => Math.round(x * p + b[i] * (1 - p)));
  }
  return null;
}
const luminance = (c) => {
  const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const TEXT = ['--text', '--text-secondary', '--text-muted', '--brand-700', '--error', '--warning', '--alert', '--ok', '--info'];
const SURFACES = ['--bg', '--surface', '--surface-sunken', '--surface-raised', '--surface-field', '--brand-050', '--error-bg', '--warning-bg', '--alert-bg', '--ok-bg', '--info-bg'];
const PILLS = ['submitted', 'review', 'attention', 'approved', 'published'].map((s) => [`--pww-status-${s}-text`, `--pww-status-${s}-bg`]);
const PAIRS = [...TEXT.flatMap((text) => SURFACES.map((surface) => [text, surface])), ['--on-brand', '--brand-700'], ...PILLS];
for (const [name, theme] of [['light', lightTokens], ['dark', darkTokens]]) {
  for (const [text, surface] of PAIRS) {
    const fg = resolve(`var(${text})`, theme), bg = resolve(`var(${surface})`, theme);
    if (!fg || !bg) { findings.push(`app/globals.css: cannot resolve ${text} or ${surface} to a colour for the contrast check`); continue; }
    const ratio = contrast(fg, bg);
    if (ratio < 4.5) findings.push(`app/globals.css: ${text} on ${surface} is ${ratio.toFixed(2)}:1 in ${name} mode, below 4.5:1`);
  }
}

if (findings.length) {
  console.error(`check-ui: ${findings.length} finding${findings.length === 1 ? '' : 's'}`);
  for (const line of findings) console.error('  ' + line);
  process.exit(1);
}
console.log(`check-ui: ${files.length} files, no findings`);
