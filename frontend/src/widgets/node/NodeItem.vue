<script setup lang="ts">
import CardPanel from "@/components/CardPanel.vue";
import IconBtn from "@/components/IconBtn.vue";
import NodeSimpleChart from "@/components/NodeSimpleChart.vue";
import { GLOBAL_INSTANCE_UUID } from "@/config/const";
import { useAppRouters } from "@/hooks/useAppRouters";
import { useLayoutCardTools } from "@/hooks/useCardTools";
import { useOverviewInfo, type ComputedNodeInfo } from "@/hooks/useOverviewInfo";
import { getCurrentLang, t } from "@/lang/i18n";
import {
  connectNode,
  getDaemonUpgradeInfo,
  upgradeDaemon,
  type IUpgradeInfo
} from "@/services/apis";
import { arrayFilter } from "@/tools/array";
import { pickLocalizedNotes } from "@/tools/localizedNotes";
import { reportErrorMsg } from "@/tools/validator";
import { hasVersionUpdate } from "@/tools/version";
import type { LayoutCard } from "@/types";
import {
  BlockOutlined,
  CheckCircleOutlined,
  CloudServerOutlined,
  CloudUploadOutlined,
  CodeOutlined,
  FolderOpenOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  SettingOutlined
} from "@ant-design/icons-vue";
import { message, Modal } from "ant-design-vue";
import { parse } from "marked";
import sanitizeHtml from "sanitize-html";
import { computed, defineProps, h, onMounted, ref, watch, type FunctionalComponent } from "vue";
import NodeDetailDialog from "./NodeDetailDialog.vue";

const nodeDetailDialog = ref<InstanceType<typeof NodeDetailDialog>>();

const props = defineProps<{
  item?: ComputedNodeInfo;
  card?: LayoutCard;
}>();

const { state: AllDaemonData } = useOverviewInfo();

const itemDaemonId = ref<string>();
const specifiedDaemonVersion = computed(() => AllDaemonData.value?.specifiedDaemonVersion);

const remoteNode = computed(() => {
  const myDaemon = AllDaemonData.value?.remote.find((node) => {
    return node.uuid === itemDaemonId.value;
  });
  return myDaemon ?? props.item;
});

if (props.card) {
  const { getMetaOrRouteValue } = useLayoutCardTools(props.card);
  const daemonId = getMetaOrRouteValue("daemonId");
  if (daemonId) {
    itemDaemonId.value = daemonId;
  }
}

const tryConnectNode = async (uuid: string, showMsg = true) => {
  const { execute } = connectNode();
  try {
    await execute({
      params: {
        uuid: uuid
      }
    });
    if (showMsg) message.success(t("TXT_CODE_7f0c746d"));
  } catch (error: any) {
    reportErrorMsg(t("TXT_CODE_6a365d01"));
  }
};

// Self-update the daemon: download the latest package and overlay it. The new
// build only takes effect after a manual daemon restart (no auto-restart).
const triggerDaemonUpdate = (uuid: string) => {
  const prompt = t("TXT_CODE_AUTOUPDATE_DAEMON_CONFIRM");
  const notes = daemonUpdateAvailable.value ? daemonUpdateNotes.value : undefined;
  const notesLabel = t("TXT_CODE_AUTOUPDATE_WEB_NOTES");
  const notesHtml = notes
    ? sanitizeHtml(parse(notes), {
        allowedTags: [
          "h2",
          "h3",
          "h4",
          "p",
          "ul",
          "ol",
          "li",
          "strong",
          "em",
          "code",
          "pre",
          "br",
          "blockquote"
        ],
        allowedAttributes: {}
      })
    : undefined;
  Modal.confirm({
    title: t("TXT_CODE_AUTOUPDATE_DAEMON_BTN"),
    centered: true,
    width: notes ? 540 : undefined,
    icon: notes ? null : undefined,
    content: notesHtml
      ? h("div", [
          h("p", { class: "daemon-update-note-prompt" }, prompt),
          h("div", { class: "daemon-update-notes" }, [
            h("div", { class: "daemon-update-notes-label" }, [
              h("span", notesLabel),
              h("code", `v${daemonUpgradeInfo.value?.onlineVersion}`)
            ]),
            h("div", {
              role: "region",
              "aria-label": notesLabel,
              tabindex: 0,
              class: "daemon-update-notes-content",
              innerHTML: notesHtml
            })
          ])
        ])
      : prompt,
    okText: t("TXT_CODE_AUTOUPDATE_BTN_OK"),
    cancelText: t("TXT_CODE_AUTOUPDATE_BTN_CANCEL"),
    onOk: async () => {
      try {
        const { execute } = upgradeDaemon();
        const res = await execute({ params: { uuid } });
        if (res.value?.started) {
          // Update files are applied on disk; ask the operator to restart the
          // daemon manually for the new version to take effect.
          Modal.success({
            content: t("TXT_CODE_AUTOUPDATE_DAEMON_STARTED", { v: res.value?.onlineVersion })
          });
        } else {
          message.info(res.value?.message || t("TXT_CODE_AUTOUPDATE_ALREADY_LATEST"));
        }
      } catch (error: any) {
        reportErrorMsg(error?.message ? error.message : t("TXT_CODE_AUTOUPDATE_DAEMON_FAILED"));
      }
    }
  });
};

