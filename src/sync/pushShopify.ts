// Every Shopify query and mutation that push makes.
import { GEAR_TYPES } from "../../schema/definitions";
import { assertNoUserErrors, type adminRequest } from "../lib/admin";
import * as gearMapper from "../mappers/gear";
import * as journalMapper from "../mappers/journalEntry";
import * as photoMapper from "../mappers/photo";
import * as plantMapper from "../mappers/plant";
import * as postMapper from "../mappers/post";
import { metaobjectInput, type Canonical, type MetaobjectNode } from "../mappers/shared";

export type Request = typeof adminRequest;

export type RemoteEntity = { gid: string; canonical: Canonical };

/** Metaobject types in the order push applies them; products go before posts. */
export const APPLY_ORDER: readonly string[] = [
  "photo",
  ...GEAR_TYPES,
  "plant_journal_entry",
  "product",
  "post",
];

type MetaobjectMapper = {
  FRAGMENT: string;
  remoteToCanonical: (node: MetaobjectNode) => Canonical;
};

function metaobjectMapper(type: string): MetaobjectMapper {
  if (type === "photo") return photoMapper;
  if (type === "plant_journal_entry") return journalMapper;
  if (type === "post") return postMapper;
  return gearMapper;
}

function fragmentName(fragment: string): string {
  return fragment.split(" ")[1];
}

// 50 products with 10 metafields each stays under the single-query cost limit.
const PRODUCT_BATCH = 50;

type MetaobjectWithId = MetaobjectNode & { id: string };
type ProductWithId = plantMapper.ProductNode & { id: string };

function metaobjectEntity(node: MetaobjectWithId): RemoteEntity {
  return {
    gid: node.id,
    canonical: metaobjectMapper(node.type).remoteToCanonical(node),
  };
}

