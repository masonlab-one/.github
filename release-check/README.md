# Release check

The first step of a release in every MasonLab package repository. It stops a release with a wrong name before anything
is built or published.

## Version names

| Stage | Name | Python (PyPI) | Meaning |
| --- | --- | --- | --- |
| Preview | `1.2.0-preview.1` | `1.2.0b1` | A test build. Anything may still change |
| Release candidate | `1.2.0-rc.1` | `1.2.0rc1` | Only fixes from here. Optional |
| Release | `1.2.0` | `1.2.0` | For everyone |

The number starts at 1 and goes up by one for each build. Python has its own spelling because it reads `preview` as
another word for `rc`.

## What it checks

- The tag is the prefix followed by one of these names.
- The tagged commit is on `main`.
- The changelog has a `## [version]` section.
- If the tag has a GitHub release, its pre-release mark fits the version. A preview without the mark would be shown as
  the latest release.

It names every problem at once. To recover, delete the tag and its GitHub release, fix the cause and tag again.

## Using it

```yaml
steps:
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0        # to see whether the commit is on main
  - uses: masonlab-one/.github/release-check@main
```

| Input | Default | Meaning |
| --- | --- | --- |
| `prefix` | `v` | What the release's tags start with |
| `format` | `semver` | `python` for a package on PyPI |
| `changelog` | `CHANGELOG.md` | The changelog with the version's section |

Its outputs are `version`, the tag without its prefix, and `prerelease`, `true` or `false`. Put it in the job that
builds, never in the one that publishes: it needs no publishing rights.

Registries hold pre-releases back by themselves, except npm. Publish those with `npm publish --tag next`, so that
`npm install` keeps giving the last final release.

## When the check is broken

Every release uses the check from `main`, so a mistake here stops all of them. It can't publish anything. An error that
says "The check could not finish" is about the check or GitHub, not about your release.

1. **GitHub had a problem:** run the failed job again.
2. **The last change here is wrong:** revert it on `main`. Then delete the package's tag and push it again, which starts
   a new run with the repaired check.
3. **A release can't wait for the repair:** in the package's release workflow, replace `@main` with the last good commit
   of this repository, merge that, and tag the new commit. Put `@main` back afterwards.

The version number can be used again in all three cases, because nothing was published.

## Tests

```sh
node --test "release-check/test/*.test.mjs"
```
