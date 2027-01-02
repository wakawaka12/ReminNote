# ReminNote v2 Master Plan & Specification

> 状态：**ReminNote v2.0.0（M0–M3 全里程碑完成）**  
> 目标平台：**Windows 10 22H2 / Windows 11 x64**  
> 架构哲学：**单进程托盘常驻 · 复用成熟开源库 · 零自研协议 · 零过度防御抽象**

---

## 1. 产品定位与核心优势

ReminNote v2 是干净开源的 **「桌面防遗忘伴侣」**，专门治重度 PC 用户坐在电脑前最可惜的 3 种遗忘：

1. **防剧透追番雷达**：以 Bangumi Open API 为稳定主源（点菜式勾选 + 可选用户名/Token 同步）+ 熟肉延迟偏移（如 `+60 分钟`）+ 可选唤起外部播放器（如 Kazumi）或 Bangumi 网页 + `已看 +1`，赶在 B 站刷到搬运剧透前提醒你看番。
2. **零习惯拾光闪念**：全局热键 `Alt+Q` 秒记（纯文本 / URL / `Ctrl+V` 贴图 + 失焦保草稿），**零红点、不催整理**，靠桌面温和重温（`3 天前你想到过…`），只有三个极简出口：`转计划` / `归档为本地 Markdown（含 assets/）` / `划掉`。
3. **强感知防打扰计划**：全天 / 时间点 / 时间段 + 轻量重复（每天 / 工作日 / 每周）+ 熬夜换日边界（默认 `04:00`）+ 昨日未完一键顺延 + 全屏看番/打游戏绝不抢焦点（退出全屏 `3 秒` 后点亮气泡）。

### V1 明确不做红线
- 不做多进程 / 独立 Agent / 自定义 IPC 协议 / Candidate 迁移状态机
- 不做番茄钟 / 工时统计 / 看板 / 甘特图 / 多级子任务 / 复杂审计表
- 不做自建同步服务器 / 手机端 App（保持开放便携目录，为后续 WebDAV 与推送留口子）
- 不重复造视频播放器、番剧采集爬虫或评分社区

---

## 2. 自由悬浮 / 左右贴边半藏气泡 UI 规范

取消独立的「耳柄」与「多气泡列」，桌面平时仅存在 **1 颗 `56×56px` 圆形光学级毛玻璃气泡**（透明窗口 `96×96px`，可自由拖动到桌面任意位置）：

| 形态 | 停靠与偏移 | 视觉与交互规则 |
|---|---|---|
| **态 ① 自由浮球 / 左右半藏态**（默认右贴边） | 可自由拖放至屏幕任意位置（`free` 完整圆球）；距左/右边缘 `<= 56px` 松手自动吸附并半藏（`left` / `right` `translateX(±44%)`，有提醒 `±22%`） | 平时静息为柔和时钟 SVG + 微光描边；有提醒到达时直接切换为**番剧 3:4 封面圆形头像（珊瑚呼吸光环）**或**任务蓝铃铛（蓝色呼吸光环）**并微探；多条排队显示温和数字小胶囊。 |
| **态 ② 悬停展开 Acrylic 气泡卡** | 独立 `316×196px` 原生 Windows 11 Acrylic 窗口，`280ms` 悬停驻留展开，`260ms` 移开收起 | 根据气泡所在半屏自动向左或向右弹出：有提醒直接操作（`在 Kazumi 观看` / `标记完成` / `15m` / `1h`），无提醒展示真实待办、追番封面与双快捷按钮（`快速记录` / `展开侧边小窗 →`）。 |
| **态 ③ 完整侧边小窗** | **双击气泡**展开 `340px` 侧边小窗（跟随气泡停靠左右侧） | 气泡收起，展开完整日常小窗（日期与 `04:00 换日`、3 列概览、昨日未完、今日计划、今晚新番/补番、近期闪念、底部快录）；点顶栏「贴边」或向停靠边拖动超过 `64px` 缩回态 ①。 |

### 三套皮肤与视觉令牌
- **晨光浅色**（浅色清透）：任务蓝 `#2563EB` / 追番暖珊瑚 `#E05A47` / 闪念靛紫 `#6366F1`
- **深夜暗色**（深海护眼）：任务蓝 `#60A5FA` / 追番珊瑚 `#F07B68` / 闪念靛紫 `#818CF8`
- **暖暮追番夜**（暖调紫金）：琥珀金 `#F59E0B` / 珊瑚粉 `#FB7185` / 暮紫 `#C084FC`
- 全局硬规范：左侧语义色条统一 `3px`、海报比例统一 `3:4`、字号 `>= 11px`、时间/倒计时/集数统一 `tabular-nums`、全内联 Lucide 线性 SVG、默认热键 `Alt+Q`（冲突自动回退）、所有不可逆操作配 `5 秒` 可撤销提示条。

