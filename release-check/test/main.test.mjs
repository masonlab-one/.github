import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../src/main.mjs', import.meta.url));
const workspace = mkdtempSync(join(tmpdir(), 'release-check-'));
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd: workspace,
    encoding: 'utf8',
  }).trim();

// One commit on main, and one that never got there.
git('init', '-q', '-b', 'main');
writeFileSync(
  join(workspace, 'CHANGELOG.md'),
  '# Changelog\n\n## [1.2.0] - 2027-01-02\n\n## [1.2.0-preview.1] - 2027-01-01\n\n## [1.2.0-dev.1]\n\nSee [1.1.0].\n',
);
git('add', '.');
git('commit', '-qm', 'On main');
const onMain = git('rev-parse', 'HEAD');
git('update-ref', 'refs/remotes/origin/main', onMain);
git('commit', '-qm', 'On a branch', '--allow-empty');
const onBranch = git('rev-parse', 'HEAD');
after(() => rmSync(workspace, { recursive: true, force: true }));

/** Runs the action as GitHub does. `release` is what the API answers for the tag: [status, body]. */
async function release(tag, { answer = [404, {}], sha = onMain, ...env } = {}) {
  const asked = [];
  const server = createServer((request, response) => {
    asked.push(request.url);
    response.writeHead(answer[0], { 'content-type': 'application/json' }).end(JSON.stringify(answer[1]));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const output = join(workspace, '.git', 'output');
  writeFileSync(output, '');
  try {
    const { stdout, code = 0 } = await run(process.execPath, [script], {
      env: {
        PATH: process.env.PATH,
        GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
        GITHUB_OUTPUT: output,
        GITHUB_REF_NAME: tag,
        GITHUB_REF_TYPE: 'tag',
        GITHUB_REPOSITORY: 'acme/widgets',
        GITHUB_SHA: sha,
        GITHUB_WORKSPACE: workspace,
        INPUT_CHANGELOG: 'CHANGELOG.md',
        INPUT_FORMAT: 'semver',
        INPUT_PREFIX: 'v',
        INPUT_TOKEN: 'token',
        ...env,
      },
    }).catch((error) => error);
    return { code, stdout, asked, output: readFileSync(output, 'utf8') };
  } finally {
    server.close();
  }
}

test('a preview passes and is reported as a pre-release', async () => {
  const { code, output, asked } = await release('v1.2.0-preview.1', { answer: [200, { prerelease: true }] });
  assert.equal(code, 0);
  assert.equal(output, 'version=1.2.0-preview.1\nprerelease=true\n');
  assert.deepEqual(asked, ['/repos/acme/widgets/releases/tags/v1.2.0-preview.1']);
});

test('a final version passes, with or without a GitHub release', async () => {
  for (const answer of [[200, { prerelease: false }], [404, {}]]) {
    const { code, output } = await release('v1.2.0', { answer });
    assert.equal(code, 0);
    assert.equal(output, 'version=1.2.0\nprerelease=false\n');
  }
});

test('another prefix works', async () => {
  const { code, output } = await release('npm-v1.2.0', { INPUT_PREFIX: 'npm-v' });
  assert.equal(code, 0);
  assert.match(output, /^version=1\.2\.0\n/);
});

for (const [name, tag, options, message] of [
  ['a name outside the standard', 'v1.2.0-dev.1', {}, /"1\.2\.0-dev\.1" isn't a version we publish\. Use 1\.2\.0-preview/],
  ['a commit that is not on main', 'v1.2.0', { sha: onBranch }, /isn't on main/],
  ['a version the changelog only mentions', 'v1.1.0', {}, /no section for 1\.1\.0/],
  ['a missing changelog', 'v1.2.0', { INPUT_CHANGELOG: 'docs/CHANGELOG.md' }, /There is no docs\/CHANGELOG\.md/],
  ['a tag with another prefix', 'npm-v1.2.0', {}, /doesn't start with "v"/],
  ['a run that no tag started', 'main', { GITHUB_REF_TYPE: 'branch' }, /not from the branch main/],
  ['a preview shown as the latest release', 'v1.2.0-preview.1', { answer: [200, { prerelease: false }] }, /isn't marked as a pre-release/],
  ['a final version marked as a pre-release', 'v1.2.0', { answer: [200, { prerelease: true }] }, /is marked as a pre-release/],
  ['an error from GitHub', 'v1.2.0', { answer: [500, {}] }, /could not finish: GitHub answered 500/],
  ['a commit git does not know', 'v1.2.0', { sha: '0'.repeat(40) }, /could not finish/],
  ['an unknown format', 'v1.2.0', { INPUT_FORMAT: 'npm' }, /could not finish: format must be/],
]) {
  test(`refuses ${name}`, async () => {
    const { code, stdout, output } = await release(tag, options);
    assert.equal(code, 1);
    assert.match(stdout, /^::error title=Release check::/);
    assert.match(stdout, message);
    assert.equal(output, '', 'a refused release hands nothing to the next steps');
  });
}

test('names every problem at once', async () => {
  const { stdout } = await release('v9.9.9-beta', { sha: onBranch });
  assert.equal(stdout.match(/::error/g).length, 3);
});
