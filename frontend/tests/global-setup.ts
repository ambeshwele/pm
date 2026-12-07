import { execSync } from "node:child_process";
import path from "node:path";

// Builds the current code into a throwaway container on port 8081 so e2e tests never
// touch the board in the real app container (port 8080). No volume and no API key:
// the database is discarded with the container, and chat is mocked in the tests.
export const TEST_PORT = 8081;
const CONTAINER = "pm-test";
const repoRoot = path.resolve(__dirname, "../..");

const docker = (args: string) => execSync(`docker ${args}`, { cwd: repoRoot, stdio: "ignore" });

const removeContainer = () => {
  try {
    docker(`rm -f ${CONTAINER}`);
  } catch {
    // no container to remove
  }
};

export default async function globalSetup() {
  execSync(`docker build -t ${CONTAINER} .`, { cwd: repoRoot, stdio: ["ignore", "ignore", "inherit"] });
  removeContainer();
  docker(`run -d --rm --name ${CONTAINER} -p ${TEST_PORT}:8000 ${CONTAINER}`);

  const deadline = Date.now() + 30_000;
  while (true) {
    try {
      if ((await fetch(`http://localhost:${TEST_PORT}/api/health`)).ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`${CONTAINER} did not become healthy`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  return removeContainer;
}
