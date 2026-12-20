import {
  GEAR_TYPES,
  PRODUCT_NAMESPACE,
  type FieldDef,
} from "../../schema/definitions";
import { assertNoUserErrors, type adminRequest } from "./admin";
import {
  desiredValidations,
  FILE_SCHEMA,
  type FieldUpdate,
  type LiveMetafieldDefinition,
  type LiveMetaobjectDefinition,
  type LiveSchema,
  type Plan,
  type Schema,
} from "./definitionsPlan";

type Request = typeof adminRequest;

const METAOBJECT_DEFINITION_QUERY = `
  query definitionByType($type: String!) {
    metaobjectDefinitionByType(type: $type) {
      id
      type
      displayNameKey
      access { storefront }
      capabilities { publishable { enabled } }
      fieldDefinitions {
        key
        required
        type { name }
        validations { name value }
      }
    }
  }
`;

const PRODUCT_METAFIELDS_QUERY = `
  query productMetafieldDefinitions($namespace: String!) {
    metafieldDefinitions(ownerType: PRODUCT, namespace: $namespace, first: 250) {
      nodes {
        namespace
        key
        type { name }
        access { storefront }
        validations { name value }
      }
    }
  }
`;

const GEAR_HANDLES_QUERY = `
  query gearHandles($type: String!) {
    metaobjects(type: $type, first: 250) {
      nodes { handle }
    }
  }
`;

export async function readLiveSchema(
  request: Request,
  schema: Schema = FILE_SCHEMA
): Promise<LiveSchema> {
  const metaobjects: LiveMetaobjectDefinition[] = [];
  for (const def of schema.metaobjects) {
    const data = await request<{
      metaobjectDefinitionByType: LiveMetaobjectDefinition | null;
    }>(METAOBJECT_DEFINITION_QUERY, { type: def.type });
    if (data.metaobjectDefinitionByType) {
      metaobjects.push(data.metaobjectDefinitionByType);
    }
  }
  const data = await request<{
    metafieldDefinitions: { nodes: LiveMetafieldDefinition[] };
  }>(PRODUCT_METAFIELDS_QUERY, { namespace: PRODUCT_NAMESPACE });
  return { metaobjects, productMetafields: data.metafieldDefinitions.nodes };
}

/** Gear handles share one URL space, so they must be unique across types. */
export async function findDuplicateGearHandles(
  request: Request
): Promise<string[]> {
  const seen = new Map<string, string[]>();
  for (const type of GEAR_TYPES) {
    const data = await request<{
      metaobjects: { nodes: { handle: string }[] };
    }>(GEAR_HANDLES_QUERY, { type });
    for (const { handle } of data.metaobjects.nodes) {
      seen.set(handle, [...(seen.get(handle) ?? []), type]);
    }
  }
  return [...seen]
    .filter(([, types]) => types.length > 1)
    .map(([handle, types]) => `${handle} (${types.join(", ")})`);
}

function fieldName(key: string): string {
  const words = key.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}

function fieldInput(field: FieldDef, ids: Map<string, string>) {
  return {
    key: field.key,
    name: fieldName(field.key),
    type: field.type,
    required: field.required ?? false,
    validations: desiredValidations(field, ids),
  };
}

function fieldUpdateInput(update: FieldUpdate, ids: Map<string, string>) {
  return {
    key: update.field.key,
    required: update.field.required ?? false,
    validations: [...update.keep, ...desiredValidations(update.field, ids)],
  };
}

const CREATE_METAOBJECT = `
  mutation createMetaobjectDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message }
    }
  }
`;

const UPDATE_METAOBJECT = `
  mutation updateMetaobjectDefinition($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
    metaobjectDefinitionUpdate(id: $id, definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message }
    }
  }
`;

const CREATE_METAFIELD = `
  mutation createMetafieldDefinition($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition { id }
      userErrors { field message }
    }
  }
`;

