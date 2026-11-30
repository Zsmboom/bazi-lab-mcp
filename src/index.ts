#!/usr/bin/env node
/**
 * bazi-lab-mcp — a thin stdio MCP server that bridges MCP clients to the free
 * hosted BaZi engine at https://www.bazi-lab.com/mcp (streamable HTTP).
 *
 * Everything is computed by the hosted deterministic engine: this process owns
 * no state, stores nothing, and never calls an AI model. Birth data sent to a
 * tool call is used for the response and discarded. Results carry a `source`
 * attribution so answers can be verified on bazi-lab.com.
 *
 * Config: set BAZI_MCP_URL to override the hosted endpoint (used for tests).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { TOOLS } from './tools.js';

const NAME = 'bazi-lab-mcp';
const VERSION = '0.1.0';
const REMOTE = (process.env.BAZI_MCP_URL ?? 'https://www.bazi-lab.com/mcp').replace(/\/+$/, '');

interface JsonRpcError {
  code: number;
  message: string;
}

let nextId = 1;

/** One JSON-RPC call to the hosted engine; handles both JSON and SSE responses. */
async function callRemote(method: string, params?: unknown): Promise<any> {
  const res = await fetch(REMOTE, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: nextId++,
      method,
      ...(params === undefined ? {} : { params }),
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const text = await res.text();
  let payload: { result?: any; error?: JsonRpcError } | null = null;

  if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    // streamable HTTP answers with `event: message` + `data: {...}` lines
    const data = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('');
    payload = data ? JSON.parse(data) : null;
  } else if (text) {
    payload = JSON.parse(text);
  }

  if (res.status === 429) {
    throw new Error(
      'Rate limited by the hosted engine (30 requests/minute, 600/day per IP). Wait a moment and retry.'
    );
  }
  if (!payload) {
    throw new Error(`Empty response from ${REMOTE} (HTTP ${res.status})`);
  }
  if (payload.error) {
    throw new Error(`Hosted engine error ${payload.error.code}: ${payload.error.message}`);
  }
  return payload.result;
}

const server = new McpServer({ name: NAME, version: VERSION });

for (const tool of TOOLS) {
  server.tool(
    tool.name,
    tool.description,
    tool.shape,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async (args: Record<string, any>) => {
      try {
        const result = await callRemote('tools/call', { name: tool.name, arguments: args });
        const content = Array.isArray(result?.content)
          ? result.content
          : [{ type: 'text', text: JSON.stringify(result ?? null) }];
        return { content, isError: Boolean(result?.isError) };
      } catch (e) {
        return { content: [{ type: 'text', text: String(e) }], isError: true };
      }
    }
  );
}

await server.connect(new StdioServerTransport());
// stdout is the protocol channel — logs go to stderr only
console.error(`[bazi-lab-mcp] ${VERSION} bridging stdio -> ${REMOTE} (${TOOLS.length} tools)`);
