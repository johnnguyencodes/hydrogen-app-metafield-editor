/** Classify `git status --porcelain` paths as inside or outside the allowed prefixes. */
export function classifyStatus(
  porcelain: string,
  allowed: string[],
): { inside: string[]; outside: string[] } {
  const inside = new Set<string>();
  const outside = new Set<string>();

  const isInside = (path: string): boolean => {
    if (path.split("/").includes("..")) return false;
    return allowed.some((entry) =>
      entry.endsWith("/") ? path.startsWith(entry) : path === entry,
    );
  };

  const unquote = (path: string): string =>
    path.length >= 2 && path.startsWith("\"") && path.endsWith("\"") ? path.slice(1, -1) : path;

  for (const line of porcelain.split("\n")) {
    if (line.trim() === "") continue;
    if (line.startsWith("!!")) continue;

    const status = line.slice(0, 2);
    const rest = line.slice(3);
    if (rest === "") continue;

    let paths: string[] = [rest];
    if (status.includes("R")) {
      const arrow = rest.indexOf(" -> ");
      if (arrow !== -1) paths = [rest.slice(0, arrow), rest.slice(arrow + 4)];
    }

    for (const raw of paths) {
      const path = unquote(raw);
      if (path === "") continue;
      if (isInside(path)) inside.add(path);
      else outside.add(path);
    }
  }

  return { inside: [...inside].sort(), outside: [...outside].sort() };
}