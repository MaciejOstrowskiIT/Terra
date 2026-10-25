import { Engine } from "../core/Engine";
import { GameUICoordinator } from "../ui/GameUICoordinator";
import { prepareGameShell } from "./GameBootstrap";
import { updateLoading } from "../ui/react/features/loading/LoadingOverlay";

export async function startSingleplayer(): Promise<void> {
  let engine: Engine | undefined;
  try {
    await prepareGameShell();
    engine = new Engine();
    engine.attachUI(new GameUICoordinator(engine.clientAPI()));
    await engine.start();
  } catch (error) {
    engine?.dispose();
    updateLoading({ visible: false });
    throw error;
  }
}
