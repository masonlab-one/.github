import { areasOf, fixedIssues, isPrerelease, typeOf } from './text.mjs';

const types = ['bug', 'enhancement', 'documentation', 'question'];
const needsTriage = 'status: needs triage';
const needsInfo = 'status: needs info';
const awaitingRelease = 'status: awaiting release';
const released = 'status: released';
const author = 'github-actions[bot]';

const namesOf = (issue) => issue.labels.map((label) => label.name);

/** Handles one GitHub event for one repository. `github` is the client, `settings` is config.json. */
export class IssueBot {
  constructor(github, settings, repository, log = console.log) {
    this.github = github;
    this.settings = settings;
    this.repository = repository;
    this.url = `https://github.com/${repository}`;
    this.config = settings.repositories[repository.split('/')[1]] ?? { releases: [], areas: {} };
    this.log = log;
  }

  async handle(event, payload) {
    if (event === 'issues') {
      const { number } = payload.issue;
      if (payload.action === 'opened') await this.opened(number);
      if (payload.action === 'edited') await this.edited(number);
      if (payload.action === 'reopened') await this.reopened(number);
      if (payload.action === 'milestoned') await this.github.removeLabel(number, needsTriage);
    }
    if (event === 'issue_comment') await this.commented(payload);
    if (event === 'push') {
      await this.labelUnlabeled();
      await this.merged(payload.commits);
    }
    if (event === 'workflow_run') await this.published(payload.workflow_run);
    if (event === 'workflow_dispatch') {
      // A release workflow that goes on after publishing passes its run, so that issues don't wait for the rest of it.
      const runId = payload.inputs?.run;
      if (runId) await this.published(await this.github.run(runId));
      else await this.labelUnlabeled();
    }
  }

  /** Creates the labels the repository is missing. Labels that exist keep their color and description. */
  async createMissingLabels() {
    const existing = new Set((await this.github.labels()).map((label) => label.name.toLowerCase()));
    const wanted = { ...this.settings.labels };
    for (const [area, { description }] of Object.entries(this.config.areas)) {
      wanted[`area: ${area}`] = { color: this.settings.areaColor, description };
    }
    for (const [name, label] of Object.entries(wanted)) {
      if (existing.has(name.toLowerCase())) continue;
      await this.github.createLabel({ name, ...label });
      this.log(`Created the label "${name}"`);
    }
  }

  async opened(number) {
    await this.createMissingLabels();
    await this.triage(await this.github.issue(number));
  }

  /** An edit can add the package name that was missing. Only while nobody has checked the labels. */
  async edited(number) {
    const issue = await this.github.issue(number);
    if (namesOf(issue).includes(needsTriage)) await this.triage(issue);
  }

  async triage(issue) {
    const current = namesOf(issue);
    const labels = [needsTriage];
    if (!current.some((name) => types.includes(name))) labels.push(typeOf(issue));
    if (!current.some((name) => name.startsWith('area: '))) {
      labels.push(...areasOf(issue, this.config.areas).map((area) => `area: ${area}`));
    }
    await this.addLabels(issue, labels);
  }

  /** Open issues with no label at all: opened before the bot was installed, or while Actions was down. */
  async labelUnlabeled() {
    await this.createMissingLabels();
    for (const issue of await this.github.issues({ state: 'open' })) {
      if (!issue.pull_request && issue.labels.length === 0) await this.triage(issue);
    }
  }

  async commented({ issue, comment }) {
    if (issue.pull_request || comment.user.id !== issue.user.id) return;
    if (namesOf(issue).includes(needsInfo)) await this.github.removeLabel(issue.number, needsInfo);
  }

  async reopened(number) {
    const issue = await this.github.issue(number);
    await this.removeLabels(issue, [released, awaitingRelease]);
    await this.addLabels(issue, [needsTriage]);
  }

  /** Commits that reached main: the issues they fix wait for a release. */
  async merged(commits) {
    for (const { id, message } of commits) {
      const pullRequests = (await this.github.pullRequestsOf(id)).filter((pull) => pull.merged_at);
      // Dependabot quotes the release notes of other projects, with their "Fixes #12".
      if (pullRequests.some((pull) => pull.user.type === 'Bot')) continue;
      const numbers = new Set([message, ...pullRequests.map((pull) => pull.body)].flatMap(fixedIssues));
      for (const number of numbers) await this.fixed(number, id);
    }
  }

  async fixed(number, sha) {
    const issue = await this.find(number);
    if (!issue) return;
    const { fixes } = await this.history(number);
    if (!fixes.includes(sha)) {
      const next = issue.state === 'open' ? 'This issue closes' : 'A comment here will say so';
      await this.github.comment(
        number,
        `Fixed on \`main\` in ${sha}. ${next} when a release with the fix is published.\n\n` +
          `<!-- issue-bot:fix ${sha} -->`,
      );
    }
    await this.addLabels(issue, [awaitingRelease]);
    await this.removeLabels(issue, [needsTriage, needsInfo, released]);
  }