### 五类轻量窗口
1. **`bubbleOverlay`**：`96×96px` 透明置顶不抢焦窗口（`focusable: false`），空白区域 `setIgnoreMouseEvents(true, { forward: true })`，支持自由拖拽 + 左右边缘自动吸附半藏。
2. **`bubbleCard`**：`316×196px` 独立原生 Windows 11 Acrylic 快捷卡片窗口（`focusable: false`、`showInactive()`）。
3. **`sideWindow`**：`340px` 完整侧边小窗（原生 Acrylic/Mica）。
4. **`quickCapture`**：`560×244px` 居中快录浮窗（原生 Acrylic，`Alt+Q` 呼出，`Esc` / 失焦隐藏并保草稿，支持中文 IME 组合态防打断）。
5. **`mainWindow`**：`960×640` 后台管理主窗口，严格 4 页（`日程` / `灵感箱` / `追番雷达` / `设置与数据`）。

---

## 3. 技术栈与极简数据模型

- **框架**：`Electron` + `electron-vite` + `React 19` + `TypeScript` + `Tailwind CSS v4` + `lucide-react`
- **存储**：Electron 内置 `node:sqlite` `DatabaseSync`（零原生编译依赖，WAL 模式 + `foreign_keys = ON`），便携目录默认位于 `exe` 同级 `data/`：
  ```text
  data/
    reminnote.sqlite      # 5 张极简表：tasks / notes / anime_subscriptions / reminder_state / settings
    bangumi-schedule-cache.json # bangumi-data 12h 精确时刻缓存
    attachments/          # Ctrl+V 粘贴的截图 PNG
    notes/                # 归档标准 Markdown + assets/
    backups/              # 每日自动轮转快照（保留最近 14 份）
  ```
- **外部数据源**：Bangumi Open API v0（默认直连官方，支持通过本地 `endpoints.json` 配置可选反代回退）、`bangumi-data` 精简时刻表（默认 jsDelivr/unpkg，支持可选反代前置）、封面官方源（支持可选反代前缀）、网页官方跳转。
- **工具库**：`chrono-node`（自然语言时间解析）、`dayjs`（日期处理）、`vitest`（纯逻辑单测）、`electron-builder`（Windows 绿色便携打包）。

---

## 4. 前置 4 项高风险 Windows Spike（M0 核心验收）

| # | 验证项 | 实现方式 |
|---|---|---|
| S1 | Windows 11 原生毛玻璃 | `win.setBackgroundMaterial('acrylic' | 'mica' | 'none')` 实时切换对比 + 低版本降级 |
| S2 | 半藏贴边气泡 + 鼠标穿透 | `bubbleOverlay` 透明无框置顶 + 渲染层 `mouseenter/mouseleave` IPC 切换 `setIgnoreMouseEvents` + 双击展开 `sideWindow` + 右拖缩回 |
| S3 | 不抢焦提醒 + `Alt+Q` 全局热键 | `focusable: false` + `showInactive()` 确保不抢前台焦点；`globalShortcut.register('Alt+Q')` 秒弹快录并保草稿 |
| S4 | 真实全屏防打扰检测 | 调用 Windows 原生 `shell32.dll` `SHQueryUserNotificationState`；全屏期静默排队，退出全屏 `3 秒` 后点亮半藏气泡并播放柔和双音 |

---

## 5. 里程碑与演进路线

- **M0（已完成）**：本地封存 v1（`archive/v1-dotnet` / `v1-dotnet-archive`）、落盘 `SPEC.md`、极简 Electron 骨架、跑通 4 项 Windows 真机 Spike 与 3 套皮肤。
- **M1（已完成）**：接通 `node:sqlite` 5 表、自然语言实时预览录入、`Alt+Q`（含 `Ctrl+V` 贴图 + 中文 IME 防冲突）、自由拖拽/左右贴边半藏气泡与侧边小窗实时联动、熬夜换日 `04:00`、灵感转计划 & 归档 Markdown（含 `assets/`）。
- **M2（已完成）**：进程内提醒调度器、Snooze、重复任务自动滚动、免打扰时段、休眠/开机补弹汇总、5 秒撤销闭环。
- **M3（已完成）**：Bangumi 4 类收藏同步（支持可选反代 + 进度条）、`bangumi-data` 精确时刻、封面反代与 HTTPS 规范化、官方优先网页跳转、可选唤起外部播放器（如 Kazumi）+ `已看 +1` 双向写回、开机自启、每日自动备份与绿色便携打包。
- **V2.1（按需解锁，不提前写空壳）**：Kazumi 收藏只读导入、WebDAV 与手机推送/远程闪念、`.ics`/游戏活动雷达、可选隐形 AI 拆日程与闪念整理。
