#!/usr/bin/env node
/**
 * Bootstrap strong local cryptographic secrets into root `.env` and `crm/.env`
 * without ever overwriting existing user-configured vendor API keys.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function randomHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomBase64(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64');
}

function isWeakValue(val) {
  if (!val) return true;
  const v = val.replace(/^["']|["']$/g, '').trim();
  return (
    v.length < 24 ||
    /change-me|replace-with|generate_|dev-only|dev-secret/i.test(v)
  );
}

function parseEnvMap(raw) {
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    map.set(k, v);
  }
  return map;
}

function upsertEnvFile(filePath, defaults) {
  const existingRaw = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const map = parseEnvMap(existingRaw);
  const lines = existingRaw ? existingRaw.split(/\r?\n/) : [];
  let changed = false;

  for (const [key, generator] of Object.entries(defaults)) {
    const cur = map.get(key);
    if (isWeakValue(cur)) {
      const nextVal = `"${generator()}"`;
      const idx = lines.findIndex((l) => l.trim().startsWith(`${key}=`));
      if (idx !== -1) {
        lines[idx] = `${key}=${nextVal}`;
      } else {
        lines.push(`${key}=${nextVal}`);
      }
      map.set(key, nextVal);
      changed = true;
    }
  }

  if (changed || !fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, lines.filter((l, i, a) => i < a.length - 1 || l !== '').join('\n') + '\n', 'utf8');
  }
  return changed;
}

function main() {
  const sharedWebhookSecret = randomHex(24);
  const sharedCrmJwt = randomHex(32);
  const sharedImapKey = randomBase64(32);

  const rootChanged = upsertEnvFile(path.join(ROOT, '.env'), {
    JWT_ACCESS_SECRET: () => randomHex(32),
    PAYOUT_ENCRYPTION_KEY: () => randomHex(32),
    CRM_JWT_SECRET: () => sharedCrmJwt,
    CRM_IMAP_ENCRYPTION_KEY: () => sharedImapKey,
    CRM_WEBHOOK_SECRET: () => sharedWebhookSecret,
  });

  const crmChanged = upsertEnvFile(path.join(ROOT, 'crm', '.env'), {
    JWT_SECRET: () => sharedCrmJwt,
    LEAD_WEBHOOK_SECRET: () => sharedWebhookSecret,
    IMAP_ENCRYPTION_KEY: () => sharedImapKey,
  });

  const backendChanged = upsertEnvFile(path.join(ROOT, 'backend', '.env'), {
    JWT_ACCESS_SECRET: () => randomHex(32),
    PAYOUT_ENCRYPTION_KEY: () => randomHex(32),
    CRM_WEBHOOK_SECRET: () => sharedWebhookSecret,
  });

  console.log(
    `Env secrets initialized safely (root/.env: ${rootChanged ? 'updated' : 'ok'}, crm/.env: ${crmChanged ? 'updated' : 'ok'}, backend/.env: ${backendChanged ? 'updated' : 'ok'})`
  );
}

main();