  /** A release workflow published or finished: closes the issues whose fix it published. */
  async published(run) {
    const file = run.path.split('@')[0].split('/').at(-1);
    const tag = run.head_branch;
    if (run.event !== 'push' || !tag) return;
    const release = this.config.releases.find((entry) => entry.workflow === file && tag.startsWith(entry.tagPrefix));
    if (!release) return;
    // Most people can't install the fix yet. The final release has it too, and closes the issue then.
    if (isPrerelease(tag)) {
      this.log(`${tag} is a pre-release, so its issues keep waiting for the final release`);
      return;
    }
    // The publish job decides, not the whole run: a channel that failed later doesn't unpublish the package.
    const jobs = await this.github.runJobs(run.id);
    if (jobs.find((job) => job.name === release.publishJob)?.conclusion !== 'success') {
      this.log(`${tag} was not published`);
      return;
    }
    const milestone = await this.milestoneOf(tag, release);
    for (const issue of await this.github.issues({ state: 'all', labels: awaitingRelease })) {
      if (!issue.pull_request) await this.release(issue, tag, release, milestone);
    }
    if (milestone) await this.closeWhenDone(milestone.number);
  }

  async release(issue, tag, release, milestone) {
    const { fixes, releases } = await this.history(issue.number);
    if (fixes.length === 0) {
      this.log(`#${issue.number}: no fix commit recorded, left as it is`);
      return;
    }
    for (const sha of fixes) {
      if (!(await this.github.tagContains(tag, sha))) return;
    }
    const needed = this.releasesFor(issue);
    if (needed.length === 0) {
      this.log(`#${issue.number}: no area label says which package it is about, left open`);
      await this.addLabels(issue, [needsTriage]);
      return;
    }
    if (!needed.includes(release)) return;
    if (!releases.includes(release.tagPrefix)) {
      await this.github.comment(
        issue.number,
        `Released in [${tag}](${this.url}/releases/tag/${encodeURIComponent(tag)}).\n\n` +
          `<!-- issue-bot:released ${release.tagPrefix} -->`,
      );
    }
    const done = new Set([...releases, release.tagPrefix]);
    if (!needed.every((entry) => done.has(entry.tagPrefix))) return;

    await this.addLabels(issue, [released]);
    if (milestone && issue.milestone?.number !== milestone.number) {
      await this.github.updateIssue(issue.number, { milestone: milestone.number });
    }
    if (issue.state === 'open') {
      await this.github.updateIssue(issue.number, { state: 'closed', state_reason: 'completed' });
    }
    // Last, so that a run that broke off is finished by "Re-run".
    await this.removeLabels(issue, [awaitingRelease, needsTriage]);
    this.log(`#${issue.number}: released in ${tag}`);
  }

  /** The releases an issue has to be in. Empty when the repository has several and no area says which. */
  releasesFor(issue) {
    if (this.config.releases.length === 1) return this.config.releases;
    const labels = namesOf(issue);
    return this.config.releases.filter((entry) => entry.areas.some((area) => labels.includes(`area: ${area}`)));
  }

  /** What the bot has recorded in its own comments: the fix commits, and the releases since the last of them. */
  async history(number) {
    const fixes = [];
    let releases = [];
    for (const { user, body } of await this.github.comments(number)) {
      if (user?.login !== author) continue;
      const [, kind, value] = /<!-- issue-bot:(fix|released) (\S+) -->/.exec(body) ?? [];
      if (kind === 'fix') {
        fixes.push(value);
        releases = [];
      }
      if (kind === 'released') releases.push(value);
    }
    return { fixes, releases };
  }

  /** The milestone named after the version ("0.2.0", "v0.2.0") or the tag ("npm-v0.2.0"). Never creates one. */
  async milestoneOf(tag, release) {
    const names = [tag];
    if (release.tagPrefix === 'v') names.push(tag.slice(1));
    return (await this.github.milestones()).find((milestone) => names.includes(milestone.title));
  }

  async closeWhenDone(number) {
    const milestone = (await this.github.milestones()).find((entry) => entry.number === number);
    if (milestone.state === 'open' && milestone.open_issues === 0) await this.github.closeMilestone(number);
  }

  /** The issue, or undefined when the number is a pull request or doesn't exist. */
  async find(number) {
    try {
      const issue = await this.github.issue(number);
      return issue.pull_request ? undefined : issue;
    } catch (error) {
      if (error.status === 404 || error.status === 410) return undefined;
      throw error;
    }
  }

  async addLabels(issue, labels) {
    const missing = labels.filter((label) => label && !namesOf(issue).includes(label));
    if (missing.length > 0) await this.github.addLabels(issue.number, missing);
  }

  async removeLabels(issue, labels) {
    for (const label of labels.filter((name) => namesOf(issue).includes(name))) {
      await this.github.removeLabel(issue.number, label);
    }
  }
}
