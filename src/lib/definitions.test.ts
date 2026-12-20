import { describe, expect, it, vi } from "vitest";
import {
  LEGACY_MASONRY_PRESETS,
  MASONRY_PRESETS,
  METAOBJECT_DEFINITIONS,
  PRODUCT_METAFIELDS,
} from "../../schema/definitions";
import {
  buildPlan,
  desiredValidations,
  type LiveSchema,
} from "./definitionsPlan";
import { runDefinitions } from "./runDefinitions";

const ids = new Map(
  METAOBJECT_DEFINITIONS.map((d) => [d.type, `gid://${d.type}`])
);

/** A live store that matches the file exactly. */
function matchingLive(): LiveSchema {
  return {
    metaobjects: METAOBJECT_DEFINITIONS.map((d) => ({
      id: ids.get(d.type)!,
      type: d.type,
      displayNameKey: d.displayNameKey,
      access: { storefront: d.storefront },
      capabilities: { publishable: { enabled: d.publishable ?? false } },
      fieldDefinitions: d.fields.map((f) => ({
        key: f.key,
        required: f.required ?? false,
        type: { name: f.type },
        validations: desiredValidations(f, ids),
      })),
    })),
    productMetafields: PRODUCT_METAFIELDS.map((m) => ({
      namespace: m.namespace,
      key: m.key,
      type: { name: m.type },
      access: { storefront: m.storefront },
      validations: desiredValidations(m, ids),
    })),
  };
}

const liveDef = (live: LiveSchema, type: string) =>
  live.metaobjects.find((d) => d.type === type)!;

describe("buildPlan", () => {
  it("plans nothing for an exact match", () => {
    expect(buildPlan(matchingLive())).toEqual({
      operations: [],
      conflicts: [],
      notes: [],
    });
  });

  it("creates a missing type", () => {
    const live = matchingLive();
    live.metaobjects = live.metaobjects.filter((d) => d.type !== "post");
    const { operations } = buildPlan(live);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      kind: "create-metaobject",
      def: { type: "post" },
    });
  });

  it("plans enabling publishable on the post definition", () => {
    const live = matchingLive();
    liveDef(live, "post").capabilities = { publishable: { enabled: false } };
    const { operations } = buildPlan(live);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      kind: "update-metaobject",
      type: "post",
      publishable: true,
    });
  });

  it("updates a type with a missing field", () => {
    const live = matchingLive();
    const lens = liveDef(live, "lens");
    lens.fieldDefinitions = lens.fieldDefinitions.filter(
      (f) => f.key !== "summary"
    );
    expect(buildPlan(live).operations).toMatchObject([
      {
        kind: "update-metaobject",
        type: "lens",
        addFields: [{ key: "summary" }],
        updateFields: [],
      },
    ]);
  });

  it("never deletes: extra live fields are only noted", () => {
    const live = matchingLive();
    liveDef(live, "lens").fieldDefinitions.push({
      key: "extra",
      required: false,
      type: { name: "single_line_text_field" },
      validations: [],
    });
    live.productMetafields.push({
      namespace: "plant",
      key: "images",
      type: { name: "json" },
      access: { storefront: "NONE" },
      validations: [],
    });
    const plan = buildPlan(live);
    expect(plan.operations).toEqual([]);
    expect(plan.notes).toEqual([
      "lens.extra: unmanaged, left alone",
      "product plant.images: deprecated (delete in P6), left alone",
    ]);
  });

  it("diffs changed settings and keeps undeclared validations", () => {
    const live = matchingLive();
    const kind = liveDef(live, "photo").fieldDefinitions.find(
      (f) => f.key === "kind"
    )!;
    kind.validations = [{ name: "max", value: "20" }];
    expect(buildPlan(live).operations).toMatchObject([
      {
        type: "photo",
        updateFields: [
          {
            field: { key: "kind" },
            keep: [{ name: "max", value: "20" }],
          },
        ],
      },
    ]);
  });

  it("reports a type change as a conflict, not an operation", () => {
    const live = matchingLive();
    liveDef(live, "photo").fieldDefinitions[0].type.name = "url";
    const plan = buildPlan(live);
    expect(plan.operations).toEqual([]);
    expect(plan.conflicts).toHaveLength(1);
  });

  it("on an empty store, only references types that already exist", () => {
    const { operations } = buildPlan({
      metaobjects: [],
      productMetafields: [],
    });
    const known = new Set<string>();
    for (const op of operations) {
      if (op.kind === "create-metaobject") {
        for (const f of op.fields) {
          if (f.ref) expect(known).toContain(f.ref);
        }
        known.add(op.def.type);
      }
    }
    expect(known.size).toBe(METAOBJECT_DEFINITIONS.length);
  });
});

function fakeRequest(userErrors: { message: string }[] = []) {
  return vi.fn(async (query: string, variables?: Record<string, unknown>) => {
    if (query.includes("metaobjectDefinitionByType")) {
      return { metaobjectDefinitionByType: null };
    }
    if (query.includes("metafieldDefinitions(")) {
      return { metafieldDefinitions: { nodes: [] } };
    }
    if (query.includes("metaobjects(")) {
      return { metaobjects: { nodes: [] } };
    }
    const definition = variables?.definition as { type?: string };
    return {
      metaobjectDefinitionCreate: {
        metaobjectDefinition: { id: `gid://${definition.type}` },
        userErrors,
      },
      metaobjectDefinitionUpdate: { userErrors: [] },
      metafieldDefinitionCreate: { userErrors: [] },
    };
  });
}

const mutations = (request: ReturnType<typeof fakeRequest>) =>
  request.mock.calls.filter(([q]) => q.trim().startsWith("mutation"));

describe("runDefinitions", () => {
  it("sends no mutation without --apply", async () => {
    const request = fakeRequest();
    await runDefinitions([], request as never, () => {});
    expect(mutations(request)).toEqual([]);
  });

  it("applies every operation with --apply", async () => {
    const request = fakeRequest();
    await runDefinitions(["--apply"], request as never, () => {});
    const { operations } = buildPlan({
      metaobjects: [],
      productMetafields: [],
    });
    expect(mutations(request)).toHaveLength(operations.length);
  });

  it("stops on the first userErrors", async () => {
    const request = fakeRequest([{ message: "nope" }]);
    await expect(
      runDefinitions(["--apply"], request as never, () => {})
    ).rejects.toThrow("nope");
    expect(mutations(request)).toHaveLength(1);
  });

  it("rejects unknown arguments", async () => {
    const request = fakeRequest();
    await expect(
      runDefinitions(["--aply"], request as never, () => {})
    ).rejects.toThrow("Unknown argument");
    expect(request).not.toHaveBeenCalled();
  });
});

describe("masonry presets", () => {
  it("maps every legacy code to a preset", () => {
    expect(Object.keys(LEGACY_MASONRY_PRESETS)).toHaveLength(13);
    for (const name of Object.values(LEGACY_MASONRY_PRESETS)) {
      expect(MASONRY_PRESETS).toHaveProperty(name);
    }
  });
});
