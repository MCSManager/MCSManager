import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../service/log", () => {
  const f: any = () => {};
  f.info = f;
  f.debug = f;
  f.warn = f;
  f.error = f;
  return { default: f };
});

vi.mock("../commands/dispatcher", () => ({
  default: class FunctionDispatcher {
    async exec() {}
  }
}));

vi.mock("../../service/java_manager", () => ({
  default: {
    getJavaRuntimeCommand: vi.fn(),
    getJavaRuntimeEnv: vi.fn()
  }
}));

const originalCwd = process.cwd();
let tmpDir = "";
let Instance: typeof import("../instance/instance").default;
let InstanceConfig: typeof import("../instance/Instance_config").default;
let javaManager: {
  getJavaRuntimeCommand: ReturnType<typeof vi.fn>;
  getJavaRuntimeEnv: ReturnType<typeof vi.fn>;
};

const originalJavaHome = process.env.JAVA_HOME;
let pathKey = "PATH";

function makeInstance(processType: ProcessType = "general") {
  const cfg = new InstanceConfig();
  cfg.processType = processType;
  cfg.basePort = 25565;
  return new Instance("java-env-test", cfg);
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-instance-java-test-"));
  process.chdir(tmpDir);
  delete process.env.JAVA_HOME;
  pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  Instance = (await import("../instance/instance")).default;
  InstanceConfig = (await import("../instance/Instance_config")).default;
  javaManager = (await import("../../service/java_manager")).default as any;
});

afterAll(() => {
  if (originalJavaHome === undefined) delete process.env.JAVA_HOME;
  else process.env.JAVA_HOME = originalJavaHome;
  process.chdir(originalCwd);
  fs.removeSync(tmpDir);
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  if (originalJavaHome === undefined) delete process.env.JAVA_HOME;
  else process.env.JAVA_HOME = originalJavaHome;
});

describe("instance java configuration compatibility", () => {
  it("keeps the selected runtime when the start command does not use {mcsm_java}", () => {
    const instance = makeInstance();
    instance.config.java.id = "zulu_17";

    instance.parameters({ startCommand: "java -jar server.jar" }, false);

    expect(instance.config.java.id).toBe("zulu_17");
  });

  it("accepts a runtime binding together with a plain java start command", () => {
    const instance = makeInstance();

    instance.parameters(
      { startCommand: "java -jar server.jar", java: { id: "zulu_21" } },
      false
    );

    expect(instance.config.java.id).toBe("zulu_21");
  });

  it("still keeps the runtime binding for {mcsm_java} start commands", () => {
    const instance = makeInstance();
    instance.config.java.id = "zulu_8";

    instance.parameters({ startCommand: "{mcsm_java} -jar server.jar" }, false);

    expect(instance.config.java.id).toBe("zulu_8");
  });

  it("still resolves the {mcsm_java} placeholder to the quoted executable", async () => {
    const instance = makeInstance();
    instance.config.java.id = "zulu_17";
    javaManager.getJavaRuntimeCommand.mockResolvedValue('"/managed/jdk/bin/java"');

    const parsed = await instance.parseTextParams("{mcsm_java} -jar server.jar");

    expect(javaManager.getJavaRuntimeCommand).toHaveBeenCalledWith("zulu_17");
    expect(parsed).toBe('"/managed/jdk/bin/java" -jar server.jar');
  });
});

describe("instance generateEnv", () => {
  it("injects JAVA_HOME and PATH from the selected runtime for general instances", () => {
    const instance = makeInstance("general");
    instance.config.java.id = "zulu_21";
    const injectedPath = `/mock/jdk/bin${path.delimiter}/usr/bin`;
    javaManager.getJavaRuntimeEnv.mockReturnValue({
      JAVA_HOME: "/mock/jdk",
      [pathKey]: injectedPath
    });

    const env = instance.generateEnv();

    expect(javaManager.getJavaRuntimeEnv).toHaveBeenCalledWith("zulu_21");
    expect(env.JAVA_HOME).toBe("/mock/jdk");
    expect(env[pathKey]).toBe(injectedPath);
    expect(env).not.toBe(process.env);
    expect(process.env.JAVA_HOME).toBeUndefined();
  });

  it("keeps runAs environment overrides while injecting the runtime", () => {
    const instance = makeInstance("general");
    instance.config.runAs = "mcsmuser";
    instance.config.java.id = "zulu_21";
    javaManager.getJavaRuntimeEnv.mockReturnValue({
      JAVA_HOME: "/mock/jdk",
      [pathKey]: "/mock/jdk/bin"
    });

    const env = instance.generateEnv();

    expect(env.USER).toBe("mcsmuser");
    expect(env.HOME).toBe("/home/mcsmuser");
    expect(env.LOGNAME).toBe("mcsmuser");
    expect(env.JAVA_HOME).toBe("/mock/jdk");
  });

  it("does not inject a host runtime into docker instances", () => {
    const instance = makeInstance("docker");
    instance.config.java.id = "zulu_21";

    const env = instance.generateEnv();

    expect(javaManager.getJavaRuntimeEnv).not.toHaveBeenCalled();
    expect(env.JAVA_HOME).toBeUndefined();
  });

  it("does not look up a runtime when no java is selected", () => {
    const instance = makeInstance("general");

    const env = instance.generateEnv();

    expect(javaManager.getJavaRuntimeEnv).not.toHaveBeenCalled();
    expect(env.JAVA_HOME).toBeUndefined();
  });
});
