<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import {
  checkProxy,
  createAccount,
  deleteAccount,
  getAccounts,
  getConfig,
  getLogs,
  runAllAccounts,
  runSingleAccount,
  updateAccount,
  updateConfig,
} from "./api.js";

const loading = ref(false);
const savingConfig = ref(false);
const runningAll = ref(false);
const proxyChecking = ref(false);
const errorMessage = ref("");
const successMessage = ref("");
const proxyCheckResult = ref(null);
const proxyCheckError = ref(null);
const activeTab = ref("accounts");
const runningAccountIds = ref([]);

const dashboard = reactive({
  config: {
    notional: "100",
    scheduleTime: "09:00",
  },
  scheduler: {
    running: false,
    nextRunAt: null,
  },
});

const form = reactive({
  id: "",
  label: "",
  apiKey: "",
  secret: "",
  enabled: true,
  proxyEnabled: false,
  proxyHost: "127.0.0.1",
  proxyPort: "",
});

const accounts = ref([]);
const logs = ref([]);
const isEditing = computed(() => Boolean(form.id));
const successfulTradeLogs = computed(() =>
  logs.value.filter((log) => log.type === "account" && log.status === "success"),
);
const successfulTradeStats = computed(() => {
  const accountIds = new Set();
  const byAccount = new Map();

  for (const log of successfulTradeLogs.value) {
    if (log.accountId) {
      accountIds.add(log.accountId);
    }

    const key = log.accountId || log.accountLabel || "unknown";
    const current = byAccount.get(key) ?? {
      accountLabel: log.accountLabel || "未命名账号",
      count: 0,
      latestFinishedAt: null,
      latestSymbol: "",
    };

    current.count += 1;
    if (!current.latestFinishedAt || new Date(log.finishedAt) > new Date(current.latestFinishedAt)) {
      current.latestFinishedAt = log.finishedAt;
      current.latestSymbol = log.symbol || "";
    }
    byAccount.set(key, current);
  }

  const accountRows = [...byAccount.values()].sort((first, second) => {
    if (second.count !== first.count) {
      return second.count - first.count;
    }
    return new Date(second.latestFinishedAt ?? 0) - new Date(first.latestFinishedAt ?? 0);
  });

  return {
    total: successfulTradeLogs.value.length,
    accountCount: accountIds.size,
    latestFinishedAt: successfulTradeLogs.value[0]?.finishedAt ?? null,
    accountRows,
  };
});

const chineseDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function resetMessages() {
  errorMessage.value = "";
  successMessage.value = "";
}

function clearProxyCheck() {
  proxyCheckResult.value = null;
  proxyCheckError.value = null;
}

function formatDateTime(value, emptyText = "暂无") {
  if (!value) {
    return emptyText;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return emptyText;
  }

  return chineseDateFormatter.format(parsed);
}

function formatSchedulerState(running) {
  return running ? "执行中" : "空闲";
}

function formatRunStatus(status, fallback = "暂无") {
  const mapping = {
    success: "成功",
    error: "失败",
    partial: "部分成功",
    running: "执行中",
    idle: "空闲",
  };

  return mapping[status] ?? fallback;
}

function formatEnabledStatus(enabled) {
  return enabled ? "已启用" : "已停用";
}

function formatNetworkMode(account) {
  return account.proxy.enabled ? `${account.proxy.host}:${account.proxy.port}` : "直连本机网络";
}

function formatProxyFlag(value) {
  if (value === true) {
    return "是";
  }
  if (value === false) {
    return "否";
  }
  return "未知";
}

function formatProxyErrorKind(kind) {
  const mapping = {
    html_response: "返回 HTML 页面",
    network_error: "网络错误",
    timeout: "请求超时",
    http_error: "HTTP 错误",
    invalid_json: "JSON 格式错误",
    unknown_error: "未知错误",
  };

  return mapping[kind] ?? "未知错误";
}

function isAccountRunning(accountId) {
  return runningAccountIds.value.includes(accountId);
}

function startAccountRun(accountId) {
  if (!runningAccountIds.value.includes(accountId)) {
    runningAccountIds.value = [...runningAccountIds.value, accountId];
  }
}

function finishAccountRun(accountId) {
  runningAccountIds.value = runningAccountIds.value.filter((id) => id !== accountId);
}

function validateProxyFields() {
  if (!form.proxyEnabled) {
    throw new Error("请先启用 SOCKS5 代理。");
  }

  const port = Number.parseInt(form.proxyPort, 10);
  if (!form.proxyHost.trim()) {
    throw new Error("代理主机不能为空。");
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("代理端口必须是 1 到 65535 之间的整数。");
  }
}

