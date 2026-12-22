const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('serves the application at both page routes', { timeout: 10000 }, async t => {
  const root = path.join(__dirname, '..');
  const child = spawn(process.execPath, [path.join(root, 'server.js')], {
    env: { ...process.env, REPHRASE_HOST: '127.0.0.1', REPHRASE_PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  });

  const port = await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/Rephrase listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) resolve(match[1]);
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => reject(new Error(`Server exited before startup: ${code ?? signal}`)));
  });

  const expected = await readFile(path.join(root, 'index.html'), 'utf8');
  for (const route of ['/', '/rephrase.html']) {
    const response = await fetch(`http://127.0.0.1:${port}${route}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.equal(await response.text(), expected);
  }
});
