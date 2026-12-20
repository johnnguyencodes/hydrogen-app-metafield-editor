import { adminRequest } from "./lib/admin";
import { parsePushArgs, runPush } from "./sync/push";

async function main(): Promise<void> {
  const options = parsePushArgs(process.argv.slice(2));
  const { errors } = await runPush(options, adminRequest);
  if (errors > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
