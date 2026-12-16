# Changelog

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
