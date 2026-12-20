import type { adminRequest } from "./admin";
import { buildPlan, formatPlan } from "./definitionsPlan";
import {
  applyPlan,
  findDuplicateGearHandles,
  readLiveSchema,
} from "./definitionsShopify";

/** Read-only unless `args` contains --apply. */
export async function runDefinitions(
  args: string[],
  request: typeof adminRequest,
  log: (line: string) => void = console.log
): Promise<void> {
  const unknown = args.filter((a) => a !== "--apply");
  if (unknown.length > 0) {
    throw new Error(`Unknown argument(s): ${unknown.join(" ")}`);
  }
  const apply = args.includes("--apply");

  const live = await readLiveSchema(request);
  const plan = buildPlan(live);
  log(formatPlan(plan));

  // Reading entries needs read_metaobjects; the plan above does not.
  try {
    const duplicates = await findDuplicateGearHandles(request);
    if (duplicates.length > 0) {
      log(`\nWARNING: duplicate gear handles: ${duplicates.join("; ")}`);
    }
  } catch (err) {
    log(`\nWARNING: gear handle check skipped: ${(err as Error).message}`);
  }

  if (!apply) {
    log("\nDry run: nothing was changed. Re-run with --apply to apply.");
    return;
  }
  log("\nApplying...");
  await applyPlan(plan, live, request, log);
  log("Done.");
}
