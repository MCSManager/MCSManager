import { ChildProcess, spawn } from "child_process";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { fakePtyPath } = vi.hoisted(() => ({
  fakePtyPath: `${process.env.TMPDIR || "/tmp"}/mcsm-fake-pty-${process.pid}.sh`
}));

vi.mock("../../../const", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  PTY_PATH: fakePtyPath
}));

vi.mock("../../../service/log", () => ({
  default: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

import PtyStartCommand, { GoPtyProcessAdapter } from "../pty/pty_start";

const PIPE_OPEN_DELAY = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The PTY pipe is a FIFO: opening a missing one with "w" creates a regular file instead.
describe.skipIf(os.platform() === "win32")("GoPtyProcessAdapter pipe cleanup", () => {
  let workDir: string;
  let child: ChildProcess | undefined;

  beforeAll(() => {
    // Reports a pid like the real PTY program, then exits at once
    fs.writeFileSync(fakePtyPath, `#!/bin/sh\necho '{"pid":0}'\nexit 1\n`, { mode: 0o755 });
  });

  afterAll(() => {
    fs.removeSync(fakePtyPath);
  });

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-pty-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    child?.kill("SIGKILL");
    child = undefined;
    fs.removeSync(workDir);
  });

  it("does not open the pipe when destroyed before the delayed open", async () => {
    const pipeName = path.join(workDir, "pipe");
    child = spawn("sleep", ["30"]);
    const adapter = new GoPtyProcessAdapter(child, child.pid!, pipeName);

    await adapter.destroy();
    await sleep(PIPE_OPEN_DELAY + 300);

    expect(fs.existsSync(pipeName)).toBe(false);
  });

  it("closes the pipe when destroyed while it is being opened", async () => {
    const pipeName = path.join(workDir, "pipe");
    const fd = fs.openSync(path.join(workDir, "opened"), "w");
    let finishOpen!: (fd: number) => void;
    const open = vi
      .spyOn(fs, "open")
      .mockImplementation((() => new Promise((resolve) => (finishOpen = resolve))) as any);
    child = spawn("sleep", ["30"]);
    const adapter = new GoPtyProcessAdapter(child, child.pid!, pipeName);

    await sleep(PIPE_OPEN_DELAY + 100);
    expect(open).toHaveBeenCalledTimes(1);
    await adapter.destroy();
    finishOpen(fd);
    await sleep(100);

    expect(() => fs.fstatSync(fd)).toThrow(/EBADF/);
  });

  it("does not open the pipe after a failed start", async () => {
    const open = vi.spyOn(fs, "open");
    const instance: any = {
      instanceUuid: "test",
      config: {
        ie: "utf-8",
        oe: "utf-8",
        startCommand: "true",
        terminalOption: { pty: true, ptyWindowCol: 80, ptyWindowRow: 24 }
      },
      hasCwdPath: () => true,
      absoluteCwdPath: () => workDir,
      parseTextParams: async (text: string) => text,
      generateEnv: () => process.env,
      println: vi.fn(),
      started: vi.fn()
    };

    await expect(new PtyStartCommand().createProcess(instance)).rejects.toThrow();
    await sleep(PIPE_OPEN_DELAY + 300);

    expect(instance.started).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
