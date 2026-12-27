import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { InstallValidationError, parseInstallArgs, runBeta10UpgradeValidation } from "./validate-beta-install";

async function main() {
  try {
    const report = await runBeta10UpgradeValidation(parseInstallArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.releaseEligible ? 0 : 1;
  } catch (error) {
    const code = error instanceof InstallValidationError ? error.code : "beta10_upgrade_incomplete";
    process.stdout.write(`${JSON.stringify({ schema: "moodarr-beta10-upgrade-v1", passed: false, releaseEligible: false, incomplete: [code] })}\n`);
    process.exitCode = 2;
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) void main();
