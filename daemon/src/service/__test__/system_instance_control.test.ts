import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("../system_instance", () => ({ default: {} }));
vi.mock("../../entity/instance/instance", () => ({ default: class Instance {} }));
vi.mock("../log", () => ({ default: { info: vi.fn() } }));

const cwd = process.cwd();
let tmpDir: string;
let tasks: typeof import("../system_instance_control").default;
let storage: typeof import("../../common/system_storage").default;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-schedule-test-"));
  process.chdir(tmpDir);
  storage = (await import("../../common/system_storage")).default;
  tasks = (await import("../system_instance_control")).default;
});

afterAll(() => {
  process.chdir(cwd);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const task = (instanceUuid: string, name: string) => ({
  instanceUuid,
  name,
  time: "3600",
  type: 1,
  count: -1,
  action: undefined,
  payload: undefined,
  actions: []
});

it.each([
  ["scheduled", "invalid..name"],
  ["invalid/instance", "backup"]
])("rejects an invalid storage key before starting a timer (%s, %s)", (instanceUuid, name) => {
  expect(() => tasks.registerScheduleJob(task(instanceUuid, name))).toThrow();
  expect(tasks.listScheduleJob(instanceUuid)).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["", "nested/name", "invalid..name", "bad\0name"])(
  "rejects an invalid task name (%j) before calling storage delete",
  (name) => {
    const deleteFromStorage = vi.spyOn(storage, "delete");
    expect(() => tasks.deleteScheduleTask("scheduled", name)).toThrow();
    expect(deleteFromStorage).not.toHaveBeenCalled();
  }
);

it("cancels the scheduled timer even if deletion from disk fails", () => {
  tasks.registerScheduleJob(task("disk-error", "backup"));
  expect(vi.getTimerCount()).toBe(1);
  vi.spyOn(storage, "delete").mockImplementationOnce(() => {
    throw new Error("disk unavailable");
  });

  expect(() => tasks.deleteScheduleTask("disk-error", "backup")).toThrow("disk unavailable");
  expect(tasks.listScheduleJob("disk-error")).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});
