#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const AUTOMATION_PORT = '9898';
const pnpmCommand = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

let viteServer;
let simulatorProcess;
let shuttingDown = false;

async function main() {
  viteServer = await createServer({
    mode: 'simulator',
    server: { host: '127.0.0.1', port: 5173, strictPort: false },
  });
  await viteServer.listen();
  const address = viteServer.httpServer?.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not determine the Vite server port.');
  }

  const url = `http://localhost:${address.port}/`;
  console.log(`[simulator] Starting EvenHub simulator at ${url}`);
  simulatorProcess = spawn(
    pnpmCommand,
    ['exec', 'evenhub-simulator', url, '--automation-port', AUTOMATION_PORT],
    { stdio: 'inherit' },
  );
  simulatorProcess.on('error', (error) => {
    console.error(`[simulator] EvenHub simulator failed to start: ${error.message}`);
    void shutdown(1);
  });
  simulatorProcess.on('close', (code, signal) => {
    void shutdown(code ?? (signal ? 1 : 0));
  });
}

async function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (simulatorProcess?.exitCode === null && !simulatorProcess.killed) {
    simulatorProcess.kill('SIGTERM');
  }
  await viteServer?.close();
  process.exitCode = exitCode;
}

process.once('SIGINT', () => {
  void shutdown(130);
});
process.once('SIGTERM', () => {
  void shutdown(143);
});

main().catch((error) => {
  console.error(`[simulator] ${error instanceof Error ? error.message : String(error)}`);
  void shutdown(1);
});
