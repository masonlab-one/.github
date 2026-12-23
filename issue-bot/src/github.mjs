/** A small GitHub REST client for one repository. */
export class GitHub {
  constructor(repository, token, api = process.env.GITHUB_API_URL ?? 'https://api.github.com') {
    this.base = `${api}/repos/${repository}`;
    this.token = token;
  }

  async request(method, path, body) {
    const response = await fetch(this.base + path, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${this.token}`,
        'user-agent': 'masonlab-issue-bot',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const error = new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? undefined : response.json();
  }

  /** Every page of a list. `key` names the array when the response wraps it. */
  async list(path, key) {
    const items = [];
    for (let page = 1; ; page++) {
      const separator = path.includes('?') ? '&' : '?';
      const response = await this.request('GET', `${path}${separator}per_page=100&page=${page}`);
      const batch = key ? response[key] : response;
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  }

  labels = () => this.list('/labels');
  createLabel = (label) => this.request('POST', '/labels', label);
  issue = (number) => this.request('GET', `/issues/${number}`);
  issues = (query) => this.list(`/issues?${new URLSearchParams(query)}`);
  updateIssue = (number, change) => this.request('PATCH', `/issues/${number}`, change);
  addLabels = (number, labels) => this.request('POST', `/issues/${number}/labels`, { labels });
  comments = (number) => this.list(`/issues/${number}/comments`);
  comment = (number, body) => this.request('POST', `/issues/${number}/comments`, { body });
  pullRequestsOf = (sha) => this.list(`/commits/${sha}/pulls`);
  run = (id) => this.request('GET', `/actions/runs/${id}`);
  runJobs = (runId) => this.list(`/actions/runs/${runId}/jobs`, 'jobs');
  milestones = () => this.list('/milestones?state=all');
  closeMilestone = (number) => this.request('PATCH', `/milestones/${number}`, { state: 'closed' });

  async removeLabel(number, label) {
    try {
      await this.request('DELETE', `/issues/${number}/labels/${encodeURIComponent(label)}`);
    } catch (error) {
      if (error.status !== 404) throw error; // Someone else removed it first.
    }
  }

  /** Whether the tag's history has the commit. */
  async tagContains(tag, sha) {
    const { status } = await this.request('GET', `/compare/${sha}...${encodeURIComponent(tag)}?per_page=1`);
    return status === 'ahead' || status === 'identical';
  }
}
