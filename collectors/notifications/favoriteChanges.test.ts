import test from 'node:test';
import assert from 'node:assert/strict';
import { sendFavoriteChanges } from './index';

// Minimaler Supabase-Ersatz: protokolliert Anfragen, liefert feste Antworten.
function fakeSupabase(favorites: any[], changes: any[]) {
  const calls: { table: string; ops: [string, any[]][] }[] = [];
  const from = (table: string) => {
    const call = { table, ops: [] as [string, any[]][] };
    calls.push(call);
    const proxy: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          const isUpdate = call.ops.some(([op]) => op === 'update');
          const data = isUpdate ? null : table === 'push_favorites' ? favorites : changes;
          return (resolve: any) => resolve({ data, error: null });
        }
        return (...args: any[]) => { call.ops.push([prop, args]); return proxy; };
      },
    });
    return proxy;
  };
  return { client: { from } as any, calls };
}

const sub = { endpoint: 'https://push.example/1', p256dh: 'a', auth: 'b' };

test('ohne Favoriten genau eine Anfrage und kein Versand', async () => {
  const { client, calls } = fakeSupabase([], []);
  await sendFavoriteChanges(client, async () => { throw new Error('darf nicht senden'); });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, 'push_favorites');
});

test('Änderung an einem Favoriten geht an alle Abos und wird gesammelt abgehakt', async () => {
  const { client, calls } = fakeSupabase(
    [{ event_id: 'e1', push_subscriptions: sub }, { event_id: 'e1', push_subscriptions: { ...sub, endpoint: 'https://push.example/2' } }],
    [{ id: 'c1', event_id: 'e1', changed_fields: ['start_time'], new_values: {}, events: { title: 'Konzert' } }],
  );
  const sent: any[] = [];
  await sendFavoriteChanges(client, async (_s, s, payload) => { sent.push([s.endpoint, payload]); return true; });
  assert.deepEqual(sent.map(([e]) => e), ['https://push.example/1', 'https://push.example/2']);
  assert.match(sent[0][1].body, /Uhrzeit/);
  assert.equal(calls.length, 3);
  const query = Object.fromEntries(calls[1].ops);
  assert.deepEqual(query.in, ['event_id', ['e1']]);
  assert.equal(query.gte[0], 'created_at');
  assert.deepEqual(Object.fromEntries(calls[2].ops).in, ['id', ['c1']]);
});
