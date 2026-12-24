// Pure helpers for Supabase Storage path extraction & unused image detection.

export function extractStorageObjectPath(url, bucketName) {
  if (!url || typeof url !== "string" || !bucketName) return null;
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = url.slice(idx + marker.length).split("?")[0];
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

export function findOrphanedStorageFiles({
  bucketFiles = {},
  referencedUrls = [],
} = {}) {
  const buckets = Object.keys(bucketFiles);
  const referencedSet = new Set();

  for (const url of referencedUrls) {
    if (!url || typeof url !== "string") continue;
    for (const bucket of buckets) {
      const objPath = extractStorageObjectPath(url, bucket);
      if (objPath) {
        referencedSet.add(`${bucket}:${objPath}`);
      }
    }
  }

  let totalScanned = 0;
  let totalOrphanBytes = 0;
  const orphaned = [];

  for (const bucket of buckets) {
    const files = Array.isArray(bucketFiles[bucket]) ? bucketFiles[bucket] : [];
    for (const file of files) {
      const path = String(file?.path || file?.name || "").trim();
      if (!path || path.endsWith(".emptyFolderPlaceholder")) continue;
      totalScanned += 1;

      if (!referencedSet.has(`${bucket}:${path}`)) {
        const sizeBytes = Math.max(
          0,
          Number(file?.sizeBytes ?? file?.metadata?.size ?? 0) || 0,
        );
        totalOrphanBytes += sizeBytes;
        orphaned.push({
          bucket,
          path,
          sizeBytes,
          updatedAt: file?.updatedAt || file?.updated_at || file?.created_at || "",
        });
      }
    }
  }

  return {
    totalScanned,
    totalOrphanBytes,
    orphaned,
  };
}
