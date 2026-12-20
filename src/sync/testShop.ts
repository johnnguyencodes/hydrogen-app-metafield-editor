// Test support: a fake store for the push and pull tests.
import type { Request } from "./pushShopify";

type Meta = {
  id: string;
  type: string;
  handle: string;
  fields: Map<string, string>;
  /** Set once a push writes a status; only posts are publishable. */
  status?: string;
};
type Product = {
  id: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  status: string;
  metafields: Map<string, string>;
};

/** An in-memory store behind the same request() signature as adminRequest. */
export function fakeShopify() {
  const metaobjects: Meta[] = [];
  const products: Product[] = [];
  const mutations: { name: string; variables: any }[] = [];
  let nextId = 1;
  let failOn = 0;
  let fileStatus: string | null = "READY"; // null: the file is gone
  const files = new Map<string, string>(); // file GID -> alt

  const metaNode = (m: Meta) => ({
    id: m.id,
    type: m.type,
    handle: m.handle,
    fields: [...m.fields].map(([key, value]) => ({ key, value })),
    capabilities: { publishable: m.status ? { status: m.status } : null },
  });
  const productNode = ({ metafields, ...p }: Product) => ({
    ...p,
    metafields: {
      nodes: [...metafields].map(([k, value]) => {
        const [namespace, key] = k.split(".");
        return { namespace, key, value };
      }),
    },
  });

  const request = (async (query: string, variables: any = {}) => {
    const [, kind, name] = /^\s*(query|mutation)\s+(\w+)/.exec(query)!;
    if (kind === "mutation") {
      mutations.push({ name, variables });
      if (mutations.length === failOn) throw new Error("boom");
    }
    switch (name) {
      case "pushMetaobjects":
        return {
          metaobjects: {
            nodes: metaobjects
              .filter((m) => m.type === variables.type)
              .map(metaNode),
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        };
      case "pushProducts":
        return { products: { nodes: products.map(productNode) } };
      case "pushReadMetaobject":
        return {
          metaobject: metaNode(metaobjects.find((m) => m.id === variables.id)!),
        };
      case "pushReadProduct":
        return {
          product: productNode(products.find((p) => p.id === variables.id)!),
        };
      case "pushUpsert": {
        const { type, handle } = variables.handle;
        let meta = metaobjects.find(
          (m) => m.type === type && m.handle === handle,
        );
        if (!meta) {
          meta = { id: `gid://m/${nextId++}`, type, handle, fields: new Map() };
          metaobjects.push(meta);
        }
        const status = variables.metaobject.capabilities?.publishable?.status;
        if (status) meta.status = status;
        for (const { key, value } of variables.metaobject.fields) {
          if (value === "") meta.fields.delete(key);
          else meta.fields.set(key, value);
        }
        return {
          metaobjectUpsert: { metaobject: { id: meta.id }, userErrors: [] },
        };
      }
      case "pushProductUpdate": {
        const { id, metafields, ...rest } = variables.product;
        const product = products.find((p) => p.id === id)!;
        Object.assign(product, rest);
        for (const m of metafields) {
          product.metafields.set(`${m.namespace}.${m.key}`, m.value);
        }
        return { productUpdate: { userErrors: [] } };
      }
      case "pushMetafieldsDelete":
        for (const m of variables.metafields) {
          products
            .find((p) => p.id === m.ownerId)!
            .metafields.delete(`${m.namespace}.${m.key}`);
        }
        return { metafieldsDelete: { userErrors: [] } };
      case "pushDelete":
        metaobjects.splice(
          metaobjects.findIndex((m) => m.id === variables.id),
          1,
        );
        return { metaobjectDelete: { userErrors: [] } };
      case "pushStagedUpload": {
        const [{ filename }] = variables.input;
        return {
          stagedUploadsCreate: {
            stagedTargets: [
              {
                url: `https://upload.test/${filename}`,
                resourceUrl: `https://upload.test/${filename}`,
                parameters: [],
              },
            ],
            userErrors: [],
          },
        };
      }
      case "pushFileCreate": {
        const id = `gid://file/${nextId++}`;
        files.set(id, variables.files[0].alt);
        return { fileCreate: { files: [{ id }], userErrors: [] } };
      }
      case "pushFileNode":
        if (fileStatus === null) return { node: null };
        return {
          node: {
            fileStatus,
            fileErrors: [],
            image: { url: "https://cdn.test/x.webp", width: 10, height: 20 },
          },
        };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as Request;

  return {
    request,
    metaobjects,
    products,
    mutations,
    files,
    setFileStatus: (status: string | null) => (fileStatus = status),
    failOnMutation: (n: number) => (failOn = n),
    addProduct(handle: string) {
      products.push({
        id: `gid://p/${handle}`,
        handle,
        title: "Old",
        descriptionHtml: "",
        status: "ACTIVE",
        metafields: new Map(),
      });
    },
  };
}
