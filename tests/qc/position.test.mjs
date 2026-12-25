import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notesFor, pastedCoordinates, positionSource } from '../../web/lib/position.mjs';

test('a position not read by GPS says so once, after the collector’s own words', () => {
  const typed = notesFor('Bank slumped.', 'typed', 50);
  assert.equal(typed, 'Bank slumped.\n[Position typed in by the collector, not read by GPS. Within about 50 m by their estimate.]');
  assert.equal(positionSource(typed), 'typed');
  const map = notesFor(typed, 'map', '100');
  assert.equal(map, 'Bank slumped.\n[Position placed on a map by the collector, not read by GPS. Within about 100 m by their estimate.]');
  assert.equal(positionSource(map), 'map');
  assert.equal(notesFor(map, 'gps', 8), 'Bank slumped.');
  assert.equal(notesFor(notesFor(null, 'map', 10), 'gps', 8), null);
  assert.equal(positionSource(undefined), 'gps');
  assert.equal(notesFor('Note', 'typed', ''), 'Note', 'no estimate, no claim about one');
});

test('the web writes the same words as both phone apps', () => {
  const kotlin = readFileSync(new URL('../../Phone App/Android App/app/src/main/java/org/watershed/pawatershedwatch/Position.kt', import.meta.url), 'utf8');
  for (const part of ['"typed in"', '"placed on a map"', 'by the collector, not read by GPS. Within about ', ' m by their estimate.]']) assert.ok(kotlin.includes(part), part);
});

test('pasted coordinates are read, and anything else is refused', () => {
  assert.deepEqual(pastedCoordinates('40.7934, -77.8600'), { latitude: 40.7934, longitude: -77.86 });
  assert.deepEqual(pastedCoordinates('40.7934° N, 77.86° W'), { latitude: 40.7934, longitude: -77.86 });
  for (const bad of ['', '40.7934', '95.1, -77.8', '0.0, 0.0', 'State College, PA', '-40.1 S, 77.8 W', '40, -77']) assert.equal(pastedCoordinates(bad), null, bad);
});