const { toPage } = useAppRouters();

// Upgrade availability of this daemon according to the update manifest
// (updateSourceUrl). Drives the yellow "Update Daemon" button + its tooltip.
const daemonUpgradeInfo = ref<IUpgradeInfo>();

const daemonUpdateAvailable = computed(() =>
  Boolean(remoteNode.value?.available && daemonUpgradeInfo.value?.updateAvailable)
);

// Release notes of the online version, matched against the current panel
// language (falls back to English when that locale is missing).
const daemonUpdateNotes = computed(() =>
  pickLocalizedNotes(daemonUpgradeInfo.value?.onlineNotes, getCurrentLang())
);

// Keep the tooltip short so it cannot cover the update button.
const daemonUpdateTip = computed(() => {
  if (!daemonUpdateAvailable.value) return undefined;
  return t("TXT_CODE_AUTOUPDATE_DAEMON_UPDATE_TIP", {
    v: daemonUpgradeInfo.value?.onlineVersion ?? ""
  });
});

const refreshDaemonUpgradeInfo = async () => {
  const uuid = remoteNode.value?.uuid;
  if (!uuid || !remoteNode.value?.available) return;
  try {
    const { execute } = getDaemonUpgradeInfo();
    daemonUpgradeInfo.value = (await execute({ params: { uuid } })).value;
  } catch (error: any) {
    // silent: keep last known state
  }
};

const detailList = (node: ComputedNodeInfo) => [
  {
    title: t("TXT_CODE_f52079a0"),
    value: `${node.ip}:${node.port}`
  },
  {
    title: t("TXT_CODE_7c0b7608"),
    value: node.available ? t("TXT_CODE_823bfe63") : t("TXT_CODE_66ce073e"),
    warn: node.available === false,
    success: node.available === true,
    warnText: t("TXT_CODE_1c2efd38")
  },
  {
    title: t("TXT_CODE_3d602459"),
    value: node.instanceStatus
  },

  {
    title: t("TXT_CODE_3d0885c0"),
    value: node.platformText
  },
  {
    title: t("TXT_CODE_81634069"),
    value: node.version,
    success: !hasVersionUpdate(specifiedDaemonVersion.value, node.version),
    warn: hasVersionUpdate(specifiedDaemonVersion.value, node.version) && node.available,
    warnText: t("TXT_CODE_e520908a")
  },
  {
    title: "Daemon ID",
    value: node.uuid,
    onlyCopy: true
  }
];

interface NodeOperation {
  title: string;
  icon: FunctionalComponent;
  // eslint-disable-next-line no-unused-vars -- type param name
  click: (node: ComputedNodeInfo) => void;
  condition?: () => boolean;
  warning?: boolean;
  tooltip?: string;
}

const nodeOperations = computed(() =>
  arrayFilter<NodeOperation>([
    {
      title: t("TXT_CODE_ae533703"),
      icon: FolderOpenOutlined,
      click: (item: ComputedNodeInfo) => {
        const daemonId = item.uuid;
        const instanceId = GLOBAL_INSTANCE_UUID;
        toPage({
          path: "/instances/terminal/files",
          query: {
            daemonId,
            instanceId
          }
        });
      },
      condition: () => remoteNode.value!.available
    },
    {
      title: t("TXT_CODE_524e3036"),
      icon: CodeOutlined,
      click: (item: ComputedNodeInfo) => {
        const daemonId = item.uuid;
        const instanceId = GLOBAL_INSTANCE_UUID;
        toPage({
          path: "/instances/terminal",
          query: {
            daemonId,
            instanceId
          }
        });
      },
      condition: () => remoteNode.value!.available
    },
    {
      title: t("TXT_CODE_e6c30866"),
      icon: BlockOutlined,
      click: (item: ComputedNodeInfo) => {
        const daemonId = item.uuid;
        toPage({
          path: "/node/image",
          query: {
            daemonId
          }
        });
      },
      condition: () => remoteNode.value!.available
    },
    {
      title: t("TXT_CODE_AUTOUPDATE_DAEMON_BTN"),
      icon: CloudUploadOutlined,
      click: (item: ComputedNodeInfo) => {
        triggerDaemonUpdate(item.uuid);
      },
      condition: () => remoteNode.value!.available,
      // Yellow icon + version tooltip when the manifest advertises a
      // newer daemon version.
      warning: daemonUpdateAvailable.value,
      tooltip: daemonUpdateTip.value
    },
    {
      title: t("TXT_CODE_f8b28901"),
      icon: ReloadOutlined,
      click: async (node: ComputedNodeInfo) => {
        await tryConnectNode(node.uuid);
      },
      condition: () => !remoteNode.value!.available
    },
    {
      title: t("TXT_CODE_b5c7b82d"),
      icon: SettingOutlined,
      click: (node: ComputedNodeInfo) => {
        nodeDetailDialog.value?.openDialog(node, node.uuid);
      }
    }
  ])
);

