// The Dev log's entries this person has not read yet (0.94): a count for the badges, the CORE home and
// the Admin panel, from the versions alone, without the Dev log's page (and the whole log) loading.
import { api } from './api.js';
import { ctx } from './state.js';
import { compareVersions } from '/shared/versions.js';

// "Read up to" version per user, kept in this browser. Never visited: only the newest entry counts as new.
export const seenKey = () => `ltdc-devlog-read:${ctx.user?.id}`;
export function lastSeen() {
  try {
    return localStorage.getItem(seenKey());
  } catch {
    return null;
  }
}
export const isUnseen = (version, newest, seen = lastSeen()) => (seen ? compareVersions(version, seen) > 0 : version === newest);
export async function unseenCount() {
  const { versions } = await api.get('/api/devlog/versions');
  return versions.filter((v) => isUnseen(v, versions[0])).length;
}
