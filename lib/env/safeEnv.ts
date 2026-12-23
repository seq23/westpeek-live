import registry from '@/deployment/env-var-registry.json';

const demoDefaults = registry.demoDefaults as Record<string, string | undefined>;

/**
 * 22 Dec 2026 security scan: deployment/env-var-registry.json is public and holds DEMO values for
 * local runs and the test suite. The app used to fall back to them, so an unset production secret
 * quietly became a published one. There is no fallback any more. A secret that still equals its demo
 * value is WARNED about first (key names only, never values) in the server log and on the owner console,
 * so a deploy can never lock the owner and crew out. getEnv refuses only once the owner sets
 * REFUSE_DEMO_SECRETS=true, after the console readout is empty. The LiveKit HMAC webhook path (a custom
 * caller, not a person; LiveKit itself signs with a JWT) refuses a demo secret at once.
 * The five EVENT_DEMO_*_CODE keys are not listed: the app no longer reads them.
 */
const DEMO_SECRET_KEYS = [
  'CREW_ACCESS_PASSWORD',
  'OPERATOR_LAUNCHPAD_PASSWORD',
  'OWNER_MASTER_ACCESS_PASSWORD',
  'OWNER_MASTER_ACCESS_PASSWORD_2',
  'V5_ACCESS_COOKIE_SECRET',
  'LIVEKIT_WEBHOOK_SECRET',
  'LIVEKIT_WEBHOOK_API_SECRET',
  'LIVEKIT_API_SECRET',
] as const;

export class DemoSecretInProductionError extends Error {
  readonly code = 'DEMO_SECRET_IN_PRODUCTION';
  readonly keys: string[];
  constructor(keys: string[]) {
    super(`DEMO_SECRET_IN_PRODUCTION: ${keys.join(', ')} still hold the published demo value. Set a private value in the host's secrets.`);
    this.name = 'DemoSecretInProductionError';
    this.keys = keys;
  }
}

/** Names (never values) of the secrets that equal their published demo value. */
export function demoSecretKeysInUse(env: Record<string, string | undefined> = process.env): string[] {
  return DEMO_SECRET_KEYS.filter((key) => {
    const demo = demoDefaults[key];
    return Boolean(demo) && env[key] === demo;
  });
}

function runsOnLocalhostForE2e(env: Record<string, string | undefined>) {
  if (env.ALLOW_DEMO_SECRETS_FOR_LOCAL_E2E !== 'true') return false;
  try {
    const host = new URL(env.NEXT_PUBLIC_APP_URL || '').hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

/** Names (never values) of demo secrets in use where it matters: production, not the build, not the local e2e server. */
export function productionDemoSecretKeys(env: Record<string, string | undefined> = process.env, only?: readonly string[]): string[] {
  if (env.NODE_ENV !== 'production') return [];
  if (env.NEXT_PHASE === 'phase-production-build') return [];
  if (runsOnLocalhostForE2e(env)) return [];
  return demoSecretKeysInUse(env).filter((key) => !only || only.includes(key));
}

/** Throws in production when a secret is still its published demo value (used for the webhook HMAC path). */
export function assertNoDemoSecrets(env: Record<string, string | undefined> = process.env, only?: readonly string[]) {
  const keys = productionDemoSecretKeys(env, only);
  if (keys.length) throw new DemoSecretInProductionError(keys);
}

let lastWarned = '';

/** Called by getEnv: warns (names only) and never blocks, unless REFUSE_DEMO_SECRETS=true. Returns the names. */
export function checkDemoSecrets(env: Record<string, string | undefined> = process.env): string[] {
  const keys = productionDemoSecretKeys(env);
  if (!keys.length) return keys;
  if (env.REFUSE_DEMO_SECRETS === 'true') throw new DemoSecretInProductionError(keys);
  const line = keys.join(', ');
  if (line !== lastWarned) {
    lastWarned = line;
    console.warn(`DEMO_SECRET_IN_PRODUCTION (warning only): ${line} still hold the published demo value. Set private values in the host's secrets, then set REFUSE_DEMO_SECRETS=true.`);
  }
  return keys;
}

export function missingAccessEnv() {
  const missing: string[] = [];
  if (!process.env.CREW_ACCESS_PASSWORD) missing.push('CREW_ACCESS_PASSWORD');
  if (!process.env.OPERATOR_LAUNCHPAD_PASSWORD) missing.push('OPERATOR_LAUNCHPAD_PASSWORD');
  if (!process.env.V5_ACCESS_COOKIE_SECRET) missing.push('V5_ACCESS_COOKIE_SECRET');
  return missing;
}

export function accessDefaultLines() {
  return [
    'CREW_ACCESS_PASSWORD=<private value, 12+ characters>',
    'OPERATOR_LAUNCHPAD_PASSWORD=<private value, 12+ characters>',
    'OWNER_MASTER_ACCESS_PASSWORD=<private value, 12+ characters>',
    'V5_ACCESS_COOKIE_SECRET=<32+ character internal cookie secret>',
  ];
}

export function safeAccessCookieNames() {
  return {
    crewCookieName: process.env.V5_CREW_COOKIE_NAME || 'wpl_crew_access',
    specialGuestCookieName: process.env.V5_SPECIAL_GUEST_COOKIE_NAME || 'wpl_guest_access',
    operatorCookieName: process.env.V5_OPERATOR_COOKIE_NAME || 'wpl_operator_access',
    ownerCookieName: process.env.V5_OWNER_COOKIE_NAME || 'wpl_owner_access',
  };
}
