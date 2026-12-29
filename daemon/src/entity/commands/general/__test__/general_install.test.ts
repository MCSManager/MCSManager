import archiver from "archiver";
import fs from "fs-extra";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const sandbox = vi.hoisted(() => ({ cwd: "" }));
vi.mock("../../../../service/log", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));
vi.mock("../../../../service/system_instance", () => ({
  default: { getInstance: () => ({ absoluteCwdPath: () => sandbox.cwd, config: {} }) }
}));
vi.mock("../../../../service/instance_update_action", () => ({ InstanceUpdateAction: class {} }));
vi.mock("../../../instance/instance", () => ({
  default: class {
    static STATUS_BUSY = 1;
    static STATUS_STOP = 0;
  }
}));
// The unzip binaries are not part of the repository.
vi.mock("../../../../common/compress", () => ({
  decompress: async (_zip: string, dest: string) => {
    await fs.outputFile(path.join(dest, "unpacked.txt"), "new");
    return true;
  },
  listArchiveEntries: async () => {
    throw new Error("not an archive");
  }
}));

import FileManager from "../../../../service/system_file";
import GeneralInstallCommand from "../general_install";

const OLD_FILES = ["old.jar", "world"];
const setupInfo = { startCommand: "java -jar server.jar" };

let root: string;
let server: Server;
let url: string;

beforeAll(async () => {
  vi.stubEnv("no_proxy", "127.0.0.1");
  vi.stubEnv("NO_PROXY", "127.0.0.1");
  server = createServer((req, res) => {
    if (req.url === "/failure/server.jar") return res.writeHead(503).end();
    if (req.url === "/package.zip") {
      const zip = archiver("zip");
      zip.pipe(res);
      return zip.append("new", { name: "unpacked.txt" }).finalize();
    }
    if (req.url === "/page.zip") return res.end("<html>Please sign in</html>");
    if (req.url === "/server.jar") return res.end("new");
    res.writeHead(200, { "content-length": "1000" });
    res.write("partial", () => {
      if (req.url === "/dropped/server.jar") setTimeout(() => res.destroy(), 20);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "reinstall-"));
  sandbox.cwd = path.join(root, "instance");
  await fs.outputFile(path.join(sandbox.cwd, "old.jar"), "old");
  await fs.outputFile(path.join(sandbox.cwd, "world/level.dat"), "old");
});
afterEach(() => fs.remove(root));

function reinstall(targetLink: string | undefined, processType = "general") {
  let status = 0;
  const instance: any = {
    config: { nickname: "test", processType, updateCommand: "" },
    status: (value?: number) => (value === undefined ? status : (status = value)),
    setLock: vi.fn(),
    print: vi.fn(),
    println: vi.fn(),
    hasCwdPath: () => true,
    absoluteCwdPath: () => sandbox.cwd,
    resetConfigWithoutDocker: vi.fn(),
    parameters: vi.fn()
  };
  const command = new GeneralInstallCommand();
  const finished = command.exec(instance, { targetLink, setupInfo } as any);
  // Without a listener, a failed task ends in an unhandled rejection; the daemon only logs those.
  command["installTask"]?.on("error", () => {});
  return { command, instance, finished };
}

async function until(condition: () => boolean) {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(condition()).toBe(true);
}

async function expectOldServerKept(instance: any) {
  expect((await fs.readdir(sandbox.cwd)).sort()).toEqual(OLD_FILES);
  expect(await fs.readFile(path.join(sandbox.cwd, "world/level.dat"), "utf8")).toBe("old");
  expect(await fs.readdir(root)).toEqual(["instance"]);
  expect(instance.parameters).not.toHaveBeenCalled();
  expect(instance.asynchronousTask).toBeUndefined();
  expect(instance.status()).toBe(0);
}

it.each(["/failure/server.jar", "/dropped/server.jar", "/page.zip"])(
  "keeps the old server when the package can't be used: %s",
  async (endpoint) => {
    const { instance, finished } = reinstall(url + endpoint);
    await finished;
    await expectOldServerKept(instance);
  }
);

it("keeps the old server when the template is refused", async () => {
  const { instance, finished } = reinstall(`${url}/server.jar`, "docker");
  await finished;
  await expectOldServerKept(instance);
});

it("keeps the old server before and after canceling the download", async () => {
  const { command, instance, finished } = reinstall(`${url}/slow/server.jar`);
  await until(() => !!command["installTask"]?.downloadProgress.downloadedBytes);
  expect((await fs.readdir(sandbox.cwd)).sort()).toEqual(OLD_FILES);
  await command.stop(instance);
  await finished;
  await expectOldServerKept(instance);
});

it("keeps the old server when canceled between the download and the clearing", async () => {
  const { command, instance, finished } = reinstall(`${url}/package.zip`);
  const read = vi.spyOn(FileManager.prototype, "readArchiveEntries");
  read.mockImplementationOnce(async () => {
    await command.stop(instance);
    return [];
  });
  await finished;
  read.mockRestore();
  await expectOldServerKept(instance);
});

it("can't be canceled while the old files are being deleted", async () => {
  const { command, instance, finished } = reinstall(`${url}/server.jar`);
  const tasks: unknown[] = [];
  const mkdirs = vi.spyOn(fs, "mkdirs").mockImplementation(async (dir) => {
    if (dir === sandbox.cwd) tasks.push(instance.asynchronousTask);
    await fs.ensureDir(dir);
  });
  instance.parameters.mockImplementation(() => tasks.push(instance.asynchronousTask));
  await finished;
  mkdirs.mockRestore();
  expect(tasks).toEqual([undefined, command]);
});

it.each([
  ["/server.jar", ["server.jar"]],
  ["/package.zip", ["unpacked.txt"]],
  [undefined, []]
])("replaces all old files after a successful start: %s", async (endpoint, files) => {
  const { instance, finished } = reinstall(endpoint && url + endpoint);
  await finished;
  expect(instance.parameters).toHaveBeenCalledWith(setupInfo, true);
  // The package itself is removed in the background after unpacking.
  await until(() => !fs.existsSync(path.join(sandbox.cwd, "mcsm_install_package.zip")));
  expect(await fs.readdir(sandbox.cwd)).toEqual(files);
  expect(await fs.readdir(root)).toEqual(["instance"]);
});
