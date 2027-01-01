import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readVersion } from '../src/version.mjs';

const verdict = (version, format) => {
  const { valid, prerelease } = readVersion(version, format);
  return valid ? (prerelease ? 'pre-release' : 'final') : 'refused';
};

for (const [version, expected] of Object.entries({
  '1.2.3': 'final',
  '0.10.0': 'final',
  '1.2.3-preview.1': 'pre-release',
  '1.2.3-preview.10': 'pre-release',
  '1.2.3-rc.1': 'pre-release',
  '1.2.3-preview': 'refused',
  '1.2.3-preview.0': 'refused',
  '1.2.3-preview.01': 'refused',
  '1.2.3-preview.1.2': 'refused',
  '1.2.3-Preview.1': 'refused',
  '1.2.3-rc1': 'refused',
  '1.2.3-dev.1': 'refused',
  '1.2.3-alpha.1': 'refused',
  '1.2.3-beta.1': 'refused',
  '1.2.3+build': 'refused',
  '1.2.3b1': 'refused',
  '1.2': 'refused',
  '1.2.3.4': 'refused',
  '01.2.3': 'refused',
  'v1.2.3': 'refused',
  ' 1.2.3': 'refused',
  '1.2.3\n': 'refused',
  '': 'refused',
})) {
  test(`semver: ${JSON.stringify(version)} is ${expected}`, () => assert.equal(verdict(version), expected));
}

for (const [version, expected] of Object.entries({
  '1.2.3': 'final',
  '1.2.3b1': 'pre-release',
  '1.2.3rc2': 'pre-release',
  '1.2.3-preview.1': 'refused',
  '1.2.3-rc.1': 'refused',
  '1.2.3a1': 'refused',
  '1.2.3b0': 'refused',
  '1.2.3.dev1': 'refused',
})) {
  test(`python: ${version} is ${expected}`, () => assert.equal(verdict(version, 'python'), expected));
}

test('an unknown format stops the check', () => {
  for (const format of ['npm', '', 'toString']) assert.throws(() => readVersion('1.2.3', format), /semver or python/);
});
