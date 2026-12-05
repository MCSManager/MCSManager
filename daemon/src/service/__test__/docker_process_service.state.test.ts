import fs from "fs-extra";
import os from "os";
import path from "path";
import { PassThrough } from "stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../log", () => {
  const f: any = () => {};
  f.info = f;
  f.debug = f;
  f.warn = f;
  f.error = f;
  return { default: f };
});

vi.mock("../disk_limit_service", () => ({
  default: {
    checkDiskNow: async () => ({ isFull: false }),
    checkInstanceDiskSize: () => {}
  },
  convertBytesToGB: (v: number) => v,
  convertGBToBytes: (v: number) => v
}));

vi.mock("../upload_manager", () => ({ default: { getUploads: () => new Map() } }));
vi.mock("../download_manager", () => ({ default: { tasks: [], downloadingCount: 0 } }));
vi.mock("../mod_service", () => ({
  modService: {
    listMods: vi.fn(),
    toggleMod: vi.fn(),
    deleteMod: vi.fn(),
    installMod: vi.fn(),
    getModConfig: vi.fn()
  }
}));
vi.mock("../system_file", () => ({ default: class FileManager {} }));
vi.mock("../../entity/commands/process_info", () => ({ default: class ProcessInfoCommand {} }));
vi.mock("../../entity/instance/process_config", () => ({ ProcessConfig: class {} }));
vi.mock("../async_task_service/quick_install", () => ({
  createQuickInstallTask: vi.fn(),
  QuickInstallTask: { TYPE: "quick_install" }
}));

let DockerProcessAdapter: any;
let root: string;
const originalCwd = process.cwd();
const missing = () => Object.assign(new Error("No such container"), { statusCode: 404 });
const disconnected = () => Object.assign(new Error("Connection reset"), { code: "ECONNRESET" });

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "docker-state-"));
  process.chdir(root);
  await import("../../entity/instance/instance");
  DockerProcessAdapter = (await import("../docker_process_service")).DockerProcessAdapter;
}, 60000);
afterAll(() => {
  process.chdir(originalCwd);
  fs.removeSync(root);
});

