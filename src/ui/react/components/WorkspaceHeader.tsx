interface WorkspaceHeaderProps {
  title: string;
  description: string;
  closeLabel: string;
  onClose: () => void;
}

/** Shared workspace chrome; retains existing desktop and mobile styling. */
export function WorkspaceHeader({ title, description, closeLabel, onClose }: WorkspaceHeaderProps) {
  return (
    <header className="inventory-header">
      <div>
        <span className="inventory-eyebrow">{description}</span>
        <h1>{title}</h1>
      </div>
      <button type="button" className="inventory-close" aria-label={closeLabel} onClick={onClose}>
        <kbd>ESC</kbd> Close ×
      </button>
    </header>
  );
}
