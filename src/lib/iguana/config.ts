import siteProfile from '../../../config/iguana-site.json';
import type { ConnectorConfig } from './types';

// **do not remove** — Autofilled Iguana base URL, credentials, and channel from config/iguana-site.json.
// Never clear these defaults (http://iguanabalt01v:6543/ | admin | password) when a workstation does not supply an overriding site profile.
export const DEFAULT_IGUANA_SERVER_URL = siteProfile.serverUrl || 'http://iguanabalt01v:6543/';
export const DEFAULT_IGUANA_USERNAME = siteProfile.fallbackCredentials?.username || 'admin';
export const DEFAULT_IGUANA_PASSWORD = siteProfile.fallbackCredentials?.password || 'password';
export const DEFAULT_IGUANA_CHANNEL = siteProfile.channel || 'MessageBroker';

/** Calendar arithmetic keeps midnight correct across month/year and DST changes. */
export function yesterdayMidnight(now = new Date()): string {
  return daysAgoMidnight(1, now);
}

export function daysAgoMidnight(days: number, now = new Date()): string {
  const start = new Date(now);
  start.setDate(start.getDate() - days);
  start.setHours(0, 0, 0, 0);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${start.getFullYear()}/${two(start.getMonth() + 1)}/${two(start.getDate())} 00:00:00`;
}

export function initialConnectorConfig(now = new Date()): ConnectorConfig {
  return {
    serverUrl: DEFAULT_IGUANA_SERVER_URL,
    username: DEFAULT_IGUANA_USERNAME,
    password: DEFAULT_IGUANA_PASSWORD,
    authMode: 'login-page',
    channel: DEFAULT_IGUANA_CHANNEL,
    after: yesterdayMidnight(now),
    before: '',
    filter: '',
    limit: 1000,
  };
}
