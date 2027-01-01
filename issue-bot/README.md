# Issue bot

Labels the issues of the MasonLab package repositories and closes each one when the release with its fix is published.
A closed issue with `status: released` means you can install the fix. It runs in GitHub Actions with the repository's
own token.

## What it does

| When | What happens |
| --- | --- |
| An issue is opened | Adds `status: needs triage`, the type (from the form, the title or the headings) and the area (from the package, title or text) |
| It gets a milestone | Removes `status: needs triage` |
| The reporter comments | Removes `status: needs info` |
| A fix reaches `main` | Comments the commit and adds `status: awaiting release`. The issue stays open |
| The final version is published | Comments the version, adds `status: released`, sets the milestone of that version if there is one, and closes the issue |
| It is reopened | Goes back to `status: needs triage` |

A preview or release candidate (`1.2.0-preview.1`, `1.2.0-rc.1`, or `1.2.0b1` and `1.2.0rc1` for Python) closes nothing.
The issue waits for the final release, because most people don't install pre-releases.

It never removes a type or area label, never creates a milestone and never closes an issue for being quiet.

## Linking a fix to an issue

Write `For #16` on a line of its own in the pull request description. `Fixes #16` works for the bot too, but GitHub then
closes the issue at merge, before the release. Write `Part of #16` when more pull requests follow: the bot ignores it.

## Repositories with several packages

Each entry in `releases` in [config.json](config.json) names a release workflow, its tag prefix, the job that publishes,
and the areas it ships. An issue closes on the release of its own area. With no area label it stays open and gets
`status: needs triage`. For pub.dev, the publishing job is `publish / Publish to pub.dev`: the name of the job inside the
reusable workflow that Dart provides.

## Releases that go on after publishing

The bot runs when the whole release workflow has finished. If slow jobs follow the publishing job, such as macOS builds,
let the release start the bot itself:

1. Give `workflow_dispatch` in `issues.yml` an input named `run`.
2. Add a job to the release workflow that needs the publishing job, with `actions: write` and `continue-on-error: true`,
   and runs `gh workflow run issues.yml --repo "$GITHUB_REPOSITORY" --ref main -f run="$GITHUB_RUN_ID"`.

The bot still runs at the end, and skips the issues that are already closed. design-tokens has both parts.

## Adding a repository

1. Add it to `repositories` in [config.json](config.json).
2. Add `.github/workflows/issues.yml` there, listing the names of its release workflows:

   ```yaml
   name: issues
   on:
     issues:
       types: [opened, edited, reopened, milestoned]
     issue_comment:
       types: [created]
     push:
       branches: [main]
     workflow_run:
       workflows: [release]
       types: [completed]
     workflow_dispatch:
   permissions: {}
   jobs:
     issue-bot:
       permissions:
         contents: read
         issues: write
         pull-requests: read
         actions: read
       uses: masonlab-one/.github/.github/workflows/issue-bot.yml@main
   ```

3. In the repository's settings, under **General**, **Issues**, turn off **Auto-close issues with merged linked pull
   requests**.

The first push creates the labels and labels the open issues that have none.

## Tests

```sh
node --test "issue-bot/test/*.test.mjs"
```
