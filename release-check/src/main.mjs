import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from './check.mjs';

const { env } = process;
const input = (name) => env[`INPUT_${name.toUpperCase()}`] ?? '';
const git = (...args) => execFileSync('git', args, { cwd: env.GITHUB_WORKSPACE, stdio: 'pipe', encoding: 'utf8' });
const tag = env.GITHUB_REF_NAME;
const changelogPath = input('changelog');

const source = {
  onMain() {
    try {
      git('rev-parse', '--verify', '--quiet', 'origin/main');
    } catch {
      throw new Error('origin/main is missing: check out with "fetch-depth: 0" before this step');
    }
    try {
      git('merge-base', '--is-ancestor', env.GITHUB_SHA, 'origin/main');
      return true;
    } catch (error) {
      if (error.status === 1) return false;
      throw error;
    }
  },
  changelog() {
    const file = join(env.GITHUB_WORKSPACE, changelogPath);
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  },
  async githubRelease() {
    const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/releases/tags/${encodeURIComponent(tag)}`;
    const response = await fetch(url, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${input('token')}` },
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`GitHub answered ${response.status} when asked for the release ${tag}`);
    return response.json();
  },
};

// A message ends at a line break, and GitHub decodes %25, %0D and %0A.
const escape = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const fail = (message) => {
  console.log(`::error title=Release check::${escape(message)}`);
  process.exitCode = 1;
};

try {
  const { problems, version, prerelease } = await check(
    { refType: env.GITHUB_REF_TYPE, tag, prefix: input('prefix'), format: input('format'), changelogPath },
    source,
  );
  problems.forEach(fail);
  if (problems.length === 0) {
    appendFileSync(env.GITHUB_OUTPUT, `version=${version}\nprerelease=${prerelease}\n`);
    console.log(`${tag} may be released as a ${prerelease ? 'pre-release' : 'final release'}.`);
  } else {
    console.log('Nothing was published. Delete the tag and its GitHub release, fix the cause, and tag again.');
  }
} catch (error) {
  // The check itself couldn't finish, so the release stops too. See "When the check is broken" in the README.
  fail(`The check could not finish: ${error.message}`);
}
