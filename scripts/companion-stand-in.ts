/**
 * A stand-in for the app's companion server (companion.rs): gives out the
 * built page of the phone, and talks to it over a socket. For the test of the
 * page, and to look at it without the app.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import type { Duplex } from 'node:stream';
import { build } from 'vite';

const root = join(import.meta.dirname, '..');

/** Builds the page into a folder of its own; `remove` when done with it */
export async function buildPage(): Promise<{ dir: string; remove: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'dartforge-page-'));
  await build({
    root,
    logLevel: 'error',
    build: {
      outDir: dir,
      emptyOutDir: true,
      reportCompressedSize: false,
      rollupOptions: { input: join(root, 'companion.html') },
    },
  });
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wav': 'audio/wav',
};

/** One unmasked text frame, server to page */
function frame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message));
  let head: Buffer;
  if (body.length < 126) head = Buffer.from([0x81, body.length]);
  else if (body.length < 65536) {
    head = Buffer.alloc(4);
    head.writeUInt16BE(0x817e);
    head.writeUInt16BE(body.length, 2);
  } else {
    head = Buffer.alloc(10);
    head.writeUInt16BE(0x817f);
    head.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([head, body]);
}

/** The whole text frames of what a page sent so far, and the rest */
function unframe(data: Buffer): { texts: string[]; rest: Buffer } {
  const texts: string[] = [];
  let at = 0;
  while (data.length - at >= 6) {
    const opcode = data[at] & 15;
    let size = data[at + 1] & 127;
    let head = 2;
    if (size === 126) {
      size = data.readUInt16BE(at + 2);
      head = 4;
    }
    if (data.length - at < head + 4 + size) break;
    const mask = data.subarray(at + head, at + head + 4);
    const body = Buffer.from(data.subarray(at + head + 4, at + head + 4 + size));
    for (let i = 0; i < size; i++) body[i] ^= mask[i % 4];
    if (opcode === 1) texts.push(body.toString());
    at += head + 4 + size;
  }
  return { texts, rest: data.subarray(at) };
}

export interface StandIn {
  url: string;
  /** To every page there is */
  send: (message: unknown) => void;
  /** Cuts every page off; they may come back */
  drop: () => void;
  close: () => void;
}

export async function standIn(options: {
  /** The built page */
  dir: string;
  /** Put into the page before anything else runs */
  head?: string;
  port?: number;
  sound: (name: string) => Buffer | null;
  /** With the address the page asked for */
  onConnect?: (address: string) => void;
  onText?: (text: string) => void;
}): Promise<StandIn> {
  const pages = new Set<Duplex>();
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let body: Buffer | string | null = null;
    if (path === '/') {
      const html = readFileSync(join(options.dir, 'companion.html'), 'utf8');
      body = html.replace('<head>', `<head>${options.head ?? ''}`);
    } else if (path.startsWith('/sound/')) body = options.sound(path.slice(7));
    else if (path.startsWith('/assets/')) {
      const file = join(options.dir, normalize(path));
      if (existsSync(file)) body = readFileSync(file);
    }
    res.statusCode = body === null ? 404 : 200;
    res.setHeader('Content-Type', TYPES[extname(path) || '.html'] ?? 'text/plain');
    res.end(body);
  });
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    socket.on('error', () => {});
    socket.on('close', () => pages.delete(socket));
    let held: Buffer = Buffer.alloc(0);
    socket.on('data', (data: Buffer) => {
      const { texts, rest } = unframe(Buffer.concat([held, data]));
      held = rest;
      texts.forEach((text) => options.onText?.(text));
    });
    pages.add(socket);
    options.onConnect?.(req.url ?? '');
  });
  await new Promise<void>((done) => server.listen(options.port ?? 0, '127.0.0.1', done));
  const cut = () => pages.forEach((page) => page.destroy());
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    send: (message) => pages.forEach((page) => page.write(frame(message))),
    drop: cut,
    close: () => {
      cut();
      server.closeAllConnections();
      server.close();
    },
  };
}
