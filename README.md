# 峰停谷续（dsh-offpeak）

给每个会话一个“峰停谷续”开关。开关打开时，DeepSeek 官方路由的**新模型调用**在峰时被挂起，不会发出请求；到达谷时后用原请求、原上下文、原取消信号自动继续。

更新记录见 [CHANGELOG.md](CHANGELOG.md)。

## 安装与入口

把 `https://github.com/Hanged-1/dsh-offpeak` 作为插件源安装到自己的 DSH profile 并启用。命令行安装示例（profile 名按你的环境替换）：

```sh
dsh plugin --profile desktop add github:Hanged-1/dsh-offpeak
```

安装这个仓库为 bundle 并启用后：

- **会话开关**：输入框工具行左侧的“峰停谷续”滑动开关。开关旁直接显示“谷时 · 已开启”“峰时等待至 14:00”或“总开关关闭”，不用靠悬停提示猜状态。子代理页修改的是所属顶层会话的开关。
- **插件设置**：侧栏 **插件 → 峰停谷续**。进入插件页后点右上角的“打开峰停谷续设置”可直接滚到设置区；这里设置总开关、新会话默认值、峰谷规则来源和“放行当前等待”。
- **斜杠命令**：`/offpeak` 查看当前会话状态，`/offpeak on` / `/offpeak off` 打开或关闭当前会话的开关。

安装后总开关默认关闭，不会改变任何模型调用。打开总开关后，只有会话开关打开的会话才受管。

## 设置页

| 选项 | 行为 |
|---|---|
| **启用峰停谷续** | 全局总开关。关闭会立即放行所有正在等待的模型调用；重新打开后按各会话自己的开关恢复。 |
| **新会话默认开启** | 只应用于安装后新建的顶层会话。已有会话、用户改过的开关和安装前的旧会话不会被追改。 |
| **峰谷规则来源** | `自动` 优先使用 dsh-cost-meter，读不到时回退到内置官方规则；也可固定只使用其中一个来源。状态区还会显示当前来源、北京时间窗口、规则覆盖期和下一次变化时间。 |
| **放行当前等待** | 只放行现在已经等待的模型调用，不关闭闸门，之后的新调用仍受管。 |

## 峰时到底发生什么

闸门挂在 DSH 的 `llm/stream` 瀑布上，在适配器收到调用之前判断：

- 受管 `provider` 默认是 `deepseek-official`、`deepseek-account` 和 `opencode-go`；其他路由不受影响。`opencode-go` 内再按 dsh-cost-meter 的模型 `billingMode` 筛一层：`utc-peak` 的 DeepSeek 模型才拦，`flat` 的非峰谷模型照常放行。
- 规则来源为“内置官方规则”，或“自动”读不到 dsh-cost-meter 而回退内置时，**不管理 `opencode-go`**：拿不到模型级的 `billingMode` 就无法区分哪些是 flat，不能套用 DeepSeek 官方日历。
- 只有主开关和该会话的开关都开着，并且当前峰谷规则判定为峰时才等待。
- 已经发出的流不打断，仍会正常完成；迟到的工具和本地任务也不归这个闸门管。
- 等待中按停止会撤销等待，**不会补发**。关闭会话开关或全局总开关会立即放行该调用。
- 等待只存在当前进程里。关闭 DSH 会丢失等待，下次需要重新发起；本版本没有持久化的“谷时任务队列”或“整轮停车”。

`opencode-go` 的峰时是 UTC 周一至周五 01:00–04:00、06:00–10:00，对应北京时间 09:00–12:00、14:00–18:00；**它不套用中国大陆法定节假日**——即使内置官方规则把当天算作谷时，它的 DeepSeek 模型仍按峰价计费。这个差异来自 dsh-cost-meter 里对应模型的 `billingMode: utc-peak`；`billingMode: flat` 的 GLM、Kimi 等模型不受管。`utc-peak` 的窗口是固定 UTC 窗口，不继承费用插件里给 DeepSeek 全局设置的 `peakWindows` / `peakEffectiveAt`。

峰时前 30 秒就停止放行新调用，谷时开始 30 秒后才放行，以减少本机时钟误差与请求传输造成的边界误判。切换时刻由同一个规则核心计算，界面只展示宿主返回的下一次变化时间。

## 峰谷规则

### 内置官方规则

- 北京时间（`Asia/Shanghai`），周一至周五 **09:00–12:00、14:00–18:00** 为峰时。
- 周末与国务院公布的法定节假日全天为谷时。调休上班的周末仍是谷时。
- 内置 2026、2027 年法定节假日日期；规则覆盖到 **2027-12-31**。超出覆盖日期时不再猜测，模型调用放行并显示提示。

数据来源：

- [国务院办公厅关于 2026 年部分节假日安排的通知](https://www.gov.cn/zhengce/content/202511/content_7047090.htm)
- [国务院办公厅关于 2027 年部分节假日安排的通知](https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm)
- [DeepSeek 模型 & 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

### 联动 dsh-cost-meter

规则来源为“自动”或“只使用 dsh-cost-meter”时，本插件通过 `ctx.get('costMeter').getState()` 的公开状态读取 `config`：

- 使用它的 `peakEnabled`、`peakWindows`、`peakHolidays`、`peakEffectiveAt`；
- 按实际 provider / 模型匹配 `config.prices.providers`、`providers.<id>.models`、`models` 与 `custom` 中的 `peakWindows`、`peakHolidays`、`peakSchedule` 与 `billingMode`：没有显式覆盖时 `utc-peak` 用固定 UTC 工作日窗口（不套用节假日和全局生效时间），`deepseek-peak` 使用官方口径，`flat` 表示该模型不按峰谷计费、在提供方允许列表内也会放行；
- 不读费用账本、占额数据或凭据，也不直接导入它的内部文件；
- 它关闭“启用峰谷计价”时，联动模式不会擅自拦截；规则会在后台约每分钟刷新，也可以打开设置页刷新。

自动模式在费用插件缺失或读取出错时回退到内置规则，并在设置页标出。`dsh-cost-meter` 是可选依赖；没有它时内置规则仍可用于 DeepSeek 官方路由，但不会管理 `opencode-go`。

## 状态与故障

- 规则不可用、未知或超出覆盖范围时，放行并显示原因，不能让所有模型调用无声卡死。
- 状态保存在 `$DSH_HOME/offpeak/state.json`（只含设置、会话开关布尔值，以及安装时间）。写入使用临时文件加改名。
- 插件卸载时解除监听并放行被它挂起的调用，不会留下无人管理的等待。
- 配置是运行时设置，不修改 profile 的 `cordis.patch.yml`。

## 开发与测试

无运行时依赖，纯 ESM：

```sh
node --test test/*.test.mjs
node --check index.js && node --check client.js
```

已用当前 DSH `0.3.0-rc.2` 的 `llm/stream`、`session/created` 事件与客户端插槽注册；`engines.dsh` 声明为 `^0.3.0-rc.2`。版本升级后先跑单元测试，再在一个非必要会话里打开总开关和该会话开关确认 UI 与等待行为。
