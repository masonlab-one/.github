import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { IssueBot } from '../src/bot.mjs';
import { FakeGitHub } from './fake-github.mjs';

const settings = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
const bot = (github, repository = 'design-tokens') =>
  new IssueBot(github, settings, `masonlab-one/${repository}`, () => {});
const human = { type: 'User' };
const push = (id, message) => ({ commits: [{ id, message }] });
const run = (tag, file = 'release.yml') => ({
  workflow_run: { id: 1, event: 'push', head_branch: tag, path: `.github/workflows/${file}` },
});
const succeeded = (name) => [{ name, conclusion: 'success' }];

test('labels a new issue and creates the labels the repository is missing', async () => {
  const github = new FakeGitHub({
    labels: ['Bug'],
    issues: [{ number: 16, title: 'primeuix: option for the module the preset imports from' }],
  });
  await bot(github).handle('issues', { action: 'opened', issue: { number: 16 } });
  assert.deepEqual(github.labelsOn(16), ['area: library', 'enhancement', 'status: needs triage']);
  assert.ok(github.labelNames.has('area: packaging') && github.labelNames.has('status: released'));
  assert.ok(!github.labelNames.has('bug'), 'label names ignore case on GitHub');
});

test('keeps the type a form or a person set', async () => {
  const github = new FakeGitHub({ issues: [{ number: 1, title: 'Add a flag', labels: ['bug', 'area: cli'] }] });
  await bot(github).handle('issues', { action: 'opened', issue: { number: 1 } });
  assert.deepEqual(github.labelsOn(1), ['area: cli', 'bug', 'status: needs triage']);
});

test('an edit adds labels only until someone has checked the issue', async () => {
  const github = new FakeGitHub({
    issues: [
      { number: 1, title: 'npm: plan', labels: ['status: needs triage'] },
      { number: 2, title: 'npm: plan', labels: ['bug'] },
    ],
  });
  for (const number of [1, 2]) {
    await bot(github, 'test-shards').handle('issues', { action: 'edited', issue: { number } });
  }
  assert.deepEqual(github.labelsOn(1), ['area: npm', 'status: needs triage']);
  assert.deepEqual(github.labelsOn(2), ['bug']);
});

test('a milestone ends the triage, and the reporter answering ends needs info', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 1, user: { id: 7 }, labels: ['bug', 'status: needs triage', 'status: needs info'] }],
  });
  await bot(github).handle('issues', { action: 'milestoned', issue: { number: 1 } });
  const issue = { ...(await github.issue(1)), user: { id: 7 } };
  await bot(github).handle('issue_comment', { issue, comment: { user: { id: 8 } } });
  assert.deepEqual(github.labelsOn(1), ['bug', 'status: needs info']);
  await bot(github).handle('issue_comment', { issue, comment: { user: { id: 7 } } });
  assert.deepEqual(github.labelsOn(1), ['bug']);
});

test('a push labels open issues that have no label, and leaves pull requests alone', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 1, title: 'npm: plan' }, { number: 2, pull_request: {} }, { number: 3, labels: ['bug'] }],
  });
  await bot(github, 'test-shards').handle('push', push('abc', 'Install the issue bot'));
  assert.deepEqual(github.labelsOn(1), ['area: npm', 'status: needs triage']);
  assert.deepEqual(github.labelsOn(2), []);
  assert.deepEqual(github.labelsOn(3), ['bug']);
});

