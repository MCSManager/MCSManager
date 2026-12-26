import Koa from "koa";
import koaBody from "koa-body";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  currentUserUuid: "admin-uuid"
};

const mockDeleteInstance = vi.fn(async (_uuid: string) => {});
const mockGetUserByUuid = vi.fn((uuid: string) => ({
  uuid,
  userName: `user-${uuid}`
}));
const mockOperationLog = vi.fn();

vi.mock("../../i18n", () => ({
  $t: (key: string) => key
}));

vi.mock("../../middleware/permission", () => ({
  default: () => async (_ctx: Koa.ParameterizedContext, next: Function) => {
    await next();
  }
}));

vi.mock("../../service/passport_service", () => ({
  register: vi.fn(),
  getUserUuid: () => state.currentUserUuid
}));

vi.mock("../../service/user_service", () => ({
  default: {
    validatePassword: vi.fn(() => true),
    existUserName: vi.fn(() => false),
    getUserByUuid: (uuid: string) => mockGetUserByUuid(uuid),
    deleteInstance: (uuid: string) => mockDeleteInstance(uuid),
    getQueryWrapper: vi.fn()
  }
}));

vi.mock("../../service/operation_logger", () => ({
  getOperationLoggerOperator: () => ({ operator_ip: "127.0.0.1", operator_name: "admin" }),
  operationLogger: {
    log: (...args: any[]) => mockOperationLog(...args)
  }
}));

vi.mock("../../service/visual_data", () => ({
  default: {
    addRequestCount: vi.fn()
  }
}));

vi.mock("../../setting", () => ({
  systemConfig: {
    crossDomain: false
  }
}));

vi.mock("../../version", () => ({
  getVersion: () => "test"
}));

import { middleware as protocolMiddleware } from "../../middleware/protocol";
import manageUserRouter from "../manage_user_router";

function createApp() {
  const app = new Koa();
  app.use(koaBody({ parsedMethods: ["POST", "PUT", "PATCH", "DELETE"] }));
  app.use(protocolMiddleware);
  app.use(manageUserRouter.routes());
  app.use(manageUserRouter.allowedMethods());
  return app;
}

describe("DELETE /auth self-delete protection (#2380)", () => {
  beforeEach(() => {
    state.currentUserUuid = "admin-uuid";
    mockDeleteInstance.mockClear();
    mockGetUserByUuid.mockClear();
    mockOperationLog.mockClear();
  });

  it("rejects deleting the currently authenticated user", async () => {
    const res = await request(createApp().callback())
      .delete("/auth")
      .send(["admin-uuid"]);

    expect(res.status).not.toBe(200);
    expect(JSON.parse(res.text).data).toBe("TXT_CODE_router.user.cannotDeleteSelf");
    expect(mockDeleteInstance).not.toHaveBeenCalled();
  });

  it("rejects batch delete atomically when it includes the caller uuid", async () => {
    const res = await request(createApp().callback())
      .delete("/auth")
      .send(["other-uuid", "admin-uuid"]);

    expect(res.status).not.toBe(200);
    expect(JSON.parse(res.text).data).toBe("TXT_CODE_router.user.cannotDeleteSelf");
    expect(mockDeleteInstance).not.toHaveBeenCalled();
    expect(mockOperationLog).not.toHaveBeenCalled();
  });

  it("allows deleting another user", async () => {
    const res = await request(createApp().callback())
      .delete("/auth")
      .send(["other-uuid"]);

    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).data).toBe(true);
    expect(mockDeleteInstance).toHaveBeenCalledTimes(1);
    expect(mockDeleteInstance).toHaveBeenCalledWith("other-uuid");
  });

  it("rejects non-array request bodies", async () => {
    const res = await request(createApp().callback())
      .delete("/auth")
      .send({ uuid: "other-uuid" });

    expect(res.status).not.toBe(200);
    expect(JSON.parse(res.text).data).toBe("TXT_CODE_router.user.deleteFailure");
    expect(mockDeleteInstance).not.toHaveBeenCalled();
  });

  it("allows deleting another user when caller uuid is empty", async () => {
    state.currentUserUuid = "";
    const res = await request(createApp().callback())
      .delete("/auth")
      .send(["other-uuid"]);

    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).data).toBe(true);
    expect(mockDeleteInstance).toHaveBeenCalledTimes(1);
    expect(mockDeleteInstance).toHaveBeenCalledWith("other-uuid");
  });
});
