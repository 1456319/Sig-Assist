import { serverUrl, channel } from '../../../config/iguana-site.json';
import type { ConnectorConfig } from './types';

// Only the non-secret site defaults belong in the page. The bridge discovers
// the login or uses an installed, server-matched private profile. In particular,
// changing the URL and switching to manual auth must never reuse another site's login.
export const DEFAULT_IGUANA_SERVER_URL = serverUrl.trim();
export const DEFAULT_IGUANA_CHANNEL = channel.trim() || 'MessageBroker';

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
    username: '',
    password: '',
    authMode: 'login-page',
    channel: DEFAULT_IGUANA_CHANNEL,
    after: yesterdayMidnight(now),
    before: '',
    filter: '',
    limit: 1000,
  };
}
