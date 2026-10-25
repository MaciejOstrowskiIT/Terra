import "./multiplayer.css";
import {
  installReactSessionSwitcher,
  mountMultiplayerConnect,
} from "../ui/react/features/multiplayer/MultiplayerConnect";
export function installSessionSwitcher(): void {
  installReactSessionSwitcher();
}
export async function startMultiplayer(): Promise<void> {
  mountMultiplayerConnect();
}
