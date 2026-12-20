import { adminRequest } from "./lib/admin";
import { parsePullArgs, runPull } from "./sync/pull";

async function main(): Promise<void> {
  await runPull(parsePullArgs(process.argv.slice(2)), adminRequest);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
