import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function restartMihomo(config, configFile) {
  await stopMihomo(config);
  await execFileAsync("docker", [
    "run",
    "-d",
    "--rm",
    "--name",
    config.realPathContainerName,
    "-p",
    `127.0.0.1:${config.realPathProxyPort}:7897`,
    "-p",
    `127.0.0.1:${config.realPathControllerPort}:9090`,
    "-v",
    `${configFile}:/root/.config/mihomo/config.yaml:ro`,
    config.realPathDockerImage
  ]);
}

export async function stopMihomo(config) {
  await execFileAsync("docker", ["stop", config.realPathContainerName]).catch(() => {});
}
