import { spawnSync } from "node:child_process";
import { run } from "./run.ts";

/** git `user.name` for the cwd, or undefined if git or the setting is missing. */
function gitName(): string | undefined {
  const result = spawnSync("git", ["config", "user.name"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    process.stdin.on("error", reject);
  });
}

/** Wire the real process to `run`. Called by the plain-JS entry file. */
export async function main(): Promise<void> {
  try {
    const result = await run(process.argv.slice(2), {
      cwd: process.cwd(),
      env: process.env,
      stdin: readStdin,
      now: new Date(),
      width: process.stdout.isTTY ? process.stdout.columns : undefined,
      gitName,
    });
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exitCode = result.code;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`pocket: internal error: ${message}\n`);
    if (process.env["POCKET_DEBUG"] !== undefined && error instanceof Error) {
      process.stderr.write(`${error.stack ?? ""}\n`);
    }
    process.exitCode = 1;
  }
}
