import { adminRequest } from "../../src/lib/admin";
import { runOldFields } from "./runOldFields";

runOldFields(process.argv.slice(2), adminRequest).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