onMounted(() => {
  refreshDaemonUpgradeInfo();
});

// Overview data is polled every few seconds: once the daemon restarts on a new
// version (after a self-update) the version below changes, so refresh the
// upgrade info then and the update icon disappears.
watch(
  () => [remoteNode.value?.version, remoteNode.value?.available] as const,
  () => refreshDaemonUpgradeInfo()
);
</script>

<template>
  <div style="height: 100%" class="container">
    <CardPanel style="height: 100%">
      <template #title>
        <div class="flex-center">
          <span :class="{ 'color-danger': !remoteNode?.available }">
            <CloudServerOutlined />
            {{ remoteNode?.remarks || remoteNode?.ip }}
          </span>
        </div>
      </template>
      <template v-if="remoteNode" #operator>
        <span
          v-for="operation in nodeOperations"
          :key="operation.title"
          size="default"
          class="mr-2"
        >
          <IconBtn
            :icon="operation.icon"
            :title="operation.title"
            :warning="operation.warning"
            :tooltip="operation.tooltip"
            @click="remoteNode && operation.click(remoteNode)"
          ></IconBtn>
        </span>
      </template>
      <template v-if="remoteNode" #body>
        <a-row :gutter="[24, 0]" class="mt-2">
          <a-col
            v-for="detail in detailList(remoteNode)"
            :key="detail.title + detail.value"
            :span="6"
          >
            <a-typography-paragraph>
              <div :title="detail.onlyCopy ? detail.value : ''">
                {{ detail.title }}
              </div>

              <div v-if="detail.onlyCopy">
                <a-typography-text :copyable="{ text: detail.value ?? '' }"></a-typography-text>
              </div>
              <div v-else style="font-size: 13px">
                <a-tooltip v-if="detail.warn && detail.value">
                  <template #title>
                    {{ detail.warnText }}
                  </template>
                  <span class="color-danger"><InfoCircleOutlined /> {{ detail.value }}</span>
                </a-tooltip>
                <span v-else-if="detail.success">
                  <span class="color-success"><CheckCircleOutlined /> {{ detail.value }}</span>
                </span>
                <span v-else style="white-space: pre-wrap">{{
                  String(detail.value ?? "").trim() ? detail.value : "--"
                }}</span>
              </div>
            </a-typography-paragraph>
          </a-col>
        </a-row>
        <NodeSimpleChart
          class="mt-8"
          :cpu-usage="remoteNode.cpuInfo ?? ''"
          :mem-usage="remoteNode.memText ?? ''"
          :cpu-data="remoteNode.cpuChartData ?? []"
          :mem-data="remoteNode.memChartData ?? []"
        />
      </template>
    </CardPanel>
  </div>
  <NodeDetailDialog ref="nodeDetailDialog"></NodeDetailDialog>
</template>

<style lang="scss" scoped>
.search-input {
  transition: all 0.4s;
  text-align: center;
  width: 50%;
}

@media (max-width: 992px) {
  .search-input {
    transition: all 0.4s;
    text-align: center;
    width: 100% !important;
  }
}

.search-input:hover {
  width: 100%;
}
</style>

<style lang="scss">
.daemon-update-note-prompt {
  margin: 12px 0 16px;
}
.daemon-update-notes {
  border: 1px solid var(--color-gray-5);
  border-radius: 8px;
  background: var(--color-gray-2);
}
.daemon-update-notes-label {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--color-gray-5);
  font-weight: 600;
  font-size: 13px;
}
.daemon-update-notes-label code {
  color: var(--color-gray-7);
  font-weight: 500;
}
.daemon-update-notes-content {
  box-sizing: border-box;
  max-height: clamp(4.5rem, calc(100dvh - 21rem), 44vh);
  padding: 12px 14px;
  overflow-y: auto;
  overflow-wrap: anywhere;
  scrollbar-color: var(--color-gray-7) var(--color-gray-3);
  scrollbar-gutter: stable;
  font-size: 13px;
  line-height: 1.55;
  h2 {
    color: var(--color-gray-7);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  h3,
  h4 {
    font-size: 14px;
    font-weight: 650;
    margin: 14px 0 5px;
  }
  h2,
  p,
  ul,
  ol {
    margin: 0 0 8px;
  }
  ul,
  ol {
    padding-inline-start: 18px;
  }
  li + li {
    margin-top: 4px;
  }
  > :last-child {
    margin-bottom: 0;
  }
  pre {
    white-space: pre-wrap;
  }
}
</style>
