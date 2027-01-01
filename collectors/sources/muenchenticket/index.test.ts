import assert from 'node:assert/strict';
import test from 'node:test';
import { isGonePage, removeDeadLinks } from './index';

test('erkennt die Hinweisseite von München Ticket', () => {
  assert.equal(isGonePage(200, 'Nicht mehr verfügbar | München Ticket'), true);
  assert.equal(isGonePage(200, 'Nicht mehr verf&uuml;gbar | M&uuml;nchen Ticket'), true);
  assert.equal(isGonePage(404, null), true);
  assert.equal(isGonePage(200, 'Fürstenrieder Schlosskonzerte | München Ticket'), false);
  assert.equal(isGonePage(503, null), false);
  assert.equal(isGonePage(undefined, null), false);
});

function fakeSupabase(rows: { id: string; title: string; source_url: string }[]) {
  const deleted: string[] = [];
  const query: any = {};
  for (const method of ['select', 'or', 'like', 'gte', 'lt']) query[method] = () => query;
  query.limit = async () => ({ data: rows, error: null });
  query.delete = () => ({ in: async (_: string, ids: string[]) => { deleted.push(...ids); return { error: null }; } });
  return { client: { from: () => query } as any, deleted };
}

const rows = ['gone', 'ok', 'unclear'].map((state) => ({ id: state, title: state, source_url: state }));
const check = async (url: string) => url as 'ok' | 'gone' | 'unclear';

test('entfernt nur eindeutig tote Links', async () => {
  const { client, deleted } = fakeSupabase(rows);
  assert.equal(await removeDeadLinks(client, ['unclear', 'ok'], check, 0), 1);
  assert.deepEqual(deleted, ['gone']);
});

test('löscht nichts, wenn die Gegenprobe scheitert', async () => {
  const { client, deleted } = fakeSupabase(rows);
  assert.equal(await removeDeadLinks(client, ['gone', 'unclear'], check, 0), 0);
  assert.deepEqual(deleted, []);
});

test('bricht ab, wenn nur noch unklare Antworten kommen', async () => {
  const { client } = fakeSupabase(Array.from({ length: 30 }, (_, i) => ({ id: String(i), title: '', source_url: 'unclear' })));
  let calls = 0;
  await removeDeadLinks(client, ['ok'], async (url) => { calls++; return check(url); }, 0);
  assert.equal(calls, 6);
});
