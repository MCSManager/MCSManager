import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import InstanceSubsystem from "../system_instance";

vi.mock("../system_instance", () => ({
  default: {
    on: vi.fn(),
    getInstance: vi.fn()
  }
}));

vi.mock("../../entity/config", () => ({
  globalConfiguration: {
    config: {
      defaultJavaDataPath: ""
    }
  }
}));

vi.mock("../../i18n", () => ({
  $t: (key: string) => key
}));

const originalCwd = process.cwd();
let tmpDir = "";
let javaManager: typeof import("../java_manager").default;
let JavaInfo: typeof import("../../entity/commands/java/java_manager").JavaInfo;

function addRuntime(name: string, version: string, runtimePath: string, infoPath?: string) {
  const info = new JavaInfo(name, Date.now(), version);
  if (infoPath) info.path = infoPath;
  javaManager.javaList.set(info.fullname, {
    info,
    path: runtimePath,
    usingInstances: []
  });
  return info;
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-java-manager-test-"));
  process.chdir(tmpDir);
  javaManager = (await import("../java_manager")).default;
  ({ JavaInfo } = await import("../../entity/commands/java/java_manager"));
});

afterAll(() => {
  process.chdir(originalCwd);
  fs.removeSync(tmpDir);
});

describe("Java runtime environment injection", () => {
  it("prepends the runtime bin directory to the existing PATH and sets JAVA_HOME", () => {
    const home = path.join(tmpDir, "zulu-21");
    fs.mkdirsSync(path.join(home, "bin"));
    const info = addRuntime("zulu", "21", path.join(tmpDir, "managed-zulu-21"), home);

    const env = javaManager.getJavaRuntimeEnv(info.fullname, { PATH: "/usr/bin" });

    expect(env).toEqual({
      JAVA_HOME: home,
      PATH: `${path.join(home, "bin")}${path.delimiter}/usr/bin`
    });
  });

  it("preserves the existing PATH key casing (Windows Path) and overrides JAVA_HOME", () => {
    const home = path.join(tmpDir, "zulu-17");
    fs.mkdirsSync(path.join(home, "bin"));
    const info = addRuntime("zulu", "17", path.join(tmpDir, "managed-zulu-17"), home);

    const env = javaManager.getJavaRuntimeEnv(info.fullname, {
      Path: "C:\\Windows\\System32",
      JAVA_HOME: "C:\\OldJava"
    });

    expect(env).toEqual({
      JAVA_HOME: home,
      Path: `${path.join(home, "bin")}${path.delimiter}C:\\Windows\\System32`
    });
  });

  it("uses the managed runtime directory when the runtime was downloaded", () => {
    const managed = path.join(tmpDir, "zulu_8");
    fs.mkdirsSync(path.join(managed, "bin"));
    const info = addRuntime("zulu", "8", managed);

    const env = javaManager.getJavaRuntimeEnv(info.fullname, { PATH: "/usr/bin" });

    expect(env?.JAVA_HOME).toBe(managed);
    expect(env?.PATH).toBe(`${path.join(managed, "bin")}${path.delimiter}/usr/bin`);
  });

  it("resolves a macOS .jdk bundle to Contents/Home", () => {
    const bundleRoot = path.join(tmpDir, "zulu-mac");
    const home = path.join(bundleRoot, "zulu-21.jdk", "Contents", "Home");
    fs.mkdirsSync(path.join(home, "bin"));
    const info = addRuntime("zulu", "21-mac", bundleRoot);
    const platformSpy = vi.spyOn(os, "platform").mockReturnValue("darwin");

    try {
      const env = javaManager.getJavaRuntimeEnv(info.fullname, { PATH: "/usr/bin" });
      expect(env?.JAVA_HOME).toBe(home);
      expect(env?.PATH).toBe(`${path.join(home, "bin")}${path.delimiter}/usr/bin`);
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("waits until the runtime is no longer downloading before injecting it", () => {
    const home = path.join(tmpDir, "zulu-25");
    fs.mkdirsSync(path.join(home, "bin"));
    const info = addRuntime("zulu", "25", home, home);
    info.downloading = true;

    expect(javaManager.getJavaRuntimeEnv(info.fullname, { PATH: "/usr/bin" })).toBeNull();
  });

  it("returns null for an unknown runtime id", () => {
    expect(javaManager.getJavaRuntimeEnv("missing_runtime", { PATH: "/usr/bin" })).toBeNull();
  });
});

describe("existing {mcsm_java} command resolution", () => {
  it("still returns the quoted java executable path", async () => {
    const home = path.join(tmpDir, "zulu-legacy");
    fs.mkdirsSync(path.join(home, "bin"));
    const info = addRuntime("zulu", "legacy", path.join(tmpDir, "managed-zulu-legacy"), home);
    const exe = process.platform === "win32" ? "java.exe" : "java";

    await expect(javaManager.getJavaRuntimeCommand(info.fullname)).resolves.toBe(
      `"${path.join(home, "bin", exe)}"`
    );
  });
});

describe("instances that use a Java runtime", () => {
  const instanceUuid = "server-1";
  const instance = { config: { java: { id: "" } }, running: false };

  function emit(event: string) {
    vi.mocked(InstanceSubsystem.on)
      .mock.calls.filter(([name]) => name === event)
      .forEach(([, listener]) => listener({ instanceUuid }));
  }

  function start(info: { fullname: string }) {
    instance.config.java.id = info.fullname;
    instance.running = true;
    vi.mocked(InstanceSubsystem.getInstance).mockReturnValue({
      config: instance.config,
      isStoppedOrBusy: () => !instance.running
    } as any);
    emit("open");
  }

  it("can be deleted after the instance has stopped", async () => {
    const info = addRuntime("zulu", "stopped", path.join(tmpDir, "zulu-stopped"));
    start(info);
    await expect(javaManager.removeJava(info.fullname)).rejects.toThrow("TXT_CODE_ea8ea5d1");

    instance.running = false;
    emit("exit");
    await expect(javaManager.removeJava(info.fullname)).resolves.toBe(true);
  });

  it("stays in use when a running instance reports a failure", async () => {
    const info = addRuntime("zulu", "failure", path.join(tmpDir, "zulu-failure"));
    start(info);

    emit("failure");
    await expect(javaManager.removeJava(info.fullname)).rejects.toThrow("TXT_CODE_ea8ea5d1");
  });

  it("is released when another runtime was selected before the instance stopped", () => {
    const info = addRuntime("zulu", "before", path.join(tmpDir, "zulu-before"));
    const other = addRuntime("zulu", "after", path.join(tmpDir, "zulu-after"));
    start(info);

    instance.config.java.id = other.fullname;
    instance.running = false;
    emit("exit");
    expect(javaManager.getJava(info.fullname)?.usingInstances).toEqual([]);
  });
});
