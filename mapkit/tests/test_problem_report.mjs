// The report's dialog and the page's own lines in the log (problem-report.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { issueUrl, words, watchPage } from '../editor/static/problem-report.js';

test('the issue starts with what DeusEdix says, and without the report in its address', () => {
  const url = new URL(issueUrl('It crashed in a & b.'));
  assert.equal(url.hostname + url.pathname, 'github.com/Gabby16Bitbox/DeusEdix/issues/new');
  assert.match(url.searchParams.get('body'), /It crashed in a & b\./);
});

test('after a run that ended by itself the reason is said; a report asked for says what to do', () => {
  assert.equal(words({ sentence: 'It crashed.' }, false).lead, 'It crashed.');
  assert.equal(words({ sentence: 'x' }, true).title, 'Problem report');
});

test('each error of the page once, twenty at most; the memory only when it changed', () => {
  const target = new EventTarget(), said = [];
  let now = { textures: 100 };
  const watch = watchPage(target, (kind, text) => said.push([kind, text]), () => now);
  clearInterval(watch.timer);
  const fail = (message) => target.dispatchEvent(Object.assign(new Event('error'), { message, filename: 'http://x/static/app.js', lineno: 7 }));
  fail('a is null'); fail('a is null');
  assert.deepEqual(said, [['error', 'a is null (app.js:7)']]);
  for (let i = 0; i < 40; i++) fail('e' + i);
  assert.equal(said.length, 20);
  said.length = 0;
  watch.look(); watch.look(); now = { textures: 110 }; watch.look(); now = { textures: 400 }; watch.look();
  assert.deepEqual(said, [['memory', 'textures 100'], ['memory', 'textures 400']]);
});
