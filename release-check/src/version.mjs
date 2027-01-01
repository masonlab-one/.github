const number = String.raw`(?:0|[1-9]\d*)`;
const release = String.raw`${number}\.${number}\.${number}`;

const formats = {
  semver: {
    pattern: new RegExp(String.raw`^${release}(-(?:preview|rc)\.[1-9]\d*)?$`),
    examples: '1.2.0-preview.1, 1.2.0-rc.1 or 1.2.0',
  },
  // Python reads "preview" as another word for "rc", so a preview is a beta there.
  python: {
    pattern: new RegExp(String.raw`^${release}((?:b|rc)[1-9]\d*)?$`),
    examples: '1.2.0b1, 1.2.0rc1 or 1.2.0',
  },
};

/** What the version says: whether it follows the standard, and whether it is a pre-release. */
export function readVersion(version, format = 'semver') {
  const known = Object.hasOwn(formats, format) ? formats[format] : undefined;
  if (!known) throw new Error(`format must be ${Object.keys(formats).join(' or ')}, not "${format}"`);
  const match = known.pattern.exec(version);
  return { valid: match !== null, prerelease: Boolean(match?.[1]), examples: known.examples };
}
