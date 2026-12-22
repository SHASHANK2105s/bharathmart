// Runs automatically before `npm run dev` (see package.json's "predev"). On Windows, Ctrl+C
// in a plain cmd.exe window doesn't always kill nodemon's child `node server.js` process —
// nodemon exits, but the orphaned process keeps holding the port, so the next `npm run dev`
// fails with EADDRINUSE. This finds whatever is actually listening on that port and frees it
// before nodemon tries to bind, so starting the server is reliable no matter how the last run ended.
const { execSync } = require('child_process');

const defaultPort = parseInt(process.env.PORT, 10) || 5000;
const portsToCheck = Array.from(new Set([defaultPort, 4000]));

function freeWindowsPort(port) {
  let output;
  try {
    output = execSync(`netstat -ano`, { encoding: 'utf8' });
  } catch (e) {
    return; // netstat unavailable — nothing we can do, let the server attempt to start normally
  }

  const pids = new Set();
  output.split('\n').forEach((line) => {
    const match = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i);
    if (match && parseInt(match[1], 10) === Number(port)) pids.add(match[2]);
  });

  pids.forEach((pid) => {
    if (pid === String(process.pid)) return;
    try {
      execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
      console.log(`[free-port] Freed port ${port} (killed stale process ${pid})`);
    } catch (e) {
      // Already gone by the time we got here — fine.
    }
  });
}

if (process.platform === 'win32') {
  portsToCheck.forEach((p) => freeWindowsPort(p));
}
