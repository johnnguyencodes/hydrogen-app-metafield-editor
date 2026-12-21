// Pure planning for the P6 cleanup of the old Shopify fields. No I/O.

export const PRODUCT_NAMESPACE = "plant";
export const OLD_PRODUCT_KEYS = ["images", "journal"] as const;
export const OLD_PHOTO_FIELDS = [
  "image_url",
  "image_width",
  "image_height",
  "file_type",
] as const;

export type FetchedProduct = {
  id: string;
  handle: string;
  /** keys of the plant namespace that have a metafield value on this product */
  presentKeys: string[];
};

export type FetchedPhoto = {
  id: string;
  handle: string;
  fields: { key: string; value: string | null }[];
};

export type FetchedState = {
  products: FetchedProduct[];
  photos: FetchedPhoto[];
  /** live plant-namespace product metafield definitions */
  metafieldDefinitions: { id: string; key: string }[];
  photoDefinition: { id: string; fieldKeys: string[] } | null;
};

export type DeletionPlan = {
  metafieldDeletes: {
    ownerId: string;
    handle: string;
    namespace: string;
    key: string;
  }[];
  metafieldDefinitionDeletes: { id: string; key: string }[];
  photoDefinitionId: string | null;
  photoFieldKeysToRemove: string[];
  photoValueCounts: Record<string, number>;
  photosMissingImage: string[];
};

const isOldProductKey = (key: string) =>
  (OLD_PRODUCT_KEYS as readonly string[]).includes(key);

export function planDeletions(state: FetchedState): DeletionPlan {
  const metafieldDeletes: DeletionPlan["metafieldDeletes"] = [];
  for (const product of state.products) {
    for (const key of OLD_PRODUCT_KEYS) {
      if (product.presentKeys.includes(key)) {
        metafieldDeletes.push({
          ownerId: product.id,
          handle: product.handle,
          namespace: PRODUCT_NAMESPACE,
          key,
        });
      }
    }
  }

  const liveKeys = state.photoDefinition?.fieldKeys ?? [];
  const photoFieldKeysToRemove = OLD_PHOTO_FIELDS.filter((k) =>
    liveKeys.includes(k)
  );
  const hasValue = (v: string | null | undefined) => v != null && v !== "";

  const photoValueCounts: Record<string, number> = {};
  for (const key of photoFieldKeysToRemove) {
    photoValueCounts[key] = state.photos.filter((p) =>
      hasValue(p.fields.find((f) => f.key === key)?.value)
    ).length;
  }

  return {
    metafieldDeletes,
    metafieldDefinitionDeletes: state.metafieldDefinitions
      .filter((d) => isOldProductKey(d.key))
      .map(({ id, key }) => ({ id, key })),
    photoDefinitionId: state.photoDefinition?.id ?? null,
    photoFieldKeysToRemove,
    photoValueCounts,
    photosMissingImage: state.photos
      .filter((p) => !hasValue(p.fields.find((f) => f.key === "image")?.value))
      .map((p) => p.handle),
  };
}

export function isEmptyPlan(plan: DeletionPlan): boolean {
  return (
    plan.metafieldDeletes.length === 0 &&
    plan.metafieldDefinitionDeletes.length === 0 &&
    plan.photoFieldKeysToRemove.length === 0
  );
}

export function chunk<T>(items: T[], size: number): T[][] {
  if (size < 1) throw new Error(`chunk size must be at least 1, got ${size}`);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function formatPlan(plan: DeletionPlan, sampleSize = 5): string[] {
  if (isEmptyPlan(plan)) return ["Nothing to delete: the old fields are already gone."];
  const lines: string[] = [];
  for (const key of OLD_PRODUCT_KEYS) {
    const rows = plan.metafieldDeletes.filter((d) => d.key === key);
    if (rows.length === 0) continue;
    const sample = rows.slice(0, sampleSize).map((r) => r.handle);
    const more = rows.length > sampleSize ? ", ..." : "";
    lines.push(
      `product metafield ${PRODUCT_NAMESPACE}.${key}: ${rows.length} value(s) on ${rows.length} product(s), e.g. ${sample.join(", ")}${more}`
    );
  }
  for (const d of plan.metafieldDefinitionDeletes) {
    lines.push(`product metafield definition ${PRODUCT_NAMESPACE}.${d.key}: delete`);
  }
  for (const key of plan.photoFieldKeysToRemove) {
    lines.push(
      `photo field ${key}: remove the field definition (${plan.photoValueCounts[key]} photo value(s) go with it)`
    );
  }
  return lines;
}
