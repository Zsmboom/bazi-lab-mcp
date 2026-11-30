/**
 * Manual live check — one real tools/call through the hosted engine.
 * Run after `npm run build`:  node test/live-check.mjs
 * Not part of `npm test` (CI stays network-free).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const child = spawn('node', ['dist/index.js'], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
const pending = new Map();

child.stdout.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id != null && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch {
      /* partial */
    }
  }
});

const rpc = (method, params) =>
  new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e9);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`timeout waiting for ${method}`));
    }, 45_000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n');
  });

const init = await rpc('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'live-check', version: '0.0.0' },
});
assert.ok(init.result?.serverInfo, 'initialize failed');
child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

const call = await rpc('tools/call', {
  name: 'calculate_chart',
  arguments: {
    birth: {
      gender: 'male',
      calendarType: 'solar',
      birthYear: 1990,
      birthMonth: 6,
      birthDay: 15,
      birthHour: 10,
      birthMinute: 30,
      longitude: 116.4,
      location: 'Beijing',
      country: 'CN',
    },
  },
});

assert.equal(call.result?.isError ?? false, false, `tool call failed: ${JSON.stringify(call.result ?? call)}`);
const text = call.result?.content?.[0]?.text ?? '';
const payload = JSON.parse(text);
assert.equal(payload.pillars?.year?.stem + payload.pillars?.year?.branch, '庚午', 'year pillar mismatch');
assert.ok(payload.trueSolarTime, 'true solar time missing');
assert.ok(payload.source?.site === 'https://www.bazi-lab.com', 'attribution missing');

console.log('live check OK:');
console.log('  pillars:', ['year', 'month', 'day', 'hour'].map((p) => payload.pillars[p].stem + payload.pillars[p].branch).join(' '));
console.log('  trueSolarTime:', payload.trueSolarTime);
console.log('  source:', payload.source.site);

child.kill();
process.exit(0);