test('from merge to release: the issue closes only when its version is published', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 16, labels: ['enhancement', 'area: library', 'status: needs triage'] }],
    pullRequests: { abc: [{ merged_at: 'now', user: human, body: 'For #16' }] },
    milestones: [{ number: 4, title: '0.2.0', state: 'open' }],
    tags: { 'v0.2.0': ['abc'] },
    jobs: [...succeeded('nuget'), { name: 'binaries-macos', conclusion: 'failure' }],
  });
  await bot(github).handle('push', push('abc', 'Add the module option (#17)'));
  await bot(github).handle('push', push('abc', 'Add the module option (#17)'));
  assert.deepEqual(github.labelsOn(16), ['area: library', 'enhancement', 'status: awaiting release']);
  assert.equal(github.store.get(16).state, 'open');
  assert.equal(github.commentsOn(16).length, 1, 'a re-run does not comment twice');

  await bot(github).handle('workflow_run', run('v0.2.0'));
  assert.deepEqual(github.labelsOn(16), ['area: library', 'enhancement', 'status: released']);
  assert.equal(github.store.get(16).state, 'closed');
  assert.equal(github.store.get(16).milestone.number, 4);
  assert.equal(github.milestoneList[0].state, 'closed');
  assert.match(github.commentsOn(16)[1], /Released in \[v0\.2\.0\]\(.*\/design-tokens\/releases\/tag\/v0\.2\.0\)/);

  await bot(github).handle('issues', { action: 'reopened', issue: { number: 16 } });
  assert.deepEqual(github.labelsOn(16), ['area: library', 'enhancement', 'status: needs triage']);
});

test('a pre-release closes nothing, and the final release after it does', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 16, labels: ['bug', 'area: library', 'status: awaiting release'] }],
    milestones: [{ number: 4, title: '0.2.0-preview.1', state: 'open' }],
    tags: { 'v0.2.0-preview.1': ['abc'], 'v0.2.0-rc.1': ['abc'], 'v0.2.0': ['abc'] },
    jobs: succeeded('nuget'),
  });
  github.store.get(16).comments.push({ user: { login: 'github-actions[bot]' }, body: '<!-- issue-bot:fix abc -->' });
  for (const tag of ['v0.2.0-preview.1', 'v0.2.0-rc.1']) {
    await bot(github).handle('workflow_run', run(tag));
    assert.equal(github.store.get(16).state, 'open', tag);
    assert.deepEqual(github.labelsOn(16), ['area: library', 'bug', 'status: awaiting release']);
    assert.equal(github.commentsOn(16).length, 1, 'no comment says it is released');
    assert.equal(github.milestoneList[0].state, 'open');
  }
  await bot(github).handle('workflow_run', run('v0.2.0'));
  assert.equal(github.store.get(16).state, 'closed');
  assert.match(github.commentsOn(16)[1], /Released in \[v0\.2\.0\]/);
});

test('nothing closes when the package was not published or the tag lacks the fix', async () => {
  for (const change of [{ jobs: [{ name: 'nuget', conclusion: 'failure' }] }, { jobs: [] }, { tags: { 'v0.2.0': [] } }]) {
    const github = new FakeGitHub({
      issues: [{ number: 16 }],
      tags: { 'v0.2.0': ['abc'] },
      jobs: succeeded('nuget'),
      ...change,
    });
    await bot(github).handle('push', push('abc', 'For #16'));
    await bot(github).handle('workflow_run', run('v0.2.0'));
    assert.equal(github.store.get(16).state, 'open');
    assert.ok(github.labelsOn(16).includes('status: awaiting release'));
  }
});

test('an npm issue waits for the npm release, not the NuGet one', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 7, labels: ['area: npm'] }],
    tags: { 'v0.1.2': ['abc'], 'npm-v0.2.0': ['abc'] },
    jobs: [...succeeded('nuget'), ...succeeded('npm')],
  });
  await bot(github, 'test-shards').handle('push', push('abc', 'For #7'));
  await bot(github, 'test-shards').handle('workflow_run', run('v0.1.2'));
  assert.equal(github.store.get(7).state, 'open');
  await bot(github, 'test-shards').handle('workflow_run', run('npm-v0.2.0', 'release-npm.yml'));
  assert.equal(github.store.get(7).state, 'closed');
});

test('an issue about both packages closes after the second release', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 7, labels: ['area: npm', 'area: dotnet'] }],
    tags: { 'v0.1.2': ['abc'], 'npm-v0.2.0': ['abc'] },
    jobs: [...succeeded('nuget'), ...succeeded('npm')],
  });
  await bot(github, 'test-shards').handle('push', push('abc', 'For #7'));
  await bot(github, 'test-shards').handle('workflow_run', run('v0.1.2'));
  assert.equal(github.store.get(7).state, 'open');
  await bot(github, 'test-shards').handle('workflow_run', run('npm-v0.2.0', 'release-npm.yml'));
  assert.equal(github.store.get(7).state, 'closed');
  assert.equal(github.commentsOn(7).length, 3);
});

