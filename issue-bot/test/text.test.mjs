import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { areasOf, fixedIssues, formAnswer, typeOf } from '../src/text.mjs';

const { repositories } = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
const areas = (repository, title, body = '') => areasOf({ title, body }, repositories[repository].areas);

test('finds the issues a text fixes', () => {
  assert.deepEqual(fixedIssues('Add the module option (#17)\n\nFor #16'), [16]);
  assert.deepEqual(fixedIssues('- For #16, #18 and #19'), [16, 18, 19]);
  assert.deepEqual(fixedIssues('Fixes #16. Also closes: #17, resolved #18'), [16, 17, 18]);
  assert.deepEqual(fixedIssues('For #16\nFixes #16'), [16]);
});

test('ignores numbers that are not a fix', () => {
  assert.deepEqual(fixedIssues('Part of #16'), []);
  assert.deepEqual(fixedIssues('Docs for #16, see #17'), []);
  assert.deepEqual(fixedIssues('For example #16'), []);
  assert.deepEqual(fixedIssues('Write `Fixes #16`\n```\nFor #17\n```\n<!-- Closes #18 -->'), []);
  assert.deepEqual(fixedIssues('prefixes #16'), []);
  assert.deepEqual(fixedIssues(null), []);
});

test('reads an issue form answer', () => {
  const body = '### Package\r\n\r\n@masonlab/test-shards\r\n\r\n### Version\r\n\r\n_No response_';
  assert.equal(formAnswer(body, 'Package'), '@masonlab/test-shards');
  assert.equal(formAnswer(body, 'Version'), '');
  assert.equal(formAnswer(body, 'Page'), '');
  assert.equal(formAnswer(null, 'Package'), '');
});

test('reads the type from a title, or says nothing', () => {
  assert.equal(typeOf('primeuix: option for the module the preset imports from'), 'enhancement');
  assert.equal(typeOf('plan throws on an empty folder'), 'bug');
  assert.equal(typeOf('README: wrong package name'), 'documentation');
  assert.equal(typeOf('How do I pin a project to one shard?'), 'question');
  assert.equal(typeOf('npm: plan whole Nx projects per shard (--runner nx)'), undefined);
});

test('reads the area from the package, then the title, then the text', () => {
  assert.deepEqual(areas('test-shards', 'npm: plan whole Nx projects per shard', 'the .NET tool too'), ['npm']);
  assert.deepEqual(areas('test-shards', 'Plan fails', '### Package\n\nMasonLab.TestShards\n\n### What\n\nnpm'), ['dotnet']);
  assert.deepEqual(areas('test-shards', 'Plan fails', 'I run npx test-shards plan'), ['npm']);
  assert.deepEqual(areas('design-tokens', 'primeuix: option for the module', 'the `check` command'), ['library']);
  assert.deepEqual(areas('test-shards', 'Plan fails'), []);
  assert.deepEqual(areasOf({ title: 'anything', body: null }), []);
});

test('matches whole names only, and the longest one', () => {
  assert.deepEqual(areas('test-shards', 'behind nginx'), []);
  assert.deepEqual(areas('design-tokens', 'MasonLab.DesignTokens.Tool'), ['cli']);
  assert.deepEqual(areas('design-tokens', 'MasonLab.DesignTokens'), ['library']);
  assert.deepEqual(areas('test-shards', '@masonlab/test-shards'), ['npm']);
});

test('tells the packages of one family apart', () => {
  assert.deepEqual(areas('vault', 'MasonLab.Vault.Database.MongoDB.EntityFrameworkCore'), ['mongodb']);
  assert.deepEqual(areas('vault', 'MasonLab.Vault.Database.Npgsql'), ['database']);
  assert.deepEqual(areas('vault', 'masonlab-vault-sqlalchemy'), ['python']);
  assert.deepEqual(areas('problem-details', '@masonlab/ng-problem-details'), ['angular']);
  assert.deepEqual(areas('problem-details', '@masonlab/problem-details'), ['core']);
  assert.deepEqual(areas('problem-details', 'masonlab_problem_details_http'), ['dart-http']);
  assert.deepEqual(areas('dataport', 'MasonLab.DataPort.Excel.Templates'), ['excel']);
});
