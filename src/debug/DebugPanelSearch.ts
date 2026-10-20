export interface SearchableController {
  _name: string;
  property: string | number | symbol;
  parent: SearchableFolder;
  domElement: HTMLElement;
  $name: HTMLElement;
  show(show?: boolean): this;
}

export interface SearchableFolder {
  _title: string;
  _closed: boolean;
  parent?: SearchableFolder;
  domElement: HTMLElement;
  $title: HTMLElement;
  children: Array<SearchableFolder | SearchableController>;
  controllers: SearchableController[];
  folders: SearchableFolder[];
  show(show?: boolean): this;
  open(open?: boolean): this;
  controllersRecursive(): SearchableController[];
  foldersRecursive(): SearchableFolder[];
}

export interface SearchResult {
  query: string;
  terms: string[];
  active: boolean;
  matchCount: number;
  totalCount: number;
  matchedControllers: Set<SearchableController>;
  matchedFolders: Set<SearchableFolder>;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightMatch(text: string, terms: string[]): string {
  if (!text || !terms.length) return escapeHtml(text || "");
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);
  return parts
    .map((part) => {
      const isHit = terms.some((t) => t.toLowerCase() === part.toLowerCase());
      const safe = escapeHtml(part);
      return isHit ? `<mark class="gui-search-match">${safe}</mark>` : safe;
    })
    .join("");
}

export class DebugPanelFilter {
  private savedFolderStates = new Map<SearchableFolder, boolean>();
  private searchActive = false;

  get isActive(): boolean {
    return this.searchActive;
  }

  filter(root: SearchableFolder, rawQuery: string): SearchResult {
    const query = (rawQuery ?? "").trim();
    const allControllers = root.controllersRecursive();
    const allFolders = root.foldersRecursive();

    if (query.length < 2) {
      if (this.searchActive) {
        this.restore(root);
      }
      return {
        query,
        terms: [],
        active: false,
        matchCount: allControllers.length,
        totalCount: allControllers.length,
        matchedControllers: new Set(allControllers),
        matchedFolders: new Set(allFolders),
      };
    }

    if (!this.searchActive) {
      this.savedFolderStates.clear();
      for (const folder of allFolders) {
        this.savedFolderStates.set(folder, folder._closed);
      }
      this.searchActive = true;
    }

    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);

    // 1. Identify which folders match by title directly
    const titleMatchedFolders = new Set<SearchableFolder>();
    for (const folder of allFolders) {
      const folderTitle = (folder._title || "").toLowerCase();
      if (terms.every((t) => folderTitle.includes(t))) {
        titleMatchedFolders.add(folder);
      }
    }

    // 2. Identify matching controllers
    const matchedControllers = new Set<SearchableController>();
    for (const controller of allControllers) {
      let current: SearchableFolder | undefined = controller.parent;
      let hasTitleMatchedAncestor = false;
      const ancestorTitles: string[] = [];
      while (current && current !== root) {
        if (titleMatchedFolders.has(current)) {
          hasTitleMatchedAncestor = true;
        }
        if (current._title) {
          ancestorTitles.push(current._title);
        }
        current = current.parent;
      }

      if (hasTitleMatchedAncestor) {
        matchedControllers.add(controller);
        continue;
      }

      const searchableText =
        `${controller._name || ""} ${String(controller.property || "")} ${ancestorTitles.join(" ")}`.toLowerCase();
      if (terms.every((t) => searchableText.includes(t))) {
        matchedControllers.add(controller);
      }
    }

    // 3. Update folder visibility and open state
    const matchedFolders = new Set<SearchableFolder>();
    for (const folder of allFolders) {
      const hasMatchingDescendants = folder
        .controllersRecursive()
        .some((c) => matchedControllers.has(c));
      if (hasMatchingDescendants) {
        matchedFolders.add(folder);
        folder.show(true);
        folder.open(true);
        if (
          terms.some((t) => (folder._title || "").toLowerCase().includes(t))
        ) {
          folder.$title.innerHTML = highlightMatch(folder._title, terms);
        } else {
          folder.$title.textContent = folder._title;
        }
      } else {
        folder.show(false);
      }
    }

    // 4. Update controller visibility and label highlighting
    for (const controller of allControllers) {
      const isMatch = matchedControllers.has(controller);
      controller.show(isMatch);
      if (isMatch) {
        if (
          terms.some((t) => (controller._name || "").toLowerCase().includes(t))
        ) {
          controller.$name.innerHTML = highlightMatch(controller._name, terms);
        } else {
          controller.$name.textContent = controller._name;
        }
      } else {
        controller.$name.textContent = controller._name;
      }
    }

    return {
      query,
      terms,
      active: true,
      matchCount: matchedControllers.size,
      totalCount: allControllers.length,
      matchedControllers,
      matchedFolders,
    };
  }

  restore(root: SearchableFolder): void {
    const allControllers = root.controllersRecursive();
    const allFolders = root.foldersRecursive();

    for (const folder of allFolders) {
      const wasClosed = this.savedFolderStates.get(folder);
      if (wasClosed !== undefined) {
        folder.open(!wasClosed);
      }
      folder.show(true);
      folder.$title.textContent = folder._title;
    }

    for (const controller of allControllers) {
      controller.show(true);
      controller.$name.textContent = controller._name;
    }

    this.savedFolderStates.clear();
    this.searchActive = false;
  }
}
