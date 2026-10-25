/** Shared IndexedDB entry point. Keep the save database and schema unchanged. */
export function openWorldDatabase(
  name = "terra-world-mutations",
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("worlds"))
        request.result.createObjectStore("worlds", { keyPath: "seed" });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(
        new Error(
          "IndexedDB upgrade is blocked. Close older Terra tabs and reload.",
        ),
      );
    };
    request.onsuccess = () => {
      if (blocked) {
        request.result.close();
        return;
      }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}
