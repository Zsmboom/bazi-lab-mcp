/**
 * stdio smoke test — spawns the built server and speaks JSON-RPC over stdio.
 * No network: it only verifies the protocol surface (initialize + tools/list).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const EXPECTED_TOOLS = [
  'calculate_chart',
  'get_almanac',
  'life_trajectory',
  'luck_pillars',
  'match_compatibility',
  'search_knowledge',
].sort();

function startServer() {
  const child = spawn('node', ['dist/index.js'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  /** @type {Map<number, (msg: any) => void>} */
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
        /* partial line */
      }
    }
  });

  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = Math.floor(Math.random() * 1e9);
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout waiting for ${method}`));
      }, 10_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n'
      );
    });

  return { child, rpc };
}

test('initialize returns serverInfo; tools/list exposes exactly the 6 tools', async (t) => {
  const { child, rpc } = startServer();
  t.after(() => child.kill());

  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'smoke', version: '0.0.0' },
  });
  assert.equal(init.result?.serverInfo?.name, 'bazi-lab-mcp');

  // protocol requires notifications/initialized before further requests
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  const list = await rpc('tools/list');
  const names = (list.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names, EXPECTED_TOOLS);
});
