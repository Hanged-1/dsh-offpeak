# Changelog

## [0.2.2] - 2026-12-23

### Changed

- 兼容 DSH 0.4.0-alpha.1：把 `engines.dsh` 从 `^0.3.0-rc.2` 扩到 `^0.3.0-rc.2 || ^0.4.0-alpha.1`，避免升级后因为 DSH 兼容性检查拒绝而无法加载；0.3.0-rc.5 也仍由原范围覆盖。
- 对照 0.4.0-alpha.1 升级指南确认：监听器已使用 `EventOptions` 的 `{ prepend: true }` 写法（不是被移除的布尔值简写），也没有使用已移除的 `agentCarrier`、`agent/request-error`、`parentAgentOptionsForDelegation` 等接口。`agent/pre-step`、`agent/created`、`agent/status`、`session/created`、`llm/stream` 的事件签名，以及 `sessionController.resolveAgent`、slot、command、webServer 的用法均未变化。

## [0.2.1] - 2026-12-22

### Fixed

- 峰时整轮停车在 DSH 重启后仍能在谷时续跑：没有 live agent 时通过 `sessionController.resolveAgent()` 恢复冷会话，不再只依赖内存定时器。
- 谷时残留的停车项立即恢复，不再被安排到下一个峰时开始时间；暂时拿不到服务或恢复失败时每 30 秒重试并保留记录。
- 边界触发时若 agent 正在跑另一个轮次，改为等 `agent/status` 回到 `idle`（并以 `whenIdle()` 兜底）后再续跑；并发触发使用 per-session claim，续跑提示和暂存输入只投递一次。
- 停车恢复优先按 live agent 的实际路由重新判断，切换到 `flat` 或不受管的模型时立即释放。
- 会话状态新增 `parking.blockedNow` / `parking.releaseAt` / `parking.state`；界面只在确实被峰时挡住时显示“等待至…”，谷时残留显示“谷时已到，正在恢复…”，恢复失败显示重试提示。

## [0.2.0] - 2026-12-17

### Added

- 峰时整轮停车（默认开启）：峰时在下一个安全步骤入口拒绝 `agent/pre-step`，轮次以 `blocked` 结束、agent 回到空闲；谷时发送续跑提示并重放峰时暂存的用户输入。
- 停车记录会持久化；DSH 重启或 agent 重新创建后仍能在谷时继续。
- 设置页新增“峰时整轮停车”开关；会话开关旁的状态改为“已停车 · 等待至 …”。
- 关闭该开关、总开关或会话开关会立即恢复已停车的轮次。

### Changed

- 已有 `llm/stream` 请求闸门保留，作为未经过 `agent/pre-step` 的模型调用的兜底；峰时整轮停车在模型输出和工具完成后生效，不会中途强断当前步骤。

### Fixed

- Web 路由和 `/offpeak` 命令的注册改为随插件 fiber 释放；升级到 0.2.0 时会清理旧版热重载遗留的重复前缀路由，避免重载后设置页仍由旧运行时响应。

## [0.1.1] - 2026-12-17

### Added

- `opencode-go` 的按模型峰谷支持：通过 `dsh-cost-meter` 的 `billingMode` 区分 `utc-peak` 与 `flat`，只拦 `utc-peak` 的 DeepSeek 模型，flat 模型直接放行。
- `opencode-go` 的 `utc-peak` 使用 UTC 周一至周五 01:00–04:00、06:00–10:00，不套用中国法定节假日。

### Fixed

- 回退到内置规则或读不到 `dsh-cost-meter` 时，不再误拦所有 `opencode-go` 模型；这类无法确认计费分类的路由会保持放行。
- `utc-peak` 不再错误继承全局 `peakWindows` 或 `peakEffectiveAt`，与 `dsh-cost-meter` 的 `tierFor()` 计费判断保持一致。
- 会话开关的状态提示会按最近一次请求的模型路由显示“峰时等待”或“不按峰谷计费”。

## [0.1.0] - 2026-12-14

### Added

- 每会话独立的“峰停谷续”开关，以及用于之后新建顶层会话的默认值设置。
- 模型请求闸门：峰时等待、不发出新请求；谷时用原请求、上下文和取消信号继续。
- 与 `dsh-cost-meter` 的峰谷规则联动；规则不可用或未知时放行并显示原因。
- 内置官方峰时窗口和 2026、2027 年法定节假日。
