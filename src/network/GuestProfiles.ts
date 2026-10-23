export interface GuestProfile {
  id: string;
  name: string;
}

export const DEFAULT_GUEST_PROFILE = "default";
const PROFILES_KEY = "terra-guest-profiles:v1";
const SELECTED_KEY = "terra-guest-profile:v1";
const validId = (id: unknown): id is string =>
  typeof id === "string" &&
  (id === DEFAULT_GUEST_PROFILE || /^[a-f0-9-]{36}$/.test(id));

export function guestProfiles(): GuestProfile[] {
  const profiles: GuestProfile[] = [
    { id: DEFAULT_GUEST_PROFILE, name: "Explorer" },
  ];
  const raw = localStorage.getItem(PROFILES_KEY);
  if (!raw) return profiles;
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return profiles;
    for (const entry of data) {
      if (!entry || typeof entry !== "object") continue;
      const { id, name } = entry as Record<string, unknown>;
      if (!validId(id) || typeof name !== "string" || !name.trim()) continue;
      const profile = { id, name: name.trim().slice(0, 24) };
      const existing = profiles.findIndex((p) => p.id === id);
      if (existing >= 0) profiles[existing] = profile;
      else profiles.push(profile);
    }
  } catch {
    // Invalid optional labels must not remove the legacy character credential.
  }
  return profiles;
}

export function selectedGuestProfile(): string {
  const id = sessionStorage.getItem(SELECTED_KEY);
  return guestProfiles().some((p) => p.id === id) ? id! : DEFAULT_GUEST_PROFILE;
}

export function selectGuestProfile(id: string): void {
  if (!validId(id)) throw new Error("Invalid character profile");
  // Selection is per tab; tokens and the available profiles survive closing it.
  sessionStorage.setItem(SELECTED_KEY, id);
}

export function saveGuestProfile(profile: GuestProfile): void {
  if (!validId(profile.id)) throw new Error("Invalid character profile");
  const profiles = guestProfiles();
  const existing = profiles.findIndex((p) => p.id === profile.id);
  const value = {
    id: profile.id,
    name: profile.name.trim().slice(0, 24) || "Explorer",
  };
  if (existing >= 0) profiles[existing] = value;
  else profiles.push(value);
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

export function guestCredentialKey(
  endpoint: string,
  profileId: string,
): string {
  if (!validId(profileId)) throw new Error("Invalid character profile");
  // Preserve the original token key exactly, retaining all existing progress.
  return profileId === DEFAULT_GUEST_PROFILE
    ? `terra-guest:${endpoint}`
    : `terra-guest-profile:${profileId}:${endpoint}`;
}
