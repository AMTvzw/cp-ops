// Start de tests uit de gevraagde mappen: node tests/run.mjs unit server
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = process.argv.slice(2).flatMap((folder) =>
  readdirSync(new URL(`./${folder}/`, import.meta.url))
    .filter((name) => /\.(test|e2e)\.ts$/.test(name))
    .map((name) => `tests/${folder}/${name}`));
if (files.length === 0) {
  console.error('Geen tests gevonden. Gebruik: node tests/run.mjs unit server');
  process.exit(1);
}
const { status } = spawnSync(
  process.execPath,
  ['--test', '--test-force-exit', '--test-reporter=spec', '--import', 'tsx', ...files],
  { stdio: 'inherit' },
);
process.exit(status ?? 1);
