export type GearOption = { handle: string; name: string; mount?: string };
export type GearGroup = { label: string; options: GearOption[] };

const OTHER_LABEL = "Other";

export function groupGearByMount(items: GearOption[], preferredMount?: string): GearGroup[] {
  const byLabel = new Map<string, GearOption[]>();
  for (const item of items) {
    const label = item.mount?.trim() ? item.mount.trim() : OTHER_LABEL;
    const group = byLabel.get(label);
    if (group) group.push({ ...item });
    else byLabel.set(label, [{ ...item }]);
  }

  const groups: GearGroup[] = [];
  for (const [label, options] of byLabel) {
    options.sort((a, b) => a.name.localeCompare(b.name));
    groups.push({ label, options });
  }

  groups.sort((a, b) => a.label.localeCompare(b.label));

  const preferred = preferredMount?.trim();
  if (preferred) {
    const index = groups.findIndex((group) => group.label === preferred);
    if (index > 0) {
      const [group] = groups.splice(index, 1);
      groups.unshift(group);
    }
  }

  const otherIndex = groups.findIndex((group) => group.label === OTHER_LABEL);
  if (otherIndex >= 0) {
    const [other] = groups.splice(otherIndex, 1);
    groups.push(other);
  }

  return groups;
}