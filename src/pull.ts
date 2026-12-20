import { adminRequest } from "./lib/admin";
import { parsePullArgs, runPull } from "./sync/pull";

async function main(): Promise<void> {
  const options = parsePullArgs(process.argv.slice(2));
  const { refused } = await runPull(options, adminRequest);
  if (refused > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