test('without an area, a repository with several releases keeps the issue open and flags it', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 7, labels: ['bug'] }],
    tags: { 'v0.1.2': ['abc'] },
    jobs: succeeded('nuget'),
  });
  await bot(github, 'test-shards').handle('push', push('abc', 'For #7'));
  await bot(github, 'test-shards').handle('workflow_run', run('v0.1.2'));
  assert.equal(github.store.get(7).state, 'open');
  assert.ok(github.labelsOn(7).includes('status: needs triage'));
});

test('a second fix after a release needs a release of its own', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 16 }],
    tags: { 'v0.2.0': ['abc'], 'v0.2.1': ['abc', 'def'] },
    jobs: succeeded('nuget'),
  });
  await bot(github).handle('push', push('abc', 'For #16'));
  await bot(github).handle('workflow_run', run('v0.2.0'));
  await github.updateIssue(16, { state: 'open' });
  await bot(github).handle('issues', { action: 'reopened', issue: { number: 16 } });
  await bot(github).handle('push', push('def', 'For #16'));
  await bot(github).handle('workflow_run', run('v0.2.1'));
  assert.equal(github.store.get(16).state, 'closed');
  assert.match(github.commentsOn(16).at(-1), /v0\.2\.1/);
});

test('only its own comments count as records', async () => {
  const github = new FakeGitHub({
    issues: [
      {
        number: 16,
        labels: ['status: awaiting release'],
        comments: [{ user: { login: 'someone' }, body: '<!-- issue-bot:fix abc -->' }],
      },
    ],
    tags: { 'v0.2.0': ['abc'] },
    jobs: succeeded('nuget'),
  });
  await bot(github).handle('workflow_run', run('v0.2.0'));
  assert.equal(github.store.get(16).state, 'open');
});

test('ignores Dependabot, pull request numbers and issues that do not exist', async () => {
  const github = new FakeGitHub({
    issues: [{ number: 5, labels: ['bug'] }, { number: 6, pull_request: {} }],
    pullRequests: { dep: [{ merged_at: 'now', user: { type: 'Bot' }, body: 'Fixes #5' }] },
  });
  await bot(github).handle('push', push('dep', 'Bump a package. Fixes #5'));
  await bot(github).handle('push', push('abc', 'Fixes #6, #999'));
  assert.deepEqual(github.labelsOn(5), ['bug']);
  assert.deepEqual(github.labelsOn(6), []);
});

test('one workflow can release several packages, told apart by their tags', async () => {
  const github = new FakeGitHub({
    issues: [
      { number: 1, labels: ['area: dart'] },
      { number: 2, labels: ['area: dart-dio'] },
    ],
    tags: { 'masonlab_problem_details_dio-v0.2.0': ['abc'] },
    jobs: succeeded('publish / Publish to pub.dev'),
  });
  await bot(github, 'problem-details').handle('push', push('abc', 'For #1, #2'));
  await bot(github, 'problem-details').handle('workflow_run', run('masonlab_problem_details_dio-v0.2.0', 'release-dart.yml'));
  assert.equal(github.store.get(1).state, 'open');
  assert.equal(github.store.get(2).state, 'closed');
});

test('a release run that is still going closes its issues when it asks for it', async () => {
  const { workflow_run: release } = run('v0.2.0');
  const github = new FakeGitHub({
    issues: [{ number: 16 }],
    tags: { 'v0.2.0': ['abc'] },
    jobs: [...succeeded('nuget'), { name: 'macos', conclusion: null }],
    runs: { 42: release },
  });
  await bot(github).handle('push', push('abc', 'For #16'));
  await bot(github).handle('workflow_dispatch', { inputs: { run: '42' } });
  assert.equal(github.store.get(16).state, 'closed');
  await bot(github).handle('workflow_run', { workflow_run: release });
  assert.equal(github.commentsOn(16).length, 2);
});
