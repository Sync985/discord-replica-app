import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const services = ["auth", "user", "server", "channel", "role"];
const children = services.map((service) =>
  spawn(process.execPath, [`services/${service}/index.js`], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  }),
);
let stopping = false;

function stopAll(exitCode) {
  if (stopping) {
    return;
  }
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) {
    if (child.exitCode === null) {
      child.kill();
    }
  }
}

for (const child of children) {
  child.once("error", (error) => {
    console.error("Failed to start a service process:", error);
    stopAll(1);
  });
  child.once("exit", (code) => {
    if (!stopping) {
      console.error(`A service stopped unexpectedly (exit code ${code}).`);
      stopAll(code ?? 1);
    }
  });
}

process.once("SIGINT", () => stopAll(0));
process.once("SIGTERM", () => stopAll(0));
