import GUI, {
  Controller,
  ColorController,
  NumberController,
  OptionController,
} from "lil-gui";
import { ViewStore } from "../../bridge/ViewStore";

export interface SettingSnapshot {
  name: string;
  disabled: boolean;
  hidden: boolean;
  className: string;
  value: unknown;
  color: string;
  min?: number;
  max?: number;
  step?: number;
  names: readonly unknown[];
  values: readonly unknown[];
}
export interface FolderSnapshot {
  title: string;
  closed: boolean;
  hidden: boolean;
  controllers: readonly Controller[];
  folders: readonly GUI[];
}
const sameArray = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
const empty: readonly unknown[] = [];

/** Compatibility polling publishes only changed cells, never a whole-tree value signature. */
export class SettingsModel {
  readonly catalog = new ViewStore(0);
  private folders = new Map<GUI, ViewStore<FolderSnapshot>>();
  private controls = new Map<
    Controller,
    { store: ViewStore<SettingSnapshot>; active: number }
  >();
  private seen = new WeakSet<Controller>();
  private names = new WeakMap<Controller, string>();
  private disposed = false;
  private identities = new WeakMap<object, number>();
  private nextIdentity = 0;
  key(object: object): number {
    let id = this.identities.get(object);
    if (id === undefined) {
      id = ++this.nextIdentity;
      this.identities.set(object, id);
    }
    return id;
  }
  constructor(readonly gui: GUI) {
    this.sync();
  }
  folder(gui: GUI): ViewStore<FolderSnapshot> {
    return this.folders.get(gui)!;
  }
  control(controller: Controller) {
    let cell = this.controls.get(controller);
    if (!cell) {
      cell = { store: new ViewStore(this.read(controller)), active: 0 };
      this.controls.set(controller, cell);
    }
    const target = cell;
    return {
      getSnapshot: target.store.getSnapshot,
      subscribe: (listener: () => void) => {
        target.active++;
        // A collapsed folder may have changed while no controls were mounted.
        this.update(controller, target.store);
        const unsubscribe = target.store.subscribe(listener);
        return () => {
          target.active--;
          unsubscribe();
        };
      },
    };
  }
  private read(c: Controller): SettingSnapshot {
    if (c instanceof ColorController) c.updateDisplay();
    const numeric = c instanceof NumberController ? c : undefined;
    return {
      name: c._name,
      disabled: c._disabled,
      hidden: c._hidden,
      className: c.domElement.className,
      value:
        c instanceof ColorController
          ? c.$input.value
          : (c.getValue() as unknown),
      color: c instanceof ColorController ? c.$input.value : "",
      min: numeric?._min as number | undefined,
      max: numeric?._max as number | undefined,
      step: numeric?._step as number | undefined,
      names: c instanceof OptionController ? [...c._names] : empty,
      values: c instanceof OptionController ? [...c._values] : empty,
    };
  }
  private update(c: Controller, store: ViewStore<SettingSnapshot>): void {
    const next = this.read(c),
      previous = store.getSnapshot();
    if (
      next.name === previous.name &&
      next.disabled === previous.disabled &&
      next.hidden === previous.hidden &&
      next.className === previous.className &&
      Object.is(next.value, previous.value) &&
      next.color === previous.color &&
      next.min === previous.min &&
      next.max === previous.max &&
      next.step === previous.step &&
      sameArray(next.names, previous.names) &&
      sameArray(next.values, previous.values)
    )
      return;
    store.publish(next);
  }
  sync(): void {
    if (this.disposed) return;
    let catalogChanged = false;
    const liveFolders = new Set<GUI>(),
      liveControls = new Set<Controller>();
    const visit = (gui: GUI) => {
      liveFolders.add(gui);
      let store = this.folders.get(gui);
      const previous = store?.getSnapshot();
      if (
        !previous ||
        previous.title !== gui._title ||
        previous.closed !== gui._closed ||
        previous.hidden !== gui._hidden ||
        !sameArray(previous.controllers, gui.controllers) ||
        !sameArray(previous.folders, gui.folders)
      ) {
        const next = {
          title: gui._title,
          closed: gui._closed,
          hidden: gui._hidden,
          controllers: [...gui.controllers],
          folders: [...gui.folders],
        };
        // Open/close only updates its own folder; catalog changes affect search results.
        if (
          !previous ||
          previous.title !== next.title ||
          previous.hidden !== next.hidden ||
          !sameArray(previous.controllers, next.controllers) ||
          !sameArray(previous.folders, next.folders)
        )
          catalogChanged = true;
        if (store) store.publish(next);
        else {
          store = new ViewStore(next);
          this.folders.set(gui, store);
        }
      }
      for (const controller of gui.controllers) {
        liveControls.add(controller);
        if (!this.seen.has(controller)) {
          controller.listen(false);
          this.seen.add(controller);
        }
        if (this.names.get(controller) !== controller._name) {
          this.names.set(controller, controller._name);
          catalogChanged = true;
        }
      }
      for (const folder of gui.folders) visit(folder);
    };
    visit(this.gui);
    for (const gui of this.folders.keys())
      if (!liveFolders.has(gui)) this.folders.delete(gui);
    for (const [controller, cell] of this.controls) {
      if (!liveControls.has(controller)) this.controls.delete(controller);
      else if (cell.active) this.update(controller, cell.store);
    }
    if (catalogChanged) this.catalog.publish(this.catalog.getSnapshot() + 1);
  }
  dispose(): void {
    this.disposed = true;
    this.folders.clear();
    this.controls.clear();
  }
}
