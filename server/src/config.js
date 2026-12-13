import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
const ENV_PATH = path.join(ROOT, '.env');

if (fs.existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);

// No ambiguous characters (0/O, 1/l/I) so the passcode is easy to type on a phone.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function generatePasscode(length = 10) {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

/** Reads REMOTE_PASSCODE from .env, creating one (and persisting it) on first run. */
function resolvePasscode() {
  const existing = process.env.REMOTE_PASSCODE?.trim();
  if (existing) return { passcode: existing, generated: false };

  const passcode = generatePasscode();
  const current = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  const separator = current && !current.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(ENV_PATH, `${separator}REMOTE_PASSCODE=${passcode}\n`);
  return { passcode, generated: true };
}

function intFromEnv(name, fallback, min, max) {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const { passcode, generated } = resolvePasscode();

export const config = {
  port: intFromEnv('PORT', 3000, 1, 65535),
  host: process.env.HOST?.trim() || '0.0.0.0',
  passcode,
  passcodeGenerated: generated,
  clientDist: path.join(ROOT, 'client', 'dist'),
  screen: {
    maxWidth: intFromEnv('SCREEN_MAX_WIDTH', 1280, 320, 3840),
    quality: intFromEnv('SCREEN_JPEG_QUALITY', 55, 10, 95),
  },
};
