import fs from "node:fs/promises";
import path from "node:path";
import { beforeAll, expect, it } from "vitest";
import { createInstance, ensureOwner, requestPanel, world } from "../lib";

let uuid: string;
let cwd: string;

beforeAll(async () => {
  uuid = await createInstance("mod-file-operations");
  world.instance.uuid = uuid;
  await ensureOwner("u1", world.key);

  cwd = path.join(world.workDir, "daemon", "data", "InstanceData", uuid);
  await Promise.all(
    ["mods", "plugins"].map((dir) => fs.mkdir(path.join(cwd, dir), { recursive: true }))
  );
});

const target = () => ({ daemonId: world.daemonId, uuid });
const session = () => ({ cookie: world.u1.cookie, token: world.u1.token });

async function listPaths(file: string): Promise<string[]> {
  const res = await requestPanel({
    method: "GET",
    path: "/mod/list",
    ...session(),
    query: { ...target(), search: file }
  });
  expect(res.status).toBe(200);
  return res.data.mods.map((mod: { path: string }) => mod.path);
}

async function operate(action: "toggle" | "delete", fileName: string) {
  const res = await requestPanel({
    method: "POST",
    path: `/mod/${action}`,
    ...session(),
    body: { ...target(), fileName }
  });
  expect(res.status, String(res.data)).toBe(200);
  expect(res.data).toBe(true);
}

it("toggles and deletes the selected plugin while preserving a same-name mod", async () => {
  const file = "shared.jar";
  const mod = path.join(cwd, "mods", file);
  const plugin = path.join(cwd, "plugins", file);
  await Promise.all([fs.writeFile(mod, "mod"), fs.writeFile(plugin, "plugin")]);

  const listed = await listPaths(file);
  expect(listed.sort()).toEqual(["mods/shared.jar", "plugins/shared.jar"]);
  await operate("toggle", listed[1]);
  await expect(fs.stat(plugin)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readFile(plugin + ".disabled", "utf8")).toBe("plugin");
  expect(await fs.readFile(mod, "utf8")).toBe("mod");

  const disabled = (await listPaths(file + ".disabled"))[0];
  expect(disabled).toBe("plugins/shared.jar.disabled");
  await operate("delete", disabled);
  await expect(fs.stat(plugin + ".disabled")).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readFile(mod, "utf8")).toBe("mod");
});

it.skipIf(process.platform === "win32")(
  "accepts a listed POSIX filename with a literal backslash",
  async () => {
    const file = "release\\candidate.jar";
    const plugin = path.join(cwd, "plugins", file);
    await fs.writeFile(plugin, "plugin");
    const [listed] = await listPaths(file);
    expect(listed).toBe(`plugins/${file}`);

    await operate("toggle", listed);
    expect(await fs.readFile(plugin + ".disabled", "utf8")).toBe("plugin");
    const [disabled] = await listPaths(file + ".disabled");
    expect(disabled).toBe(listed + ".disabled");
    await operate("delete", disabled);
    await expect(fs.stat(plugin + ".disabled")).rejects.toMatchObject({ code: "ENOENT" });
  }
);
