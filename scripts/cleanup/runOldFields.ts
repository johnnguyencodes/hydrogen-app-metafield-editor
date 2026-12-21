import { assertNoUserErrors, type adminRequest } from "../../src/lib/admin";
import {
  chunk,
  formatPlan,
  isEmptyPlan,
  OLD_PRODUCT_KEYS,
  PRODUCT_NAMESPACE,
  planDeletions,
  type DeletionPlan,
  type FetchedState,
} from "./oldFieldsPlan";

type Request = typeof adminRequest;
type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };

const METAFIELDS_DELETE_BATCH = 25;
const RETRIES = 5;

/** Retries throttling and transient HTTP errors with exponential backoff. */
export function withRetry(
  request: Request,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Request {
  return (async (query: string, variables?: Record<string, unknown>) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await request(query, variables);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const transient = /throttled|\b(429|500|502|503|504)\b/i.test(message);
        if (!transient || attempt >= RETRIES) throw err;
        await sleep(1000 * 2 ** attempt);
      }
    }
  }) as Request;
}

const PRODUCTS_QUERY = `
  query oldFieldProducts($after: String) {
    products(first: 50, after: $after) {
      nodes {
        id
        handle
        ${OLD_PRODUCT_KEYS.map(
          (k) => `${k}: metafield(namespace: "${PRODUCT_NAMESPACE}", key: "${k}") { id }`
        ).join("\n        ")}
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const PHOTOS_QUERY = `
  query oldFieldPhotos($after: String) {
    metaobjects(type: "photo", first: 100, after: $after) {
      nodes { id handle fields { key value } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const DEFINITIONS_QUERY = `
  query oldFieldDefinitions {
    metafieldDefinitions(ownerType: PRODUCT, namespace: "${PRODUCT_NAMESPACE}", first: 250) {
      nodes { id key }
    }
    metaobjectDefinitionByType(type: "photo") {
      id
      fieldDefinitions { key }
    }
  }
`;

const DELETE_METAFIELDS = `
  mutation deleteOldMetafields($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      deletedMetafields { key }
      userErrors { field message }
    }
  }
`;

const DELETE_METAFIELD_DEFINITION = `
  mutation deleteOldMetafieldDefinition($id: ID!) {
    metafieldDefinitionDelete(id: $id, deleteAllAssociatedMetafields: true) {
      deletedDefinitionId
      userErrors { field message }
    }
  }
`;

const REMOVE_PHOTO_FIELDS = `
  mutation removeOldPhotoFields($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
    metaobjectDefinitionUpdate(id: $id, definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message }
    }
  }
`;

async function paginate<T>(
  request: Request,
  query: string,
  pick: (data: any) => Page<T>
): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (;;) {
    const page: Page<T> = pick(await request(query, { after }));
    out.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return out;
    after = page.pageInfo.endCursor;
  }
}

export async function fetchState(request: Request): Promise<FetchedState> {
  const products = await paginate<Record<string, any>>(
    request,
    PRODUCTS_QUERY,
    (d) => d.products
  );
  const photos = await paginate<{
    id: string;
    handle: string;
    fields: { key: string; value: string | null }[];
  }>(request, PHOTOS_QUERY, (d) => d.metaobjects);
  const defs = await request<{
    metafieldDefinitions: { nodes: { id: string; key: string }[] };
    metaobjectDefinitionByType: { id: string; fieldDefinitions: { key: string }[] } | null;
  }>(DEFINITIONS_QUERY);

  return {
    products: products.map((p) => ({
      id: p.id,
      handle: p.handle,
      presentKeys: OLD_PRODUCT_KEYS.filter((k) => p[k]),
    })),
    photos,
    metafieldDefinitions: defs.metafieldDefinitions.nodes,
    photoDefinition: defs.metaobjectDefinitionByType
      ? {
          id: defs.metaobjectDefinitionByType.id,
          fieldKeys: defs.metaobjectDefinitionByType.fieldDefinitions.map((f) => f.key),
        }
      : null,
  };
}

export async function applyPlan(
  plan: DeletionPlan,
  request: Request,
  log: (line: string) => void
): Promise<void> {
  // Values first, then definitions, so a failed run can simply be repeated.
  const batches = chunk(plan.metafieldDeletes, METAFIELDS_DELETE_BATCH);
  for (const [i, batch] of batches.entries()) {
    const { metafieldsDelete } = await request<{
      metafieldsDelete: { userErrors: { field?: string[] | null; message: string }[] };
    }>(DELETE_METAFIELDS, {
      metafields: batch.map(({ ownerId, namespace, key }) => ({ ownerId, namespace, key })),
    });
    assertNoUserErrors(metafieldsDelete, "metafieldsDelete");
    log(`deleted metafield values: batch ${i + 1}/${batches.length}`);
  }
  for (const def of plan.metafieldDefinitionDeletes) {
    const { metafieldDefinitionDelete } = await request<{
      metafieldDefinitionDelete: { userErrors: { field?: string[] | null; message: string }[] };
    }>(DELETE_METAFIELD_DEFINITION, { id: def.id });
    assertNoUserErrors(metafieldDefinitionDelete, `Delete definition ${def.key}`);
    log(`deleted definition ${PRODUCT_NAMESPACE}.${def.key}`);
  }
  if (plan.photoDefinitionId && plan.photoFieldKeysToRemove.length > 0) {
    const { metaobjectDefinitionUpdate } = await request<{
      metaobjectDefinitionUpdate: { userErrors: { field?: string[] | null; message: string }[] };
    }>(REMOVE_PHOTO_FIELDS, {
      id: plan.photoDefinitionId,
      definition: {
        fieldDefinitions: plan.photoFieldKeysToRemove.map((key) => ({ delete: { key } })),
      },
    });
    assertNoUserErrors(metaobjectDefinitionUpdate, "Remove photo fields");
    log(`removed photo fields: ${plan.photoFieldKeysToRemove.join(", ")}`);
  }
}

/** Read-only unless `args` contains --apply. Throws on any problem. */
export async function runOldFields(
  args: string[],
  rawRequest: Request,
  log: (line: string) => void = console.log
): Promise<void> {
  const unknown = args.filter((a) => a !== "--apply");
  if (unknown.length > 0) throw new Error(`Unknown argument(s): ${unknown.join(" ")}`);
  const apply = args.includes("--apply");
  const request = withRetry(rawRequest);

  const state = await fetchState(request);
  log(`Fetched ${state.products.length} products and ${state.photos.length} photos.`);
  const plan = planDeletions(state);

  if (plan.photosMissingImage.length > 0) {
    throw new Error(
      `${plan.photosMissingImage.length} photo(s) have no image file: ${plan.photosMissingImage.join(", ")}. Nothing was changed.`
    );
  }
  log(`All ${state.photos.length} photos have their image file set.`);

  for (const line of formatPlan(plan)) log(line);
  if (isEmptyPlan(plan)) return;

  if (!apply) {
    log("\nDry run: nothing was changed. Re-run with --apply to delete.");
    return;
  }
  log("\nApplying...");
  await applyPlan(plan, request, log);
  log("Done.");
}
