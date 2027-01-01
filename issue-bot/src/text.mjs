const reference = String.raw`#\d+(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)#\d+)*`;
const closing = new RegExp(String.raw`\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?):?\s+(${reference})\b`, 'gi');
// "For" is an ordinary word, so it counts only at the start of a line: "For #16", "- For #16 and #17".
const forIssue = new RegExp(String.raw`^\s*(?:[-*]\s+)?for:?\s+(${reference})\b`, 'gim');

/** The issue numbers a commit message or pull request says it fixes. "Part of #16" is not one. */
export function fixedIssues(text) {
  const plain = (text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
  const numbers = [closing, forIssue].flatMap((pattern) =>
    [...plain.matchAll(pattern)].flatMap((match) => match[1].match(/\d+/g).map(Number)),
  );
  return [...new Set(numbers)];
}

/** The answer under a heading of an issue form, or an empty string. */
export function formAnswer(body, heading) {
  const lines = (body ?? '').split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `### ${heading}`);
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && line.startsWith('### '));
  const answer = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  return answer === '_No response_' ? '' : answer;
}

// The first match wins. "scope: add x" reads like "add x".
const scope = String.raw`^(?:[\w@/.# -]{1,30}: )?`;
const titlePatterns = [
  ['documentation', /^docs?\b|\b(documentation|readme|typo)\b/i],
  ['question', /^(how (do|can|to)|is (it|there)|can (i|we)|question)\b|\?$/i],
  ['bug', /^(bug|fix)\b|\b(crash(es)?|throws?|fails?|broken|regression|hangs|deadlocks?|leaks?|no longer|(does(n't| not)|is(n't| not)) work(ing)?)\b/i],
  ['enhancement', new RegExp(String.raw`${scope}(feat(ure)?|add|support|allow|let|provide|introduce|implement)\b`, 'i')],
  ['bug', /\b(exceptions?|errors?|wrong(ly)?|incorrect(ly)?|unexpected(ly)?)\b/i],
  ['enhancement', /\b(options? (for|to)|feature request|support for|ability to)\b/i],
];
// The headings of an issue written without a form. A bug report can also have a "Why", so its headings go first.
const headingPatterns = [
  ['bug', /^((steps|how) to )?reproduc|^(actual|expected)\b|^stack trace\b/i],
  ['enhancement', /^(why|motivation|use case|proposal|proposed (api|solution|change)|feature request)\b/i],
];

/** The type label an issue points to, by its title and then its headings, or undefined when neither says. */
export function typeOf({ title, body }) {
  const text = (body ?? '').replace(/```[\s\S]*?```/g, '');
  const headings = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, heading]) => heading);
  const byTitle = titlePatterns.find(([, pattern]) => pattern.test(title.trim()));
  const byHeading = headingPatterns.find(([, pattern]) => headings.some((heading) => pattern.test(heading)));
  return (byTitle ?? byHeading)?.[0];
}

/**
 * The areas an issue is about. The Package answer decides, then the title, then the text: the first of them that names
 * an area wins, because a long text often mentions other parts in passing.
 */
export function areasOf(issue, areas = {}) {
  const sources = [formAnswer(issue.body, 'Package'), issue.title, issue.body ?? ''];
  for (const source of sources) {
    const found = matches(source, areas);
    if (found.length > 0) return found;
  }
  return [];
}

function matches(text, areas) {
  const hits = Object.entries(areas).flatMap(([area, { match }]) =>
    match.flatMap((term) => {
      // A plural counts. Not inside a longer name: "nx" is not in "nginx", MasonLab.Vault is not MasonLab.VaultX.
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(String.raw`(?<![\w@/])${escaped}s?(?!\w)`, 'gi');
      return [...text.matchAll(pattern)].map((hit) => ({ area, start: hit.index, end: hit.index + hit[0].length }));
    }),
  );
  // MasonLab.DesignTokens.Tool names the tool, not also the MasonLab.DesignTokens library inside its name.
  const length = ({ start, end }) => end - start;
  const contains = (outer, inner) =>
    outer.start <= inner.start && outer.end >= inner.end && length(outer) > length(inner);
  const whole = hits.filter((hit) => !hits.some((other) => contains(other, hit)));
  return [...new Set(whole.map(({ area }) => area))];
}

// 1.2.0-rc.1 as SemVer writes it, and 1.2.0rc1 or 1.2.0.dev1 as Python does. A build number, 1.2.0+5, is not one.
const prerelease = /\d+\.\d+\.\d+(?:-[0-9a-z]|\.?(?:a|b|rc|dev)\d+$)/i;

/** Whether a release tag, such as npm-v1.2.0-preview.1, names a version that most people don't install yet. */
export function isPrerelease(tag) {
  return prerelease.test(tag);
}
