import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import toml from "smol-toml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProcessConfig } from "../process_config";

describe("ProcessConfig TOML editor", () => {
  let directory: string;
  let filePath: string;
  let config: ProcessConfig;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "mcsm-process-config-"));
    filePath = join(directory, "velocity.toml");
    config = new ProcessConfig({
      fileName: "velocity.toml",
      path: filePath,
      type: "toml",
      info: null,
      redirect: ""
    });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("makes parsed integers JSON-safe without losing precision", () => {
    writeFileSync(
      filePath,
      [
        "port = 25577",
        "",
        "[limits]",
        "maximum = 9223372036854775807",
        "minimum = -9223372036854775808",
        "values = [1.5, 2]",
        ""
      ].join("\n")
    );

    const editorData = JSON.parse(JSON.stringify(config.read()));
    expect(editorData).toEqual({
      port: "<__long__>25577",
      limits: {
        maximum: "<__long__>9223372036854775807",
        minimum: "<__long__>-9223372036854775808",
        values: ["<__float__>1.5", "<__long__>2"]
      }
    });

    config.write(editorData);
    expect(JSON.parse(JSON.stringify(config.read()))).toEqual(editorData);
  });

  it("round-trips exponent and nonfinite float values", () => {
    writeFileSync(filePath, "values = [1e-9, 1e+25, inf, -inf, nan]\n");

    const editorData = JSON.parse(JSON.stringify(config.read()));
    expect(editorData).toEqual({
      values: [
        "<__float__>1e-9",
        "<__float__>1e+25",
        "<__float__>Infinity",
        "<__float__>-Infinity",
        "<__float__>NaN"
      ]
    });

    config.write(editorData);
    const saved = toml.parse(readFileSync(filePath, "utf-8"), { integersAsBigInt: true });
    expect(saved.values).toEqual([1e-9, 1e25, Infinity, -Infinity, NaN]);
  });

  it("restores numeric types in tables whose constructor is a regular option", () => {
    config.write({
      server: {
        constructor: "velocity",
        maximum: "<__long__>9223372036854775807",
        multiplier: "<__float__>2.0"
      }
    });

    const saved = toml.parse(readFileSync(filePath, "utf-8"), { integersAsBigInt: true });
    expect(saved.server).toEqual({
      constructor: "velocity",
      maximum: 9223372036854775807n,
      multiplier: 2
    });
  });
});