function validateAccountForm() {
  if (!form.label.trim()) {
    throw new Error("账号名称不能为空。");
  }
  if (!isEditing.value && !form.apiKey.trim()) {
    throw new Error("API Key 不能为空。");
  }
  if (!isEditing.value && !form.secret.trim()) {
    throw new Error("Secret 不能为空。");
  }
  if (form.proxyEnabled) {
    validateProxyFields();
  }
}

function resetForm() {
  form.id = "";
  form.label = "";
  form.apiKey = "";
  form.secret = "";
  form.enabled = true;
  form.proxyEnabled = false;
  form.proxyHost = "127.0.0.1";
  form.proxyPort = "";
  clearProxyCheck();
}

function editAccount(account) {
  activeTab.value = "accounts";
  form.id = account.id;
  form.label = account.label;
  form.apiKey = "";
  form.secret = "";
  form.enabled = account.enabled;
  form.proxyEnabled = account.proxy.enabled;
  form.proxyHost = account.proxy.host || "127.0.0.1";
  form.proxyPort = account.proxy.port || "";
  clearProxyCheck();
}

async function refresh() {
  loading.value = true;
  try {
    const [configPayload, accountPayload, logPayload] = await Promise.all([getConfig(), getAccounts(), getLogs()]);
    dashboard.config.notional = configPayload.config.notional;
    dashboard.config.scheduleTime = configPayload.config.scheduleTime;
    dashboard.scheduler.running = configPayload.scheduler.running;
    dashboard.scheduler.nextRunAt = configPayload.scheduler.nextRunAt;
    accounts.value = accountPayload.accounts;
    logs.value = logPayload.logs;
  } finally {
    loading.value = false;
  }
}

async function saveDashboard() {
  resetMessages();
  savingConfig.value = true;
  try {
    const payload = await updateConfig({
      notional: dashboard.config.notional,
      scheduleTime: dashboard.config.scheduleTime,
    });
    dashboard.config.notional = payload.config.notional;
    dashboard.config.scheduleTime = payload.config.scheduleTime;
    dashboard.scheduler.nextRunAt = payload.nextRunAt;
    successMessage.value = "全局调度配置已保存。";
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    savingConfig.value = false;
  }
}

async function testProxy() {
  resetMessages();
  clearProxyCheck();
  proxyChecking.value = true;
  try {
    validateProxyFields();
    const payload = await checkProxy({
      enabled: true,
      host: form.proxyHost,
      port: form.proxyPort,
    });
    proxyCheckResult.value = payload.ipInfo;
    successMessage.value = "SOCKS5 代理测试成功。";
  } catch (error) {
    proxyCheckError.value = {
      message: error.message,
      kind: error.kind ?? "unknown_error",
      statusCode: error.statusCode ?? null,
      responseSnippet: error.responseSnippet ?? "",
      isHtml: error.isHtml ?? false,
      url: error.url ?? "",
    };
    errorMessage.value = error.message;
  } finally {
    proxyChecking.value = false;
  }
}

