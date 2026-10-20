import type GUI from "lil-gui";
import type { CameraController } from "../../core/CameraController";

export function createCameraSection(gui: GUI, camera: CameraController): void {
    const flight = gui.addFolder("Camera");
    flight.add(camera, "speed", 5, 800, 1).name("Flight speed").listen();
    flight.add(camera, "acceleration", 1, 20, 0.5).name("Acceleration");
    flight.close();
}
