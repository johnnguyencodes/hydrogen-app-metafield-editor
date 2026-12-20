import {
  DEPRECATED_PRODUCT_KEYS,
  KEPT_PRODUCT_KEYS,
  METAOBJECT_DEFINITIONS,
  PRODUCT_METAFIELDS,
  PRODUCT_NAMESPACE,
  type FieldDef,
  type MetaobjectDef,
  type ProductMetafieldDef,
} from "../../schema/definitions";

type Validation = { name: string; value: string };

export type LiveField = {
  key: string;
  required: boolean;
  type: { name: string };
  validations: Validation[];
};

export type LiveMetaobjectDefinition = {
  id: string;
  type: string;
  displayNameKey: string | null;
  access: { storefront: string | null };
  capabilities?: { publishable?: { enabled: boolean } | null };
  fieldDefinitions: LiveField[];
};

export type LiveMetafieldDefinition = {
  namespace: string;
  key: string;
  type: { name: string };
  access: { storefront: string | null };
  validations: Validation[];
};

export type LiveSchema = {
  metaobjects: LiveMetaobjectDefinition[];
  productMetafields: LiveMetafieldDefinition[];
};

export type Schema = {
  metaobjects: MetaobjectDef[];
  productMetafields: ProductMetafieldDef[];
};

export const FILE_SCHEMA: Schema = {
  metaobjects: METAOBJECT_DEFINITIONS,
  productMetafields: PRODUCT_METAFIELDS,
};

export type FieldUpdate = {
  field: FieldDef;
  /** live validations the file does not declare, sent back unchanged */
  keep: Validation[];
  diffs: string[];
};

export type Operation =
  | { kind: "create-metaobject"; def: MetaobjectDef; fields: FieldDef[] }
  | {
      kind: "update-metaobject";
      type: string;
      displayNameKey?: string;
      storefront?: "PUBLIC_READ";
      publishable?: boolean;
      addFields: FieldDef[];
      updateFields: FieldUpdate[];
      diffs: string[];
    }
  | { kind: "create-metafield"; def: ProductMetafieldDef }
  | {
      kind: "update-metafield";
      def: ProductMetafieldDef;
      keep: Validation[];
      diffs: string[];
    };

export type Plan = {
  operations: Operation[];
  /** differences the API cannot update in place; they block --apply */
  conflicts: string[];
  /** live things not in the file; never touched */
  notes: string[];
};

/** Validations a field declares. Reference targets resolve through `ids`. */
export function desiredValidations(
  field: FieldDef,
  ids: Map<string, string>
): Validation[] {
  const out: Validation[] = [];
  if (field.choices) {
    out.push({ name: "choices", value: JSON.stringify(field.choices) });
  }
  if (field.fileTypes) {
    out.push({
      name: "file_type_options",
      value: JSON.stringify(field.fileTypes),
    });
  }
  if (field.ref) {
    const id = ids.get(field.ref);
    if (!id) throw new Error(`No definition id for type "${field.ref}"`);
    out.push({ name: "metaobject_definition_id", value: id });
  }
  return out;
}

function normalize(value: string): string {
  try {
    const parsed: unknown = JSON.parse(value);
    return JSON.stringify(Array.isArray(parsed) ? [...parsed].sort() : parsed);
  } catch {
    return value;
  }
}

function diffValidations(
  field: FieldDef,
  live: Validation[],
  ids: Map<string, string>
): { diffs: string[]; keep: Validation[] } {
  // A target that does not exist yet cannot match any live value.
  const targetIds = new Map(ids);
  if (field.ref && !targetIds.has(field.ref)) {
    targetIds.set(field.ref, `<new ${field.ref}>`);
  }
  const desired = desiredValidations(field, targetIds);
  const diffs: string[] = [];
  for (const want of desired) {
    const have = live.find((v) => v.name === want.name);
    if (!have || normalize(have.value) !== normalize(want.value)) {
      diffs.push(
        `${field.key}.${want.name}: ${have?.value ?? "(none)"} -> ${want.value}`
      );
    }
  }
  const keep = live.filter((v) => !desired.some((d) => d.name === v.name));
  return { diffs, keep };
}