async function submitAccount() {
  resetMessages();
  try {
    validateAccountForm();
    const payload = {
      label: form.label,
      apiKey: form.apiKey,
      secret: form.secret,
      enabled: form.enabled,
      proxy: {
        enabled: form.proxyEnabled,
        host: form.proxyHost,
        port: form.proxyPort,
      },
    };

    if (isEditing.value) {
      await updateAccount(form.id, payload);
      successMessage.value = "账号已更新。";
    } else {
      await createAccount(payload);
      successMessage.value = "账号已创建。";
    }

    resetForm();
    await refresh();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function removeAccount(id) {
  resetMessages();
  try {
    await deleteAccount(id);
    successMessage.value = "账号已删除。";
    if (form.id === id) {
      resetForm();
    }
    await refresh();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function runAll() {
  resetMessages();
  runningAll.value = true;
  try {
    await runAllAccounts();
    successMessage.value = "已完成启用账号的手动执行。";
    await refresh();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    runningAll.value = false;
  }
}

async function runOne(id) {
  if (isAccountRunning(id)) {
    return;
  }

  resetMessages();
  startAccountRun(id);
  try {
    await runSingleAccount(id);
    successMessage.value = "该账号已完成手动执行。";
    await refresh();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    finishAccountRun(id);
  }
}

onMounted(async () => {
  try {
    await refresh();
  } catch (error) {
    errorMessage.value = error.message;
  }
});
</script>

<template>
  <main class="page">
    <section class="hero">
      <div>
        <p class="eyebrow">Rho 本地调度面板</p>
        <h1>多账号 Funding 自动化执行与本地 SOCKS5 路由管理。</h1>
        <p class="hero-copy">
          API Key 和 Secret 保存在后端，账号按顺序串行执行，每个账号都可以绑定自己的本地 SOCKS5 端口。</p>
      </div>
      <div class="hero-panel">
        <div class="metric">
          <span>下次执行时间</span>
          <strong>{{ formatDateTime(dashboard.scheduler.nextRunAt, "未安排") }}</strong>
        </div>
        <div class="metric">
          <span>后端状态</span>
          <strong>{{ formatSchedulerState(dashboard.scheduler.running) }}</strong>
        </div>
      </div>
    </section>

    <section class="status-bar">
      <p v-if="errorMessage" class="status error">{{ errorMessage }}</p>
      <p v-if="successMessage" class="status success">{{ successMessage }}</p>
      <p v-if="loading" class="status neutral">正在加载最新后端状态...</p>
    </section>

    <section class="panel scheduler-panel">
      <div class="panel-head">
        <div>
          <p class="eyebrow">调度配置</p>
          <h2>全局设置</h2>
        </div>
        <button class="primary" :disabled="runningAll" @click="runAll">
          {{ runningAll ? "执行中..." : "执行全部启用账号" }}
        </button>
      </div>

      <div class="scheduler-grid">
        <label class="field">
          <span>统一下单金额</span>
          <input v-model="dashboard.config.notional" type="text" placeholder="100" />
        </label>

        <label class="field">
          <span>每日执行时间</span>
          <input v-model="dashboard.config.scheduleTime" type="time" />
        </label>
      </div>

      <button class="secondary" :disabled="savingConfig" @click="saveDashboard">
        {{ savingConfig ? "保存中..." : "保存调度配置" }}
      </button>
    </section>

    <section class="panel tabs-panel">
      <div class="tabs-header">
        <button
          class="tab-button"
          :class="{ 'tab-button-active': activeTab === 'accounts' }"
          @click="activeTab = 'accounts'"
        >
          账号管理
        </button>
        <button
          class="tab-button"
          :class="{ 'tab-button-active': activeTab === 'logs' }"
          @click="activeTab = 'logs'"
        >
          日志
        </button>
      </div>

      <div v-if="activeTab === 'accounts'" class="tab-content">
        <div class="panel-head">
          <div>
            <p class="eyebrow">账号管理</p>
            <h2>{{ isEditing ? "编辑账号" : "新增账号" }}</h2>
          </div>
          <button class="ghost" @click="resetForm">清空表单</button>
        </div>

        <div class="form-grid">
          <label class="field">
            <span>账号名称</span>
            <input v-model="form.label" type="text" placeholder="主账号" />
          </label>
          <label class="field">
            <span>API Key</span>
            <input
              v-model="form.apiKey"
              type="text"
              :placeholder="isEditing ? '留空则保持当前 API Key 不变' : '请输入 API Key'"
            />
          </label>
          <label class="field">
            <span>Secret</span>
            <input
              v-model="form.secret"
              type="password"
              :placeholder="isEditing ? '留空则保持当前 Secret 不变' : '请输入 Secret'"
            />
          </label>
          <label class="field checkbox">
            <input v-model="form.enabled" type="checkbox" />
            <span>启用定时执行</span>
          </label>
          <label class="field checkbox">
            <input v-model="form.proxyEnabled" type="checkbox" />
            <span>使用本地 SOCKS5 代理</span>
          </label>
          <label class="field">
            <span>代理主机</span>
            <input v-model="form.proxyHost" type="text" placeholder="127.0.0.1" :disabled="!form.proxyEnabled" />
          </label>
          <label class="field">
            <span>代理端口</span>
            <input v-model="form.proxyPort" type="text" placeholder="42007" :disabled="!form.proxyEnabled" />
          </label>
        </div>

        <div class="proxy-tools">
          <button class="ghost" :disabled="proxyChecking" @click="testProxy">
            {{ proxyChecking ? "检测中..." : "测试 SOCKS5 代理" }}
          </button>
          <p class="proxy-hint">通过 IP2Location 查询当前代理出口 IP，确认该 SOCKS5 是否可用。</p>
        </div>

        <div v-if="proxyCheckResult" class="proxy-result">
          <h3>代理检测结果</h3>
          <p>出口 IP：{{ proxyCheckResult.ip || "未知" }}</p>
          <p>
            国家/地区：{{ proxyCheckResult.countryName || "未知" }}
            {{ proxyCheckResult.countryCode ? `(${proxyCheckResult.countryCode})` : "" }}
          </p>
          <p>省州：{{ proxyCheckResult.regionName || "未知" }}</p>
          <p>城市：{{ proxyCheckResult.cityName || "未知" }}</p>
          <p>ISP：{{ proxyCheckResult.isp || "未知" }}</p>
          <p>ASN：{{ proxyCheckResult.asn || "未知" }}</p>
          <p>是否代理出口：{{ formatProxyFlag(proxyCheckResult.isProxy) }}</p>
        </div>

        <div v-if="proxyCheckError" class="proxy-result proxy-result-error">
          <h3>代理检测失败</h3>
          <p>错误类型：{{ formatProxyErrorKind(proxyCheckError.kind) }}</p>
          <p>状态码：{{ proxyCheckError.statusCode ?? "无" }}</p>
          <p>是否检测到 HTML：{{ formatProxyFlag(proxyCheckError.isHtml) }}</p>
          <p v-if="proxyCheckError.url">请求地址：{{ proxyCheckError.url }}</p>
          <p>错误说明：{{ proxyCheckError.message }}</p>
          <div v-if="proxyCheckError.responseSnippet" class="proxy-snippet">
            <strong>响应片段</strong>
            <pre>{{ proxyCheckError.responseSnippet }}</pre>
          </div>
        </div>

        <button class="primary" @click="submitAccount">
          {{ isEditing ? "更新账号" : "创建账号" }}
        </button>

        <div class="tab-list-scroll">
          <div class="account-list">
            <article v-for="account in accounts" :key="account.id" class="account-card">
              <div>
                <h3>{{ account.label }}</h3>
                <p>{{ account.apiKeyMasked }}</p>
                <p>SOCKS5：{{ formatNetworkMode(account) }}</p>
              </div>
              <div class="account-meta">
                <span :class="['pill', account.enabled ? 'pill-live' : 'pill-off']">
                  {{ formatEnabledStatus(account.enabled) }}
                </span>
                <span :class="['pill', account.latestRun?.status === 'error' ? 'pill-error' : 'pill-live']">
                  {{ formatRunStatus(account.latestRun?.status) }}
                </span>
                <p class="run-note">{{ account.latestRun?.message || "暂无执行日志。" }}</p>
                <p class="run-note">最近执行：{{ formatDateTime(account.latestRun?.finishedAt) }}</p>
              </div>
              <div class="actions">
                <button class="ghost" @click="editAccount(account)">编辑</button>
                <button class="ghost" :disabled="isAccountRunning(account.id)" @click="runOne(account.id)">
                  {{ isAccountRunning(account.id) ? "执行中..." : "立即执行" }}
                </button>
                <button class="danger" @click="removeAccount(account.id)">删除</button>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div v-else class="tab-content">
        <div class="panel-head">
          <div>
            <p class="eyebrow">运行日志</p>
            <h2>最近执行结果</h2>
          </div>
        </div>

        <div class="log-stats-grid">
          <div class="log-stat">
            <span>交易成功次数</span>
            <strong>{{ successfulTradeStats.total }}</strong>
          </div>
          <div class="log-stat">
            <span>成功账号数</span>
            <strong>{{ successfulTradeStats.accountCount }}</strong>
          </div>
          <div class="log-stat">
            <span>最近成功时间</span>
            <strong>{{ formatDateTime(successfulTradeStats.latestFinishedAt) }}</strong>
          </div>
        </div>

        <div v-if="successfulTradeStats.accountRows.length" class="success-summary">
          <div v-for="row in successfulTradeStats.accountRows" :key="row.accountLabel" class="success-summary-row">
            <div>
              <strong>{{ row.accountLabel }}</strong>
              <p>最近标的：{{ row.latestSymbol || "未知" }} · {{ formatDateTime(row.latestFinishedAt) }}</p>
            </div>
            <span class="pill pill-live">{{ row.count }} 次成功</span>
          </div>
        </div>
        <p v-else class="empty-note">最近日志中暂无交易成功记录。</p>

        <div class="tab-list-scroll">
          <div class="log-list">
            <article v-for="log in logs" :key="log.id" class="log-item">
              <div>
                <strong>{{ log.accountLabel || "批量执行" }}</strong>
                <p>{{ log.message || `${formatRunStatus(log.status)} 路 ${formatDateTime(log.finishedAt)}` }}</p>
              </div>
              <span :class="['pill', log.status === 'error' ? 'pill-error' : 'pill-live']">
                {{ formatRunStatus(log.status) }}
              </span>
            </article>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>
