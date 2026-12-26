import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const { parameters } = JSON.parse(read('firebase/remoteconfig.template.json'));
const minimum = (key) => Number(parameters[key].defaultValue.value);

test('both apps ask for the minimum build under the name the server template uses', () => {
  const ios = read('Phone App/iPhone App/PAWatershedWatch/PAWatershedWatch/AppVersionGate.swift');
  const android = read('Phone App/Android App/app/src/main/java/org/watershed/pawatershedwatch/AppVersionGate.kt');
  assert.match(ios, /minimumBuildKey = "ios_minimum_build"/);
  assert.match(android, /MINIMUM_BUILD_KEY = "android_minimum_build"/);
  assert.deepEqual(Object.keys(parameters).sort(), ['android_minimum_build', 'ios_minimum_build']);
});

test('the minimum never asks people for a build that does not exist', () => {
  const project = read('Phone App/iPhone App/PAWatershedWatch/PAWatershedWatch.xcodeproj/project.pbxproj');
  const ios = Math.min(...[...project.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((match) => Number(match[1])));
  const android = Number(/versionCode = (\d+)/.exec(read('Phone App/Android App/app/build.gradle.kts'))[1]);
  assert.ok(minimum('ios_minimum_build') > 0 && minimum('ios_minimum_build') <= ios);
  assert.ok(minimum('android_minimum_build') > 0 && minimum('android_minimum_build') <= android);
});
