import assert from 'node:assert/strict';
import test from 'node:test';
import { keepEarliest, resolveSchedule } from './index';

const TODAY = '2027-01-01';
const ticketUrl = 'https://www.muenchenticket.de/event/bodo-wartke-30795/452320';

test('erster und letzter Auftritt sind kein durchgehender Zeitraum', () => {
  const item = { title: 'Bodo Wartke', startDate: '2026-10-15', occurrenceDate: '2026-10-15', endDate: '2027-10-07', ticketUrl };
  assert.deepEqual(resolveSchedule(item, '28092', '2026-10-15'), { startDate: '2026-10-15', endDate: null, idDate: '2026-10-15' });
  assert.equal(resolveSchedule(item, '28092', TODAY), null);
});

test('Kinderprogramm mit Ticket-Link ist ein Einzeltermin, ohne ein Zeitraum', () => {
  const item = { title: 'Don Giovanni', startDate: '2027-01-23', occurrenceDate: '2027-01-24', endDate: '2027-06-06', ticketUrl };
  assert.equal(resolveSchedule(item, '27895', TODAY)?.endDate, null);
  assert.equal(resolveSchedule(item, '27895', TODAY)?.idDate, '2027-01-24');
  assert.deepEqual(resolveSchedule({ ...item, title: 'Molassic Park', ticketUrl: null }, '27895', TODAY), { startDate: '2027-01-24', endDate: '2027-06-06', idDate: '2027-06-06' });
});

test('Ausstellungen bleiben Zeiträume, auch mit Ticket-Link', () => {
  const item = { title: 'Fake Noise', startDate: '2026-12-01', occurrenceDate: '2027-01-02', endDate: '2027-03-14', ticketUrl };
  assert.deepEqual(resolveSchedule(item, '27885', TODAY), { startDate: '2027-01-02', endDate: '2027-03-14', idDate: '2027-03-14' });
  assert.equal(resolveSchedule({ ...item, endDate: '2026-12-31' }, '27885', TODAY), null);
});

test('abgesagte Termine werden übersprungen', () => {
  const item = { title: 'Die Geierwally - ENTFÄLLT', startDate: '2027-01-05', occurrenceDate: null, endDate: null, ticketUrl };
  assert.equal(resolveSchedule(item, '27905', TODAY), null);
});

test('bei mehreren Karten derselben Ausstellung gewinnt der früheste Tag', () => {
  const rows = ['2027-01-03', '2027-01-02', '2027-01-20'].map((start_date) => ({ source_id: 'a', start_date }));
  assert.deepEqual(keepEarliest(rows), [{ source_id: 'a', start_date: '2027-01-02' }]);
});
