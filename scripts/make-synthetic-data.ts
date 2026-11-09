/**
 * Creates a synthetic JSON data set for the migration / backup test stand.
 *   node scripts/make-synthetic-data.ts --out <empty dir> [--users 25]
 * The people in it are fictional. Never use real production data for experiments.
 */
import fs from 'fs';
import path from 'path';
import { writeSyntheticDataSet } from '../tests/fixtures/syntheticData.ts';

const i = process.argv.indexOf('--out');
const out = i !== -1 ? process.argv[i + 1] : '';
if (!out) {
  console.error('Укажите --out <пустой каталог>');
  process.exit(2);
}
const dir = path.resolve(out);
if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
  console.error('Каталог не пуст — синтетические данные не записываются поверх существующих файлов.');
  process.exit(2);
}
const u = process.argv.indexOf('--users');
const users = u !== -1 ? parseInt(process.argv[u + 1], 10) : 25;
const expected = writeSyntheticDataSet(dir, { users });
console.info(JSON.stringify({ dir, ...expected, passwords: `${Object.keys(expected.passwords).length} synthetic accounts` }, null, 2));
