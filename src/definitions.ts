import { adminRequest } from "./lib/admin";
import { runDefinitions } from "./lib/runDefinitions";

runDefinitions(process.argv.slice(2), adminRequest).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