let adapter: any;
let container: any;
let callbacks: Array<(error: any, result?: any) => void>;
let streams: PassThrough[];
let exited: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  callbacks = [];
  streams = [];
  container = {
    id: "fixture-container",
    modem: {
      dial: vi.fn((_options, callback) => {
        const stream = new PassThrough();
        streams.push(stream);
        callback(null, stream);
      })
    },
    inspect: vi.fn(async () => ({ State: { Running: true } })),
    wait: vi.fn((callback) => callbacks.push(callback)),
    kill: vi.fn(async () => {}),
    remove: vi.fn(async () => {})
  };
  adapter = new DockerProcessAdapter({});
  await adapter.start({ isTty: false, h: 24, w: 80 }, container);
  exited = vi.fn();
  adapter.on("exit", exited);
});
afterEach(async () => {
  await adapter.destroy();
  vi.clearAllTimers();
  vi.useRealTimers();
});

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("Docker adapter exit state", () => {
  it("waits for the initial resize before attaching", async () => {
    let finishResize!: () => void;
    container.resize = vi.fn(() => new Promise<void>((resolve) => (finishResize = resolve)));
    const starting = new DockerProcessAdapter({});
    const started = starting.start({ isTty: true, h: 24, w: 80 }, container);
    try {
      await settle();
      expect(container.modem.dial).toHaveBeenCalledTimes(1);
    } finally {
      finishResize();
      await started;
      await starting.destroy();
    }
  });

  it("reports startup failure even if its cleanup request also fails", async () => {
    const resizeError = Object.assign(new Error("not running"), { statusCode: 409 });
    container.resize = vi.fn().mockRejectedValue(resizeError);
    container.kill.mockRejectedValue(disconnected());
    container.inspect.mockRejectedValue(disconnected());
    const starting = new DockerProcessAdapter({});
    try {
      await expect(starting.start({ isTty: true, h: 24, w: 80 }, container)).rejects.toBe(
        resizeError
      );
    } finally {
      await starting.destroy();
    }
  });

  it("finishes an auto-removed container when wait returns 404", async () => {
    callbacks[0](missing());
    await settle();
    expect(exited).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledWith(0);
    await vi.advanceTimersByTimeAsync(30000);
    expect(container.modem.dial).toHaveBeenCalledTimes(1);
  });

  it("finishes when inspect returns 404 after a wait transport error", async () => {
    container.inspect.mockRejectedValue(missing());
    callbacks[0](disconnected());
    await settle();
    expect(exited).toHaveBeenCalledWith(0);
  });

  it("checks for a removed container before reattaching", async () => {
    container.inspect.mockRejectedValue(missing());
    streams[0].emit("end");
    await vi.advanceTimersByTimeAsync(2000);
    expect(exited).toHaveBeenCalledWith(0);
    expect(container.modem.dial).toHaveBeenCalledTimes(1);
  });

  it("preserves the exit code of a stopped container", async () => {
    container.inspect.mockResolvedValue({ State: { Running: false, ExitCode: 1 } });
    streams[0].emit("end");
    await vi.advanceTimersByTimeAsync(2000);
    expect(exited).toHaveBeenCalledWith(1);
  });

  it("finishes if the container disappears between inspect and attach", async () => {
    container.modem.dial.mockImplementation((_options, callback) => callback(missing()));
    streams[0].emit("end");
    await vi.advanceTimersByTimeAsync(2000);
    expect(exited).toHaveBeenCalledWith(0);
  });

  it("treats kill 404 as an already completed exit", async () => {
    container.kill.mockRejectedValue(missing());
    await expect(adapter.kill()).resolves.toBe(true);
    callbacks[0](null, { StatusCode: 1 });
    await settle();
    expect(exited).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledWith(0);
  });

  it("reconciles kill 409 against the stopped state", async () => {
    container.kill.mockRejectedValue(Object.assign(new Error("not running"), { statusCode: 409 }));
    container.inspect.mockResolvedValue({ State: { Running: false, ExitCode: 1 } });
    await expect(adapter.kill()).resolves.toBe(true);
    expect(exited).toHaveBeenCalledWith(1);
  });

  it("keeps a running container monitored after kill fails", async () => {
    const denied = Object.assign(new Error("denied"), { statusCode: 403 });
    container.kill.mockRejectedValue(denied);
    await expect(adapter.kill()).rejects.toBe(denied);
    expect(exited).not.toHaveBeenCalled();
    streams[0].emit("end");
    await vi.advanceTimersByTimeAsync(3000);
    expect(container.modem.dial).toHaveBeenCalledTimes(2);
    callbacks[callbacks.length - 1](null, { StatusCode: 0 });
    await settle();
    expect(exited).toHaveBeenCalledOnce();
  });

  it("retries a daemon outage without treating it as a container exit", async () => {
    container.inspect.mockRejectedValueOnce(disconnected());
    callbacks[0](disconnected());
    await settle();
    expect(exited).not.toHaveBeenCalled();
    streams[0].emit("end");
    await vi.advanceTimersByTimeAsync(3000);
    expect(container.modem.dial).toHaveBeenCalledTimes(2);
    expect(exited).not.toHaveBeenCalled();
    callbacks[callbacks.length - 1](null, { StatusCode: 0 });
    await settle();
    expect(exited).toHaveBeenCalledWith(0);
  });

  it("keeps watching while stopping if Docker is temporarily unreachable", async () => {
    await adapter.kill();
    container.inspect.mockRejectedValueOnce(disconnected());
    callbacks[0](disconnected());
    await settle();
    expect(exited).not.toHaveBeenCalled();
    container.inspect.mockResolvedValue({ State: { Running: false, ExitCode: 137 } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(exited).toHaveBeenCalledWith(137);
  });

  it("emits exit once when wait and stream-close callbacks race", async () => {
    callbacks[0](null, { StatusCode: 1 });
    streams[0].emit("end");
    callbacks[0](missing());
    await settle();
    await vi.advanceTimersByTimeAsync(30000);
    expect(exited).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledWith(1);
  });

  it("cancels reconnect work on destruction", async () => {
    streams[0].emit("end");
    await adapter.destroy();
    await vi.advanceTimersByTimeAsync(30000);
    expect(container.inspect).not.toHaveBeenCalled();
    expect(exited).not.toHaveBeenCalled();
  });
});