export function buildPlan(
  live: LiveSchema,
  schema: Schema = FILE_SCHEMA
): Plan {
  const creates: Operation[] = [];
  const updates: Operation[] = [];
  const conflicts: string[] = [];
  const notes: string[] = [];

  const ids = new Map(live.metaobjects.map((d) => [d.type, d.id]));
  // Types that will exist by the time each create runs, in file order.
  const available = new Set(ids.keys());

  for (const def of schema.metaobjects) {
    const liveDef = live.metaobjects.find((d) => d.type === def.type);
    if (liveDef) continue;
    const ready = def.fields.filter((f) => !f.ref || available.has(f.ref));
    creates.push({ kind: "create-metaobject", def, fields: ready });
    available.add(def.type);
  }

  for (const def of schema.metaobjects) {
    const liveDef = live.metaobjects.find((d) => d.type === def.type);
    if (!liveDef) {
      // Fields whose target is created later get added in a second pass.
      const created = creates.find(
        (op) => op.kind === "create-metaobject" && op.def.type === def.type
      ) as Extract<Operation, { kind: "create-metaobject" }>;
      const deferred = def.fields.filter((f) => !created.fields.includes(f));
      if (deferred.length > 0) {
        updates.push({
          kind: "update-metaobject",
          type: def.type,
          addFields: deferred,
          updateFields: [],
          diffs: deferred.map((f) => `add field ${describeField(f)}`),
        });
      }
      continue;
    }

    const diffs: string[] = [];
    const addFields: FieldDef[] = [];
    const updateFields: FieldUpdate[] = [];

    for (const field of def.fields) {
      const have = liveDef.fieldDefinitions.find((f) => f.key === field.key);
      if (!have) {
        addFields.push(field);
        diffs.push(`add field ${describeField(field)}`);
        continue;
      }
      if (have.type.name !== field.type) {
        conflicts.push(
          `${def.type}.${field.key}: live type ${have.type.name}, file says ${field.type}`
        );
        continue;
      }
      const result = diffValidations(field, have.validations, ids);
      const fieldDiffs = result.diffs;
      if (have.required !== (field.required ?? false)) {
        fieldDiffs.push(
          `${field.key}.required: ${have.required} -> ${field.required ?? false}`
        );
      }
      if (fieldDiffs.length > 0) {
        updateFields.push({ field, keep: result.keep, diffs: fieldDiffs });
        diffs.push(...fieldDiffs);
      }
    }

    for (const have of liveDef.fieldDefinitions) {
      if (!def.fields.some((f) => f.key === have.key)) {
        notes.push(`${def.type}.${have.key}: unmanaged, left alone`);
      }
    }

    let displayNameKey: string | undefined;
    if (liveDef.displayNameKey !== def.displayNameKey) {
      displayNameKey = def.displayNameKey;
      diffs.push(
        `displayNameKey: ${liveDef.displayNameKey ?? "(none)"} -> ${displayNameKey}`
      );
    }
    let storefront: "PUBLIC_READ" | undefined;
    if (liveDef.access.storefront !== def.storefront) {
      storefront = def.storefront;
      diffs.push(
        `access.storefront: ${liveDef.access.storefront ?? "(none)"} -> ${storefront}`
      );
    }

    let publishable: boolean | undefined;
    const livePublishable = liveDef.capabilities?.publishable?.enabled ?? false;
    if (def.publishable && !livePublishable) {
      publishable = true;
      diffs.push("capabilities.publishable: disabled -> enabled");
    } else if (!def.publishable && livePublishable) {
      notes.push(`${def.type}: publishable is on in Shopify, left alone`);
    }

    if (diffs.length > 0) {
      updates.push({
        kind: "update-metaobject",
        type: def.type,
        displayNameKey,
        storefront,
        publishable,
        addFields,
        updateFields,
        diffs,
      });
    }
  }

  for (const def of schema.productMetafields) {
    const id = `product ${def.namespace}.${def.key}`;
    const have = live.productMetafields.find(
      (m) => m.namespace === def.namespace && m.key === def.key
    );
    if (!have) {
      updates.push({ kind: "create-metafield", def });
      continue;
    }
    if (have.type.name !== def.type) {
      conflicts.push(
        `${id}: live type ${have.type.name}, file says ${def.type}`
      );
      continue;
    }
    const { diffs, keep } = diffValidations(def, have.validations, ids);
    if (have.access.storefront !== def.storefront) {
      diffs.push(
        `access.storefront: ${have.access.storefront ?? "(none)"} -> ${def.storefront}`
      );
    }
    if (diffs.length > 0) {
      updates.push({ kind: "update-metafield", def, keep, diffs });
    }
  }

  for (const have of live.productMetafields) {
    if (
      have.namespace !== PRODUCT_NAMESPACE ||
      schema.productMetafields.some((d) => d.key === have.key)
    ) {
      continue;
    }
    const reason = KEPT_PRODUCT_KEYS.includes(have.key)
      ? "kept, not managed here"
      : DEPRECATED_PRODUCT_KEYS.includes(have.key)
        ? "deprecated (delete in P6), left alone"
        : "unmanaged, left alone";
    notes.push(`product ${have.namespace}.${have.key}: ${reason}`);
  }

  return { operations: [...creates, ...updates], conflicts, notes };
}

function describeField(field: FieldDef): string {
  const extras = [
    field.required ? "required" : "",
    field.ref ? `-> ${field.ref}` : "",
    field.choices ? `choices ${field.choices.join("|")}` : "",
    field.fileTypes ? `files ${field.fileTypes.join("|")}` : "",
  ].filter(Boolean);
  return `${field.key} (${[field.type, ...extras].join(", ")})`;
}

export function formatPlan(plan: Plan): string {
  const lines: string[] = [];
  let creates = 0;
  let updates = 0;
  for (const op of plan.operations) {
    switch (op.kind) {
      case "create-metaobject":
        creates++;
        lines.push(
          `CREATE metaobject ${op.def.type} (displayNameKey ${op.def.displayNameKey}, storefront ${op.def.storefront}${op.def.publishable ? ", publishable" : ""})`,
          ...op.fields.map((f) => `    + ${describeField(f)}`)
        );
        break;
      case "update-metaobject":
        updates++;
        lines.push(
          `UPDATE metaobject ${op.type}`,
          ...op.diffs.map((d) => `    ~ ${d}`)
        );
        break;
      case "create-metafield":
        creates++;
        lines.push(
          `CREATE product metafield ${op.def.namespace}.${describeField(op.def)}, storefront ${op.def.storefront}`
        );
        break;
      case "update-metafield":
        updates++;
        lines.push(
          `UPDATE product metafield ${op.def.namespace}.${op.def.key}`,
          ...op.diffs.map((d) => `    ~ ${d}`)
        );
        break;
    }
  }
  if (plan.conflicts.length > 0) {
    lines.push("", "CONFLICTS (cannot be changed in place; --apply refuses):");
    lines.push(...plan.conflicts.map((c) => `    ! ${c}`));
  }
  if (plan.notes.length > 0) {
    lines.push("", "Left alone:", ...plan.notes.map((n) => `    ${n}`));
  }
  lines.push("", `Plan: ${creates} to create, ${updates} to update, 0 deletes.`);
  return lines.join("\n");
}
