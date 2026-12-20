import type { Plant } from "../content/plants";
import {
  compactFields,
  jsonList,
  normalizeJson,
  requireGid,
  stableJson,
} from "./shared";
import type { Canonical, GidLookup } from "./shared";

export const METAFIELD_TYPES = {
  "plant.watering-frequency": "single_line_text_field",
  "plant.llifle-database-link": "single_line_text_field",
  "plant.acquisition": "json",
  "plant.measurement": "json",
  "plant.journal_entries": "list.metaobject_reference",
  "plant.carousel": "list.metaobject_reference",
  "seo.meta-description": "single_line_text_field",
} as const;

export const MANAGED: readonly string[] = [
  "title",
  "descriptionHtml",
  "status",
  ...Object.keys(METAFIELD_TYPES),
];

// json and list.* metafields, re-serialised on the way back from remote.
const JSON_KEYS: readonly string[] = Object.keys(METAFIELD_TYPES).filter(
  (key) =>
    METAFIELD_TYPES[key as keyof typeof METAFIELD_TYPES] !==
    "single_line_text_field",
);

const STATUSES = ["ACTIVE", "DRAFT", "ARCHIVED"];

export function toCanonical(plant: Plant, lookup: GidLookup): Canonical {
  const status = plant.status?.trim().toUpperCase();
  if (status && !STATUSES.includes(status)) {
    throw new Error(`${plant.handle}: status: must be active, draft or archived`);
  }
  const a = plant.acquisition;
  // Live storefront shape: all five keys always present.
  const acquisitionJson =
    a && Object.values(a).some((v) => v !== undefined && v.trim() !== "")
      ? stableJson({
          method: a.method ?? "",
          pText: a.note ?? "",
          aText: a.store ?? "",
          aHref: a.url ?? "",
          date: a.date ?? "",
        })
      : undefined;
  return {
    type: "product",
    handle: plant.handle,
    fields: compactFields({
      title: plant.title,
      descriptionHtml: plant.bodyHtml,
      status,
      "seo.meta-description": plant.seo_description,
      "plant.watering-frequency": plant.watering,
      "plant.llifle-database-link": plant.llifle,
      "plant.acquisition": acquisitionJson,
      "plant.measurement": jsonList(plant.measurements),
      // plant.journal is already newest first; keep the order.
      "plant.journal_entries": jsonList(
        plant.journal.map((e) =>
          requireGid(lookup, "plant_journal_entry", e.handle, plant.handle, "journal_entries"),
        ),
      ),
      "plant.carousel": jsonList(
        plant.carousel.map((h) => requireGid(lookup, "photo", h, plant.handle, "carousel")),
      ),
    }),
  };
}

export type ProductUpdateInput = {
  product: {
    id: string;
    title?: string;
    descriptionHtml?: string;
    status?: string;
    metafields: { namespace: string; key: string; type: string; value: string }[];
  };
};

export function toInput(canonical: Canonical, productId: string): ProductUpdateInput {
  const { fields } = canonical;
  const product: ProductUpdateInput["product"] = {
    id: productId,
    metafields: Object.entries(METAFIELD_TYPES)
      .filter(([key]) => fields[key] !== undefined)
      .map(([key, type]) => {
        const dot = key.indexOf(".");
        return {
          namespace: key.slice(0, dot),
          key: key.slice(dot + 1),
          type,
          value: fields[key],
        };
      }),
  };
  if (fields.title !== undefined) product.title = fields.title;
  if (fields.descriptionHtml !== undefined) product.descriptionHtml = fields.descriptionHtml;
  if (fields.status !== undefined) product.status = fields.status;
  return { product };
}

export const FRAGMENT = `fragment PlantMapperFields on Product {
  handle
  title
  descriptionHtml
  status
  metafields(first: 10, keys: ${JSON.stringify(Object.keys(METAFIELD_TYPES))}) {
    nodes { namespace key value }
  }
}`;

export type ProductNode = {
  handle: string;
  title: string;
  descriptionHtml: string;
  status: string;
  metafields: { nodes: { namespace: string; key: string; value: string }[] };
};

export function remoteToCanonical(node: ProductNode): Canonical {
  // Filtering by `keys:` makes Shopify return key as "namespace.key".
  const remote = new Map(
    node.metafields.nodes.map((mf) => [
      mf.key.startsWith(`${mf.namespace}.`) ? mf.key : `${mf.namespace}.${mf.key}`,
      mf.value,
    ]),
  );
  return {
    type: "product",
    handle: node.handle,
    fields: compactFields({
      title: node.title,
      descriptionHtml: node.descriptionHtml,
      status: node.status,
      ...Object.fromEntries(
        Object.keys(METAFIELD_TYPES).map((key) => [
          key,
          JSON_KEYS.includes(key) ? normalizeJson(remote.get(key)) : remote.get(key),
        ]),
      ),
    }),
  };
}