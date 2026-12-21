/** Decide whether a push plan can be applied and build the commit message for it. */

export type PlanEntry = {
  key: string;
  type: string;
  handle: string;
  action: "create" | "update" | "skip" | "refuse" | "conflict" | "orphan" | "adopt-needed" | "error";
  note?: string;
};

export function previewVerdict(plan: PlanEntry[]): {
  canApply: boolean;
  reasons: string[];
  counts: Record<string, number>;
} {
  const counts: Record<string, number> = {};
  const reasons: string[] = [];
  let writable = 0;

  for (const entry of plan) {
    counts[entry.action] = (counts[entry.action] ?? 0) + 1;

    if (entry.action === "refuse") {
      reasons.push(`${entry.key}: ${entry.note ?? "admin changed; run pull"}`);
    } else if (entry.action === "conflict") {
      reasons.push(`${entry.key}: ${entry.note ?? "file and admin both changed"}`);
    } else if (entry.action === "error") {
      reasons.push(`${entry.key}: ${entry.note ?? "error"}`);
    } else if (entry.action === "create" || entry.action === "update") {
      writable++;
    }
  }

  if (writable === 0) reasons.push("Nothing to push.");

  return { canApply: reasons.length === 0, reasons, counts };
}

export function buildCommitMessage(plan: PlanEntry[]): string {
  const changed = plan
    .filter((entry) => entry.action === "create" || entry.action === "update")
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const subject = `Push from gallery: ${changed.length} update${changed.length === 1 ? "" : "s"}`;
  if (changed.length === 0) return subject;

  const lines = changed.map((entry) => `- ${entry.type} ${entry.handle} (${entry.action})`);
  return `${subject}\n\n${lines.join("\n")}`;
}