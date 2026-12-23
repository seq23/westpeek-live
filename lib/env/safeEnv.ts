import registry from '@/deployment/env-var-registry.json';

const demoDefaults = registry.demoDefaults as Record<string, string | undefined>;

/**
 * 22 Dec 2026 security scan: deployment/env-var-registry.json is public and holds DEMO values for
 * local runs and the test suite. The app used to fall back to them, so an unset production secret
 * quietly became a published one. There is no fallback any more, and in production a secret that
 * equals its registry demo value is refused with a named error.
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
  'EVENT_DEMO_CLIENT_CODE',
  'EVENT_DEMO_SPEAKER_CODE',
  'EVENT_DEMO_SPONSOR_CODE',
  'EVENT_DEMO_VIP_CODE',
  'EVENT_DEMO_CREW_LITE_CODE',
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

/** Throws in production when a secret is still its published demo value. The local e2e server (production mode on localhost, opted in by playwright.config.ts) is the only exception. */
export function assertNoDemoSecrets(env: Record<string, string | undefined> = process.env, only?: readonly string[]) {
  if (env.NODE_ENV !== 'production') return;
  if (env.NEXT_PHASE === 'phase-production-build') return;
  if (runsOnLocalhostForE2e(env)) return;
  const keys = demoSecretKeysInUse(env).filter((key) => !only || only.includes(key));
  if (keys.length) throw new DemoSecretInProductionError(keys);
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
