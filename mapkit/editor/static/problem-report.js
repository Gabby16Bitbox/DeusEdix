// A run of DeusEdix that ended by itself (crash_report.py): at the next start the Projects page says so, with the likely
// reason and the report of it, a text file the player can read, copy or attach to an issue on GitHub. Nothing is sent
// by DeusEdix. Help > Problem report... makes one at any time, for a problem that did not close it.
const ISSUES = 'https://github.com/Gabby16Bitbox/DeusEdix/issues/new';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let dialog = null;

async function call(path, body) {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'The report could not be made.');
  return result;
}

// the issue's first lines; the report itself is the player's to attach
export function issueUrl(sentence) {
  const body = `What I was doing when it happened:\n\n\nWhat DeusEdix says: ${sentence}\n\n(Attach the report: drag the text file here.)`;
  return `${ISSUES}?title=${encodeURIComponent('DeusEdix closed by itself')}&body=${encodeURIComponent(body)}`;
}

export function words(report, made) {
  return made
    ? { title: 'Problem report', lead: 'The report is ready. Say what went wrong and attach it, so the problem can be found.' }
    : { title: 'DeusEdix closed by itself last time', lead: report.sentence };
}

function show(report, made) {
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'problem-dialog'; dialog.className = 'map-dialog project-dialog update-dialog';
    dialog.setAttribute('aria-labelledby', 'problem-dialog-title');
    document.body.appendChild(dialog);
  }
  const { title, lead } = words(report, made);
  dialog.innerHTML = `<form method="dialog"><header><h2 id="problem-dialog-title">${esc(title)}</h2></header><main>
      <p>${esc(lead)}</p>${made ? '' : '<p>What you had saved is safe.</p>'}
      <pre class="problem-text" tabindex="0" aria-label="The report">${esc(report.text)}</pre>
      <p class="project-note">The report is a text file on this PC. DeusEdix does not send it: read it, then share it if you want to.</p>
      <p class="project-error" role="status"></p></main>
    <footer><button type="button" data-act="folder">Show the file</button><button type="button" data-act="copy">Copy</button>
      <button type="button" data-act="github">Report on GitHub</button><button class="primary">Close</button></footer></form>`;
  const say = text => { dialog.querySelector('.project-error').textContent = text; };
  const on = (act, run) => { dialog.querySelector(`[data-act=${act}]`).onclick = () => Promise.resolve(run()).catch(e => say(e.message)); };
  on('folder', () => call('/api/app/problem/open', {}));
  on('copy', async () => { await navigator.clipboard.writeText(report.text); dialog.querySelector('[data-act=copy]').textContent = 'Copied'; });
  on('github', async () => {
    const url = issueUrl(report.sentence);
    if (window.pywebview?.api) window.pywebview.api.open_url(url); else window.open(url, '_blank', 'noopener');
    await call('/api/app/problem/open', {});             // the file to drag there
  });
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.primary').focus();
  return new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
}

// DeusEdix starting: the last run's report, when it ended by itself and was not shown yet
export async function checkLastRun(wait = ms => new Promise(r => setTimeout(r, ms))) {
  try {
    let found = await call('/api/app/problem');
    for (let i = 0; i < 40 && found.state === 'working'; i++) { await wait(500); found = await call('/api/app/problem'); }
    if (!found.report || found.report.seen) return false;
    await call('/api/app/problem/seen', {});
    await show(found.report, false);
    return true;
  } catch (_) { return false; }                          // never in the way of a start
}

async function make() {
  const found = await call('/api/app/problem/make', {});
  if (found.report) await show(found.report, true);
}
if (typeof window !== 'undefined') window.__problemReport = { make, checkLastRun };

// Errors of the page in the log, each once and a few at most; and the memory of the 3D view when it changed by a quarter
export function watchPage(target, tell, memory, every = 120000) {
  const told = new Set();
  const error = text => { text = String(text || 'unknown').slice(0, 280); if (told.size < 20 && !told.has(text)) { told.add(text); tell('error', text); } };
  target.addEventListener('error', e => { if (e.message) error(`${e.message} (${String(e.filename || '').split('/').pop()}:${e.lineno || 0})`); });
  target.addEventListener('unhandledrejection', e => error(e.reason?.stack?.split('\n').slice(0, 2).join(' ') || e.reason?.message || e.reason));
  let last = null;
  const look = () => {
    const now = memory();
    const moved = !last || Object.keys(now).some(k => Math.abs(now[k] - last[k]) > Math.max(20, last[k] / 4));
    if (moved) { last = now; tell('memory', Object.entries(now).map(([k, v]) => `${k} ${v}`).join(', ')); }
  };
  return { look, timer: setInterval(look, every) };
}
