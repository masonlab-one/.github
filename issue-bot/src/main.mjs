import { readFile } from 'node:fs/promises';
import { IssueBot } from './bot.mjs';
import { GitHub } from './github.mjs';

const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
const settings = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
const payload = JSON.parse(await readFile(GITHUB_EVENT_PATH, 'utf8'));

const bot = new IssueBot(new GitHub(GITHUB_REPOSITORY, GITHUB_TOKEN), settings, GITHUB_REPOSITORY);
await bot.handle(GITHUB_EVENT_NAME, payload);