const UPDATE_METAFIELD = `
  mutation updateMetafieldDefinition($definition: MetafieldDefinitionUpdateInput!) {
    metafieldDefinitionUpdate(definition: $definition) {
      updatedDefinition { id }
      userErrors { field message }
    }
  }
`;

type UserErrors = { userErrors: { field?: string[] | null; message: string }[] };

/** Runs the plan in order and throws on the first userErrors. */
export async function applyPlan(
  plan: Plan,
  live: LiveSchema,
  request: Request,
  log: (line: string) => void = console.log
): Promise<void> {
  if (plan.conflicts.length > 0) {
    throw new Error("Plan has conflicts; nothing was applied.");
  }
  const ids = new Map(live.metaobjects.map((d) => [d.type, d.id]));

  for (const op of plan.operations) {
    switch (op.kind) {
      case "create-metaobject": {
        const { metaobjectDefinitionCreate: result } = await request<{
          metaobjectDefinitionCreate: UserErrors & {
            metaobjectDefinition: { id: string } | null;
          };
        }>(CREATE_METAOBJECT, {
          definition: {
            type: op.def.type,
            name: op.def.name,
            displayNameKey: op.def.displayNameKey,
            access: { storefront: op.def.storefront },
            ...(op.def.publishable && {
              capabilities: { publishable: { enabled: true } },
            }),
            fieldDefinitions: op.fields.map((f) => fieldInput(f, ids)),
          },
        });
        assertNoUserErrors(result, `Create ${op.def.type}`);
        if (!result.metaobjectDefinition) {
          throw new Error(`Create ${op.def.type} returned no definition`);
        }
        ids.set(op.def.type, result.metaobjectDefinition.id);
        log(`created metaobject ${op.def.type}`);
        break;
      }
      case "update-metaobject": {
        const fieldDefinitions = [
          ...op.addFields.map((f) => ({ create: fieldInput(f, ids) })),
          ...op.updateFields.map((u) => ({
            update: fieldUpdateInput(u, ids),
          })),
        ];
        const { metaobjectDefinitionUpdate: result } = await request<{
          metaobjectDefinitionUpdate: UserErrors;
        }>(UPDATE_METAOBJECT, {
          id: ids.get(op.type),
          definition: {
            ...(op.displayNameKey && { displayNameKey: op.displayNameKey }),
            ...(op.storefront && { access: { storefront: op.storefront } }),
            ...(op.publishable && {
              capabilities: { publishable: { enabled: true } },
            }),
            ...(fieldDefinitions.length > 0 && { fieldDefinitions }),
          },
        });
        assertNoUserErrors(result, `Update ${op.type}`);
        log(`updated metaobject ${op.type}`);
        break;
      }
      case "create-metafield": {
        const { def } = op;
        const { metafieldDefinitionCreate: result } = await request<{
          metafieldDefinitionCreate: UserErrors;
        }>(CREATE_METAFIELD, {
          definition: {
            ownerType: "PRODUCT",
            namespace: def.namespace,
            key: def.key,
            name: def.name,
            type: def.type,
            access: { storefront: def.storefront },
            validations: desiredValidations(def, ids),
          },
        });
        assertNoUserErrors(result, `Create ${def.namespace}.${def.key}`);
        log(`created product metafield ${def.namespace}.${def.key}`);
        break;
      }
      case "update-metafield": {
        const { def } = op;
        const { metafieldDefinitionUpdate: result } = await request<{
          metafieldDefinitionUpdate: UserErrors;
        }>(UPDATE_METAFIELD, {
          definition: {
            ownerType: "PRODUCT",
            namespace: def.namespace,
            key: def.key,
            access: { storefront: def.storefront },
            validations: [...op.keep, ...desiredValidations(def, ids)],
          },
        });
        assertNoUserErrors(result, `Update ${def.namespace}.${def.key}`);
        log(`updated product metafield ${def.namespace}.${def.key}`);
        break;
      }
    }
  }
}
