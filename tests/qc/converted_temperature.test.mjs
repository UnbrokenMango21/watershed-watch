import test from 'node:test';
import assert from 'node:assert/strict';
import { formatConvertedTemperature, formatNumber } from '../../web/lib/format.ts';

test('a converted temperature is readable and its stored digits remain available', () => {
  const original = 52.519999999999996;
  assert.deepEqual(formatConvertedTemperature(original), {
    display: '52.52',
    stored: '52.519999999999996',
    rounded: true,
  });
  assert.equal(formatNumber(original), '52.519999999999996', 'entered readings keep full precision');
  assert.equal(formatConvertedTemperature(-1.6666666666666667).display, '-1.67');
});

test('exact conversions, zero and missing values stay distinct', () => {
  for (const value of [32, -2.75, 0]) {
    assert.deepEqual(formatConvertedTemperature(value), {
      display: String(value),
      stored: String(value),
      rounded: false,
    });
  }
  assert.equal(formatConvertedTemperature(0.00013465).display, '0.000135');
  assert.equal(formatConvertedTemperature(-0.00028).display, '-0.00028');
  for (const value of [null, undefined, NaN, Infinity, -Infinity]) {
    assert.equal(formatConvertedTemperature(value), null);
  }
});
