import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupGeography, GEOGRAPHY_SOURCES } from '../../profile/coordinate_proposals.mjs';

const reviewerAuth = { getUser: async () => ({ disabled: false, email: 'r@example.test', emailVerified: true, customClaims: { role: 'QC_REVIEWER' } }) };
const collectorAuth = { getUser: async () => ({ disabled: false, email: 'c@example.test', emailVerified: true, customClaims: { role: 'COLLECTOR' } }) };
const json = (body) => ({ ok: true, json: async () => body });

function fakeFetch(map) {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    for (const [needle, body] of Object.entries(map)) if (String(url).includes(needle)) return body instanceof Error ? Promise.reject(body) : json(body);
    return { ok: false, json: async () => ({}) };
  };
  return { impl, calls };
}

test('lookup returns county and watershed names from Census and USGS for a reviewer', async () => {
  const { impl, calls } = fakeFetch({
    'State_County': { features: [{ attributes: { BASENAME: 'Centre', NAME: 'Centre County', STATE: '42' } }] },
    'MapServer/5/query': { features: [{ attributes: { name: 'Spring Creek', huc10: '0205020401' } }] },
    'MapServer/6/query': { features: [{ attributes: { name: 'Slab Cabin Run', huc12: '020502040102' } }] },
  });
  const result = await lookupGeography({ auth: reviewerAuth, uid: 'r', data: { latitude: 40.7934, longitude: -77.86 }, fetchImpl: impl });
  assert.deepEqual(result, { county: 'Centre', countyFullName: 'Centre County', watershed: 'Spring Creek', huc10: '0205020401',
    subwatershed: 'Slab Cabin Run', huc12: '020502040102', sources: GEOGRAPHY_SOURCES });
  assert.equal(calls.length, 3);
  assert.ok(calls.every(url => url.includes('geometry=-77.86%2C40.7934') && url.includes('inSR=4326')), 'longitude first, WGS84');
});

test('a service that fails or finds nothing leaves that part empty instead of guessing', async () => {
  const { impl } = fakeFetch({ 'State_County': new Error('timeout'), 'MapServer/5/query': { features: [] }, 'MapServer/6/query': { error: { code: 500 } } });
  const result = await lookupGeography({ auth: reviewerAuth, uid: 'r', data: { latitude: 40.79, longitude: -77.86 }, fetchImpl: impl });
  assert.equal(result.county, null);
  assert.equal(result.watershed, null);
  assert.equal(result.subwatershed, null);
});

test('lookup is reviewer-only and accepts only a valid point', async () => {
  const { impl, calls } = fakeFetch({});
  await assert.rejects(lookupGeography({ auth: collectorAuth, uid: 'c', data: { latitude: 40.79, longitude: -77.86 }, fetchImpl: impl }), error => error.code === 'permission-denied');
  await assert.rejects(lookupGeography({ auth: reviewerAuth, uid: 'r', data: { latitude: 0, longitude: 0 }, fetchImpl: impl }), error => error.code === 'invalid-argument');
  await assert.rejects(lookupGeography({ auth: reviewerAuth, uid: 'r', data: { latitude: 40.79, longitude: -77.86, siteId: 'x' }, fetchImpl: impl }), error => error.code === 'invalid-argument');
  assert.equal(calls.length, 0, 'nothing is fetched before the caller is authorised');
});
