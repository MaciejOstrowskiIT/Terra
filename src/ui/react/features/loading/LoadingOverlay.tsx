import { useSyncExternalStore } from "react";
import { ViewStore } from "../../bridge/ViewStore";

interface LoadingView {
  visible: boolean;
  title: string;
  detail: string;
  recoverable: boolean;
  report: string;
  retry: string;
}
export const loadingView = new ViewStore<LoadingView>({
  visible: true,
  title: "Finding your horizon",
  detail: "Preparing the renderer & planting the first seed.",
  recoverable: false,
  report: "",
  retry: "",
});
export function updateLoading(patch: Partial<LoadingView>): void {
  loadingView.publish({ ...loadingView.getSnapshot(), ...patch });
}
export function LoadingOverlay() {
  const view = useSyncExternalStore(
    loadingView.subscribe,
    loadingView.getSnapshot,
    loadingView.getSnapshot,
  );
  return (
    <div
      id="loading"
      className={[
        !view.visible && "hidden",
        view.recoverable && "recoverable-error",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-hidden={!view.visible}
      role="status"
      aria-live="polite"
      data-startup-report={view.report || undefined}
    >
      <div className="loading-mark">t.</div>
      <h2>{view.title}</h2>
      <p>{view.detail}</p>
      <span className="loading-line" />
      {view.retry && (
        <>
          <a href={location.href}>Reload Terra →</a>
          <a href={view.retry}>Try WebGL 2 fallback →</a>
        </>
      )}
    </div>
  );
}
export interface LoadingPresenter {
  show(visible: boolean, title?: string, detail?: string): void;
  report(value: string): void;
}
export const loadingPresenter: LoadingPresenter = {
  show(visible, title, detail) {
    updateLoading({
      visible,
      ...(title ? { title } : {}),
      ...(detail ? { detail } : {}),
    });
  },
  report(report) {
    updateLoading({ report });
  },
};
