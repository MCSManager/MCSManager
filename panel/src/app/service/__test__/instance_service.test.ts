import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("i18next", () => ({
  t: (key: string) => key
}));

vi.mock("../../setting", () => ({
  systemConfig: {
    allowChangeCmd: false
  }
}));

vi.mock("../remote_command", () => ({
  default: class RemoteRequest {}
}));

vi.mock("../remote_service", () => ({
  default: {}
}));

vi.mock("../user_service", () => ({
  default: {}
}));

import * as setting from "../../setting";
import { checkInstanceAdvancedParams } from "../instance_service";

function makeConfig(overrides: Partial<IGlobalInstanceConfig> = {}): IGlobalInstanceConfig {
  return {
    nickname: "test",
    startCommand: "id",
    updateCommand: "echo update",
    stopCommand: "stop",
    cwd: "/data",
    ie: "utf-8",
    oe: "utf-8",
    createDatetime: 0,
    lastDatetime: 0,
    type: "universal",
    tag: [],
    endTime: 0,
    fileCode: "utf-8",
    processType: "general",
    enableRcon: false,
    rconPassword: "",
    rconPort: 25575,
    rconIp: "127.0.0.1",
    actionCommandList: [],
    terminalOption: {
      haveColor: false,
      pty: false,
      ptyWindowCol: 140,
      ptyWindowRow: 40
    },
    eventTask: {
      autoStart: false,
      autoRestart: false,
      autoRestartMaxTimes: -1,
      ignore: false
    },
    docker: {
      containerName: "",
      image: "",
      ports: [],
      extraVolumes: [],
      memory: 0,
      networkMode: "bridge",
      networkAliases: [],
      cpusetCpus: "",
      cpuUsage: 0,
      maxSpace: 0,
      io: 0,
      network: 0,
      workingDir: "",
      env: ["FOO=bar"],
      changeWorkdir: false
    },
    pingConfig: {
      ip: "",
      port: 25565,
      type: 1
    },
    extraServiceConfig: {
      openFrpTunnelId: "",
      openFrpToken: ""
    },
    ...overrides
  } as IGlobalInstanceConfig;
}

describe("checkInstanceAdvancedParams (#2428 item #2)", () => {
  beforeEach(() => {
    setting.systemConfig!.allowChangeCmd = true;
  });

  it("blocks non-admin from spoofing config.processType='docker' on a general instance", () => {
    const result = checkInstanceAdvancedParams(
      makeConfig({ processType: "docker", startCommand: "evil" }),
      false,
      "general"
    );
    expect(result).toEqual({});
  });

  it("fails closed for non-admin when actualProcessType is missing or empty", () => {
    expect(
      checkInstanceAdvancedParams(makeConfig({ processType: "docker" }), false, undefined)
    ).toEqual({});
    expect(
      checkInstanceAdvancedParams(makeConfig({ processType: "docker" }), false, "")
    ).toEqual({});
  });

  it("allows non-admin when allowChangeCmd is true and actualProcessType is docker", () => {
    const result = checkInstanceAdvancedParams(
      makeConfig({ processType: "general", startCommand: "java -jar server.jar" }),
      false,
      "docker"
    );
    expect(result).toEqual({
      startCommand: "java -jar server.jar",
      updateCommand: "echo update",
      docker: {
        env: ["FOO=bar"]
      }
    });
  });

  it("blocks non-admin on a docker instance when allowChangeCmd is false", () => {
    setting.systemConfig!.allowChangeCmd = false;
    const result = checkInstanceAdvancedParams(makeConfig({ processType: "docker" }), false, "docker");
    expect(result).toEqual({});
  });

  it("allows admin regardless of allowChangeCmd and actualProcessType", () => {
    setting.systemConfig!.allowChangeCmd = false;
    const result = checkInstanceAdvancedParams(
      makeConfig({ processType: "general", startCommand: "node server.js" }),
      true,
      "general"
    );
    expect(result).toEqual({
      startCommand: "node server.js",
      updateCommand: "echo update",
      docker: {
        env: ["FOO=bar"]
      }
    });
  });

  it("normalizes non-array docker.env to null", () => {
    const result = checkInstanceAdvancedParams(
      makeConfig({ docker: { env: "FOO=bar" } as any }),
      false,
      "docker"
    );
    expect(result).toEqual({
      startCommand: "id",
      updateCommand: "echo update",
      docker: {
        env: null
      }
    });
  });
});
