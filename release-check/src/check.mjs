import { readVersion } from './version.mjs';

/**
 * Everything that is wrong with a release, as messages for the person who made the tag. Empty when it may go on.
 * `source` answers the questions about the repository: onMain(), changelog() and githubRelease().
 */
export async function check({ refType, tag, prefix, format, changelogPath }, source) {
  if (refType !== 'tag') return { problems: [`A release starts from a tag, not from the ${refType} ${tag}.`] };
  if (!tag.startsWith(prefix)) return { problems: [`The tag ${tag} doesn't start with "${prefix}".`] };

  const version = tag.slice(prefix.length);
  const { valid, prerelease, examples } = readVersion(version, format);
  const problems = [];
  if (!valid) problems.push(`"${version}" isn't a version we publish. Use ${examples}.`);
  if (!(await source.onMain())) problems.push(`The commit of ${tag} isn't on main.`);

  const changelog = await source.changelog();
  if (changelog === undefined) problems.push(`There is no ${changelogPath}.`);
  else if (!changelog.split('\n').some((line) => line.startsWith(`## [${version}]`))) {
    problems.push(`${changelogPath} has no section for ${version}.`);
  }

  // A tag can be pushed without a GitHub release. Only a release that exists can carry the wrong mark.
  const release = valid ? await source.githubRelease() : undefined;
  if (release && release.prerelease !== prerelease) {
    problems.push(
      prerelease
        ? `The GitHub release ${tag} isn't marked as a pre-release, so GitHub shows it as the latest one.`
        : `The GitHub release ${tag} is marked as a pre-release, but ${version} is a final version.`,
    );
  }
  return { problems, version, prerelease };
}
