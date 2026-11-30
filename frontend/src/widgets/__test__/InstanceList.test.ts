// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { Input, Pagination } from "ant-design-vue";
import { expect, it, vi } from "vitest";
import type { LayoutCard } from "@/types";
import InstanceList from "@/widgets/InstanceList.vue";

const getInstances = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/services/apis", async () => {
  const { ref } = await import("vue");
  return {
    remoteNodeList: () => ({
      execute: async () => {},
      state: ref([{ uuid: "node-1", ip: "localhost", available: true }]),
      isLoading: ref(false)
    }),
    remoteInstances: () => ({
      execute: getInstances,
      state: ref({ data: [], maxPage: 4, allTags: [] }),
      isLoading: ref(false)
    })
  };
});
vi.mock("@/services/apis/instance", () => ({}));
vi.mock("@/hooks/useInstance", () => ({ TYPE_UNIVERSAL: "universal" }));
vi.mock("@/hooks/useScreen", () => ({ useScreen: () => ({ isPhone: false }) }));
vi.mock("@/components/fc", () => ({ openMarketDialog: vi.fn() }));
vi.mock("@/config/router", () => ({ router: { push: vi.fn() } }));
vi.mock("@/lang/i18n", () => ({ t: (key: string) => key }));
vi.mock("@/tools/validator", () => ({ reportErrorMsg: vi.fn() }));
vi.mock("@/widgets/instance/InstanceLine.vue", () => ({ default: {} }));
vi.mock("@/widgets/instance/Shortcut.vue", () => ({ default: {} }));

it("requests page one when searching by instance name after changing pages", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn()
  }));
  const wrapper = mount(InstanceList, {
    props: { card: { title: "Instances" } as LayoutCard },
    global: { stubs: { ATable: true, ADropdown: true } }
  });

  try {
    await flushPromises();
    const pagination = wrapper.getComponent(Pagination);
    pagination.vm.$emit("update:current", 3);
    pagination.vm.$emit("change", 3, 20);
    expect(getInstances).toHaveBeenLastCalledWith({
      params: expect.objectContaining({ page: 3, instance_name: "" })
    });

    await wrapper.getComponent(Input).get("input").setValue("test-instance");
    expect(getInstances).toHaveBeenLastCalledWith({
      params: expect.objectContaining({ page: 1, instance_name: "test-instance" })
    });
    expect(pagination.props("current")).toBe(1);
  } finally {
    wrapper.unmount();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});
