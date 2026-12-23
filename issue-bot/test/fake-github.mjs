/** An in-memory repository with the methods of GitHub in src/github.mjs that the bot uses. */
export class FakeGitHub {
  constructor({ issues = [], labels = [], pullRequests = {}, jobs = [], milestones = [], tags = {}, runs = {} } = {}) {
    this.store = new Map(
      issues.map((issue) => [
        issue.number,
        { title: '', body: '', state: 'open', milestone: null, comments: [], ...issue, labels: new Set(issue.labels) },
      ]),
    );
    this.labelNames = new Set(labels);
    this.pullRequests = pullRequests;
    this.jobs = jobs;
    this.runs = runs;
    this.milestoneList = milestones;
    this.tags = tags;
  }

  view({ labels, comments, ...issue }) {
    return { ...issue, labels: [...labels].map((name) => ({ name })) };
  }

  labelsOn = (number) => [...this.store.get(number).labels].sort();
  commentsOn = (number) => this.store.get(number).comments.map((comment) => comment.body);

  labels = async () => [...this.labelNames].map((name) => ({ name }));
  createLabel = async ({ name }) => void this.labelNames.add(name);
  issue = async (number) => {
    const issue = this.store.get(number);
    if (!issue) throw Object.assign(new Error('Not Found'), { status: 404 });
    return this.view(issue);
  };
  issues = async ({ state, labels }) =>
    [...this.store.values()]
      .filter((issue) => (state === 'all' || issue.state === state) && (!labels || issue.labels.has(labels)))
      .map((issue) => this.view(issue));
  updateIssue = async (number, { milestone, ...change }) => {
    const issue = this.store.get(number);
    Object.assign(issue, change);
    if (milestone) issue.milestone = { number: milestone };
  };
  addLabels = async (number, labels) => labels.forEach((label) => this.store.get(number).labels.add(label));
  removeLabel = async (number, label) => void this.store.get(number).labels.delete(label);
  comments = async (number) => this.store.get(number).comments;
  comment = async (number, body) =>
    void this.store.get(number).comments.push({ user: { login: 'github-actions[bot]' }, body });
  pullRequestsOf = async (sha) => this.pullRequests[sha] ?? [];
  run = async (id) => this.runs[id];
  runJobs = async () => this.jobs;
  milestones = async () =>
    this.milestoneList.map((milestone) => ({
      ...milestone,
      open_issues: [...this.store.values()].filter(
        (issue) => issue.state === 'open' && issue.milestone?.number === milestone.number,
      ).length,
    }));
  closeMilestone = async (number) => {
    this.milestoneList.find((milestone) => milestone.number === number).state = 'closed';
  };
  tagContains = async (tag, sha) => (this.tags[tag] ?? []).includes(sha);
}
