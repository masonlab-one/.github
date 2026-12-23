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

const typePatterns = [
  ['documentation', /^docs?\b|\b(documentation|readme|typo)\b/i],
  ['question', /^(how (do|can|to)|is (it|there)|can (i|we)|question)\b|\?$/i],
  ['bug', /^(bug|fix)\b|\b(crash(es)?|throws?|exceptions?|errors?|fails?|broken|regression|wrong|does(n't| not) work)\b/i],
  ['enhancement', /^(feat(ure)?|add|support|allow)\b|\b(option (for|to)|feature request|support for)\b/i],
];

/** The type label a title points to, or undefined when it doesn't say. */
export function typeOf(title) {
  return typePatterns.find(([, pattern]) => pattern.test(title.trim()))?.[0];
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
      // Not inside a longer name: "nx" is not in "nginx", MasonLab.Vault is not MasonLab.VaultX.
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(String.raw`(?<![\w@/])${escaped}(?![\w])`, 'gi');
      return [...text.matchAll(pattern)].map(({ index }) => ({ area, start: index, end: index + term.length }));
    }),
  );
  // MasonLab.DesignTokens.Tool names the tool, not also the MasonLab.DesignTokens library inside its name.
  const length = ({ start, end }) => end - start;
  const contains = (outer, inner) =>
    outer.start <= inner.start && outer.end >= inner.end && length(outer) > length(inner);
  const whole = hits.filter((hit) => !hits.some((other) => contains(other, hit)));
  return [...new Set(whole.map(({ area }) => area))];
}