async function readMetaobjects(request: Request, type: string) {
  const { FRAGMENT } = metaobjectMapper(type);
  const query = `query pushMetaobjects($type: String!, $after: String) {
    metaobjects(type: $type, first: 250, after: $after) {
      nodes { id ...${fragmentName(FRAGMENT)} }
      pageInfo { hasNextPage endCursor }
    }
  }
  ${FRAGMENT}`;
  const nodes: MetaobjectWithId[] = [];
  let after: string | null = null;
  do {
    const data: {
      metaobjects: {
        nodes: MetaobjectWithId[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await request(query, { type, after });
    nodes.push(...data.metaobjects.nodes);
    const { hasNextPage, endCursor } = data.metaobjects.pageInfo;
    after = hasNextPage ? endCursor : null;
  } while (after);
  return nodes.map(metaobjectEntity);
}

async function readProducts(request: Request, handles: string[]) {
  const query = `query pushProducts($query: String!) {
    products(first: ${PRODUCT_BATCH}, query: $query) {
      nodes { id ...PlantMapperFields }
    }
  }
  ${plantMapper.FRAGMENT}`;
  const found: RemoteEntity[] = [];
  for (let i = 0; i < handles.length; i += PRODUCT_BATCH) {
    const batch = handles.slice(i, i + PRODUCT_BATCH);
    const data = await request<{ products: { nodes: ProductWithId[] } }>(query, {
      query: batch.map((h) => `handle:${h}`).join(" OR "),
    });
    for (const node of data.products.nodes) {
      // Search can match more loosely than we asked; keep exact handles only.
      if (!batch.includes(node.handle)) continue;
      found.push({ gid: node.id, canonical: plantMapper.remoteToCanonical(node) });
    }
  }
  return found;
}

/** Every managed metaobject, plus the named products, keyed "<type>:<handle>". */
export async function readRemote(
  request: Request,
  productHandles: string[],
): Promise<Map<string, RemoteEntity>> {
  const entities: RemoteEntity[] = [];
  for (const type of APPLY_ORDER) {
    if (type !== "product") entities.push(...(await readMetaobjects(request, type)));
  }
  entities.push(...(await readProducts(request, [...new Set(productHandles)].sort())));
  return new Map(
    entities.map((e) => [`${e.canonical.type}:${e.canonical.handle}`, e]),
  );
}

export async function readOne(
  request: Request,
  type: string,
  gid: string,
): Promise<RemoteEntity> {
  if (type === "product") {
    const { product } = await request<{ product: ProductWithId | null }>(
      `query pushReadProduct($id: ID!) {
        product(id: $id) { id ...PlantMapperFields }
      }
      ${plantMapper.FRAGMENT}`,
      { id: gid },
    );
    if (!product) throw new Error(`Read back failed: ${gid} not found`);
    return { gid, canonical: plantMapper.remoteToCanonical(product) };
  }
  const { FRAGMENT } = metaobjectMapper(type);
  const { metaobject } = await request<{ metaobject: MetaobjectWithId | null }>(
    `query pushReadMetaobject($id: ID!) {
      metaobject(id: $id) { id ...${fragmentName(FRAGMENT)} }
    }
    ${FRAGMENT}`,
    { id: gid },
  );
  if (!metaobject) throw new Error(`Read back failed: ${gid} not found`);
  return metaobjectEntity(metaobject);
}

/**
 * Upserts a metaobject and returns its GID. `clear` keys are sent empty, because
 * an omitted field keeps its old value.
 */
export async function upsertMetaobject(
  request: Request,
  canonical: Canonical,
  clear: string[],
): Promise<string> {
  const input = metaobjectInput(canonical);
  input.metaobject.fields.push(...clear.map((key) => ({ key, value: "" })));
  const { metaobjectUpsert } = await request<{
    metaobjectUpsert: {
      metaobject: { id: string } | null;
      userErrors: { field: string[] | null; message: string }[];
    };
  }>(
    `mutation pushUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
      metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
        metaobject { id }
        userErrors { field message }
      }
    }`,
    input,
  );
  const label = `metaobjectUpsert ${canonical.type}:${canonical.handle}`;
  assertNoUserErrors(metaobjectUpsert, label);
  if (!metaobjectUpsert.metaobject) throw new Error(`${label} returned nothing`);
  return metaobjectUpsert.metaobject.id;
}

/**
 * Updates a product. Removed metafields are deleted (an empty value is not
 * valid for a metafield); a removed description is sent as "".
 */
export async function updateProduct(
  request: Request,
  canonical: Canonical,
  gid: string,
  clear: string[],
): Promise<void> {
  const input = plantMapper.toInput(canonical, gid);
  if (clear.includes("descriptionHtml")) input.product.descriptionHtml = "";
  const label = `productUpdate ${canonical.handle}`;
  const { productUpdate } = await request<{
    productUpdate: { userErrors: { field: string[] | null; message: string }[] };
  }>(
    `mutation pushProductUpdate($product: ProductUpdateInput!) {
      productUpdate(product: $product) {
        product { id }
        userErrors { field message }
      }
    }`,
    input,
  );
  assertNoUserErrors(productUpdate, label);

  const metafields = clear
    .filter((key) => key in plantMapper.METAFIELD_TYPES)
    .map((key) => {
      const dot = key.indexOf(".");
      return { ownerId: gid, namespace: key.slice(0, dot), key: key.slice(dot + 1) };
    });
  if (metafields.length === 0) return;
  const { metafieldsDelete } = await request<{
    metafieldsDelete: { userErrors: { field: string[] | null; message: string }[] };
  }>(
    `mutation pushMetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) {
        deletedMetafields { key }
        userErrors { field message }
      }
    }`,
    { metafields },
  );
  assertNoUserErrors(metafieldsDelete, `metafieldsDelete ${canonical.handle}`);
}

export async function deleteMetaobject(request: Request, gid: string): Promise<void> {
  const { metaobjectDelete } = await request<{
    metaobjectDelete: { userErrors: { field: string[] | null; message: string }[] };
  }>(
    `mutation pushDelete($id: ID!) {
      metaobjectDelete(id: $id) {
        deletedId
        userErrors { field message }
      }
    }`,
    { id: gid },
  );
  assertNoUserErrors(metaobjectDelete, `metaobjectDelete ${gid}`);
}
