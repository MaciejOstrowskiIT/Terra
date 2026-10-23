import "./multiplayer.css";
import type { MultiplayerGame } from "./MultiplayerGame";
import {
  DEFAULT_GUEST_PROFILE,
  guestProfiles,
  saveGuestProfile,
  selectedGuestProfile,
  selectGuestProfile,
} from "./GuestProfiles";
export function installSessionSwitcher(): void {
  const link = document.createElement("a");
  link.textContent = "Multiplayer";
  link.className = "multiplayer-switch";
  const url = new URL(location.href);
  url.searchParams.set("multiplayer", "1");
  link.href = url.href;
  document.querySelector(".top-actions")?.prepend(link);
}
export async function startMultiplayer(): Promise<void> {
  document.body.classList.add("multiplayer-menu");
  document.querySelector("#loading")?.classList.add("hidden");
  const form = document.createElement("form");
  form.className = "multiplayer-connect";
  form.innerHTML = `<p class="eyebrow">TERRA / SHARED WORLDS</p><h1>Multiplayer</h1><h2>Join Server</h2><label>Server URL<input name="endpoint" type="url" required maxlength="256"></label><label>Character profile<span class="multiplayer-profiles"><select name="profile" aria-describedby="profile-help"></select><button type="button" class="multiplayer-new-profile">New profile</button></span></label><p id="profile-help" class="multiplayer-help">Each profile has its own server character and inventory. To play in two tabs, choose a different profile in each tab.</p><label>Display name<input name="name" required maxlength="24" value="Explorer" aria-describedby="name-help"></label><p id="name-help" class="multiplayer-help">Changing the name keeps the same character. Your single-player worlds stay separate.</p><button type="submit">Connect</button><a class="multiplayer-local">Single Player</a><p role="status" aria-live="polite"></p>`;
  const endpoint = form.elements.namedItem("endpoint") as HTMLInputElement;
  endpoint.value =
    import.meta.env.VITE_GAME_SERVER_URL ||
    (location.hostname === "game.maciejostrowski.dev"
      ? "https://api.game.maciejostrowski.dev"
      : "http://localhost:2567");
  const url = new URL(location.href);
  url.searchParams.delete("multiplayer");
  form.querySelector<HTMLAnchorElement>(".multiplayer-local")!.href = url.href;
  document.body.append(form);
  const status = form.querySelector<HTMLElement>('[role="status"]')!,
    button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!,
    profileSelect = form.elements.namedItem("profile") as HTMLSelectElement,
    name = form.elements.namedItem("name") as HTMLInputElement,
    newProfile = form.querySelector<HTMLButtonElement>(
      ".multiplayer-new-profile",
    )!;
  const showProfiles = (selected: string): void => {
    profileSelect.replaceChildren();
    for (const profile of guestProfiles()) {
      const option = document.createElement("option");
      option.value = profile.id;
      option.textContent =
        profile.id === DEFAULT_GUEST_PROFILE
          ? `${profile.name} (original character)`
          : profile.name;
      profileSelect.append(option);
    }
    profileSelect.value = selected;
    name.value =
      guestProfiles().find((p) => p.id === selected)?.name || "Explorer";
  };
  try {
    showProfiles(selectedGuestProfile());
  } catch {
    status.textContent =
      "Browser storage is unavailable. Allow local storage to keep your character.";
    button.disabled = newProfile.disabled = true;
  }
  profileSelect.onchange = () => {
    try {
      selectGuestProfile(profileSelect.value);
      showProfiles(profileSelect.value);
      status.textContent = "";
    } catch (error) {
      status.textContent = String(error);
    }
  };
  newProfile.onclick = () => {
    try {
      const profiles = guestProfiles();
      let label = `Explorer ${profiles.length + 1}`;
      while (profiles.some((p) => p.name === label)) label += "+";
      const profile = { id: crypto.randomUUID(), name: label };
      saveGuestProfile(profile);
      selectGuestProfile(profile.id);
      showProfiles(profile.id);
      status.textContent =
        "New character selected. Set a display name and connect.";
      name.focus();
      name.select();
    } catch (error) {
      status.textContent = String(error);
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    button.disabled = true;
    profileSelect.disabled =
      newProfile.disabled =
      endpoint.disabled =
      name.disabled =
        true;
    status.textContent = "Connecting to world…";
    let session: import("./MultiplayerSession").MultiplayerSession | undefined;
    let game: MultiplayerGame | undefined;
    try {
      const { MultiplayerSession } = await import("./MultiplayerSession");
      selectGuestProfile(profileSelect.value);
      saveGuestProfile({ id: profileSelect.value, name: name.value });
      session = new MultiplayerSession(
        endpoint.value.trim(),
        profileSelect.value,
      );
      await session.connect(name.value.trim());
      const { MultiplayerGame } = await import("./MultiplayerGame");
      game = new MultiplayerGame(session);
      await game.start();
      form.remove();
    } catch (error) {
      game?.dispose();
      await session?.disconnect();
      status.textContent = String(error).includes("Player already connected")
        ? "This character is already connected in another tab. Choose New profile to join as a different player, or close the other session and retry. After a lost connection, reconnection is reserved for up to 20 seconds. Changing Display name does not change the character."
        : String(error);
      button.disabled = false;
      profileSelect.disabled =
        newProfile.disabled =
        endpoint.disabled =
        name.disabled =
          false;
    }
  };
}
