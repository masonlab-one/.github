import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const settings = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
const templates = new URL('../../.github/ISSUE_TEMPLATE/', import.meta.url);

test('labels fit the limits GitHub sets', () => {
  const areas = Object.values(settings.repositories).flatMap(({ areas }) => Object.entries(areas));
  const all = [
    ...Object.entries(settings.labels),
    ...areas.map(([area, { description }]) => [`area: ${area}`, { color: settings.areaColor, description }]),
  ];
  for (const [name, { color, description }] of all) {
    assert.match(color, /^[0-9a-f]{6}$/, name);
    assert.ok(name.length <= 50 && description.length <= 100, name);
  }
});

test('with several releases, each area belongs to one of them', () => {
  for (const [name, { releases, areas }] of Object.entries(settings.repositories)) {
    if (releases.length === 1) continue;
    assert.deepEqual(releases.flatMap((release) => release.areas).sort(), Object.keys(areas).sort(), name);
  }
});

test('the issue forms use labels the bot creates', async () => {
  for (const file of (await readdir(templates)).filter((name) => name !== 'config.yml')) {
    const line = /^labels: \[(.*)\]$/m.exec(await readFile(new URL(file, templates), 'utf8'));
    for (const label of line[1].split(', ')) {
      assert.ok(label.replaceAll("'", '') in settings.labels, `${file}: ${label}`);
    }
  }
});
