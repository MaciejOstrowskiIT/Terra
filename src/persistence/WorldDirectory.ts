import { openWorldDatabase } from "./WorldDatabase";

/** Read keys only: the launcher must not deserialize inventories or load gameplay. */
export async function localWorldSeeds(
  databaseName?: string,
): Promise<string[]> {
  const db = await openWorldDatabase(databaseName);
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("worlds", "readonly");
      const request = transaction.objectStore("worlds").getAllKeys();
      transaction.oncomplete = () =>
        resolve(
          request.result
            .filter((key): key is string => typeof key === "string")
            .sort(),
        );
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
