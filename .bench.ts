
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CatalogStore } from '../src/db/catalog.js';
import { parseSubject } from '../src/api/parse.js';

const dir = mkdtempSync(join(tmpdir(), 'bench-'));
const store = new CatalogStore(join(dir, 'c.db'));

// ~9000 subjects shaped like the real /subjects payload.
const wire = (id) => ({
  id, object: 'kanji', url: `https://api.wanikani.com/v2/subjects/${id}`,
  data_updated_at: '2026-11-01T00:00:00.000000Z',
  data: {
    level: (id % 60) + 1, slug: `s${id}`, characters: '日', document_url: 'https://www.wanikani.com/kanji/x',
    meanings: [{ meaning: 'Sun', primary: true, accepted_answer: true }],
    readings: [{ reading: 'にち', primary: true, accepted_answer: true, type: 'onyomi' }],
    component_subject_ids: [], amalgamation_subject_ids: [], visually_similar_subject_ids: [],
    meaning_mnemonic: 'The sun is a day.', reading_mnemonic: 'nyan',
  },
});
const parsed = Array.from({ length: 9000 }, (_, i) => parseSubject(wire(9000 + i)));

let t = Date.now();
store.saveSubjects(parsed);
console.log('save 9000 subjects:', Date.now() - t, 'ms');

t = Date.now();
const loaded = store.load();
console.log('load:', Date.now() - t, 'ms, rows', loaded.subjects.length);
console.log('db bytes', (await import('node:fs')).statSync(join(dir, 'c.db')).size);
store.close();
