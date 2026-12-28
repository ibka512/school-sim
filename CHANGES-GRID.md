# CHANGES-GRID.md（T2.6 建筑直达 + XY 坐标作息表 + 卡片拖拽拉伸）

本轮严格在 **390×844 手机竖屏、单手拇指** 约束下，按用户原话删掉底部 Tabbar，把排课与作息全面升级为「**上方事件卡片库 + 中间偏下 XY 坐标作息表 + 自由拖放 / 纵向拉伸 / 缩放**」。全程**未修改 `src/engine/*` 与 `config/*.json`**，未引入 npm 依赖或后端，**暂未推送线上**。

## 一、新操作 vs 旧操作对照

| 维度 | 旧版（T2.5） | 新版（T2.6） |
| --- | --- | --- |
| 底部导航 | 常驻 5 分区底部 Tab 栏（58px + 安全区） | **彻底删除底部 Tabbar**（DOM/CSS/JS 全清理）；拆成**校园主视图 / 「作息表设置」视图**两个互斥全屏视图，**调作息表时不再显示上方的学校地图**，工作区占满 708px，点 `‹ 校园` 返回 |
| 建筑直达 | 点击建筑弹出快捷操作卡片并跳对应 Tab | 教学楼 / 操场 → 进入「作息表设置」全屏视图（地图隐藏）；厕所 / 宿舍 → 「厕所宿舍 · 下阶段开放（T3）」提示抽屉；食堂 → 「食堂菜单 · 下阶段开放（T4）」；校门 → 「手机与安检 · 下阶段开放（T5）」 |
| 公文与局务入口 | 底部「公文」Tab + 顶栏「详情」 | 顶栏「详情」抽屉内新增 **「红头公文留档（N 条）」** 大按钮入口，突发红头公文仍从底部滑出（点遮罩不可关，必须点印章红「阅知签字」） |
| 作息与课表视图 | 星期切换条 + 4 张时段区块卡（凌晨/上午/下午/晚间） | **XY 坐标作息表**（占 390×844 屏高 **47.9%**，404px）：X 轴周一至周日 7 等分（`一 二 三 四 五 六 日`），Y 轴 00:00–24:00 共 1440 分钟（**1 分钟小刻度 + 45 分钟大刻度，32 大格整数平分**） |
| 排课方式 | 点时段卡 → 底部预设抽屉 / 展开单小时微调 | **上方事件卡片库**（课程卡：语文、数学、英语、体育、美术、自习；休息卡只有一张**空闲**，睡觉/午休/娱乐三卡已合并为「空闲」，均 ≥44px 高、无限模板不消耗），**按住直接拖入坐标轴**生成真实卡片 |
| 调整时间与时长 | 只能按整小时格替换 | **坐标系内自由拖动**（可跨天跨时刻移动，拖出坐标轴外松手 = 删除）；卡片底部 **拉伸手柄**（可视双横线 ≥28px、触控热区 ≥44px 高）上下拖动改时长，**1 分钟吸附、最短 15 分钟**，实时显示浮动时长标签（如 `2小时19分`）；轻点卡片弹出底部编辑抽屉（`−15/−1/+1/+15` 微调、换科、删除） |
| 缩放与可读性 | 固定视图 | 支持 **`[七天总览 | 单日放大]`** 分段切换 + **`[− | 45分/1分 | +]`** 刻度缩放 + **双指捏合缩放** Y 轴密度；单日放大自动显示 **1 分钟小刻度**（`data-tick-mode="1m"`），空白处单指 `touch-action: pan-y` 滚动与卡片 `touch-action: none` 拖拽互不打架 |
| 批量操作 | 4 个底部抽屉按钮 | 坐标表底端保留 **`复制整周` / `复制指定天` / `清空`** 3 个大按钮，沿用 T2.5 底部滑出确认抽屉 |

## 二、坐标卡片 → 引擎 `timetable[7][24]` 映射口径

实现文件：[schedule-grid-model.js](file:///Users/zhou/Projects/school-sim-web/src/ui/schedule-grid-model.js)

1. **双态同步**：前端维护独立分钟级卡片数组 `scheduleCards`（持久化至 `localStorage['school-sim-web:cards:v1']`），每次拖入、移动、拉伸、删除、复制、清空后调用 `cardsToTimetable(nextCards)` 映射出 `7×24` 小时格，再仅对变化格派发引擎既有 `SET_TIMETABLE_CELL`。
2. **默认首月基准零偏差**：初始 `cardsFromTimetable(createDefaultWeekTimetable())` 再 `cardsToTimetable(...)` 与 T1 默认课表逐格完全一致，首月 **¥25,450** 现金流基准不受影响。
3. **分钟级 majority 占比规则**：对每个自然小时 `[h×60, (h+1)×60)`，累加所有覆盖该小时的卡片分钟数：
   - **占比最多者胜出**（如 40m 语文 + 20m 数学 → 该小时为 `'chinese'`）。
   - **时长打平时**，数组索引更大（后排/后拖入）的卡片胜出。
   - **单张 45 分钟卡片**（如 `08:00–08:45` 数学）覆盖该小时唯一科目 → 该小时映射为 `'math'`。
4. **休息卡映射**：唯一休息卡 `free`（空闲）映射 `'empty'`（空闲/未排课时段），保持引擎合法科目枚举；默认课表里原有的 `sleep` 时段在坐标表上同样显示为没排活动（空闲），首月基准逐格不变。

## 三、保留的自由度清单

- **零拦截重叠排布**：两张及以上卡片时段重叠时仅标半透明印章红边框与轻微抖动（态势栏显示 `重叠N处·照常`），**绝不阻止添加、移动或拉伸**。
- **极端排课照跑**：全周 7 天 24 小时全排数学（如 1440 分钟数学卡复制整周）或全塞进 `00:00–06:00` 凌晨区均正常提交，并真实触发单日同科 ≥8 节衰减/教师疲劳、夜班费 ×1.8（+¥765）、生物钟偏移与 `EV24` / `EV26` / `EV27`。
- **无一键重置**：仍无「一键恢复正常学校」按钮，仅顶栏「详情」抽屉最底部保留二次确认的「重开新局」。
- **调试接口保留并扩充**：保留 `window.__game` 原全部 8 个方法（`getState / setCell / setSpeed / advanceDays / triggerEvent / pressTab / getModalText / getDanmaku`），`setCell` 自动同步画布卡片，`pressTab` 路由至对应直达操作/抽屉，并新增 `getScheduleCards()`、`setGridViewMode(mode, day)`、`getGridInfo()`。

## 四、未做范围（留待 T3–T7）

- **T3**：厕所与宿舍 2.5 倍建筑特写拆建抽屉、单件拆卖残值与缺失基础件 100% 原价补建。
- **T4**：核心 8 原料食堂配方盘、¥600 差额账本结算、弃餐衰减与秋老虎反转。
- **T5**：P0/P2/P4 手机管控与两步门洞锚点部署 SEC1 金属安检门及排队拥堵模拟。
- **T6–T7**：宿敌县一中月度双校四柱揭榜、救火公文、Day 10/40 突击视察与 PNG 成绩单。
- **上线状态**：按指令**本轮暂不推线上**，待审阅截图点头后再发布。

## 五、自测与 390×844 无头实测证据

- **单元测试**：`cd /Users/zhou/Projects/school-sim-web && node --test` → **21/21 全绿**（原 16 项 + 新增 `tests/schedule-grid.test.js` 5 项：45m/1m 刻度换算、7 天 X 轴映射、卡片拉伸 1m 吸附/最短 15m 与 CRUD、卡片↔`timetable` majority 往返、重叠不拦截与全周/午夜极端排布触发 `EV26`/`EV27`）。
- **390×844 系统 Chromium 实测**（`is_mobile=True, has_touch=True, device_scale_factor=2`）：
  - `console_errors: []`、`page_errors: []`、`failed_requests: []`
  - `tabCount: 0`（无底部 Tabbar）、`scrollWidth: 390`、`gridWrapH: 404`（占 844px 屏高 **47.9%**）、`tickMode: "45m"`（33 个刻度线 = 32 大格）
  - 建筑直达：厕所 → `厕所宿舍 · 下阶段开放（T3）`；食堂 → `食堂菜单 · 下阶段开放（T4）`；校门 → `手机与安检 · 下阶段开放（T5）`；教学楼 → `教学楼 · 已进入作息表设置`
  - 拖拽数学卡：卡片数 `75 → 76`，拖拽中幽灵与落点预览正常显示，落点 `day=5, startMin=356, durationMin=45`
  - 拉伸数学卡：底部手柄下拖 `durationMin: 45 → 139`（2小时19分，按 1 分钟吸附）
  - 单日放大：`tickMode: "1m"`、`pxPerMin: "2.40"`、`scrollWidth: 390`，清晰显示 1 分钟小刻度与重叠红框提示
  - 复制整周：`allDaysEqual: true`；顶栏详情含 `红头公文留档` 入口；`EV24` 红头公文底部滑出、点遮罩不关、点 `阅知签字` 正常关闭
- **截图目录**：`/Users/zhou/Projects/agy-runs/20261227-school-sim-grid/screenshots/`
  - `01-main-overview.png`（首屏总览，无底部 Tabbar）
  - `02-building-sheet-t3.png`（厕所建筑直达 T3 提示抽屉）
  - `03-dragging-math.png`（从卡片库拖数学卡入坐标轴中）
  - `04-after-resize.png`（拉伸数学卡至 2小时19分 + 重叠红框提示）
  - `05-single-day-zoom.png`（单日放大 + 1 分钟小刻度标尺）
  - `06-event-modal-bottom.png`（EV24 红头公文底部滑出签字抽屉）
- **真机待验项**：双指捏合缩放手感、iOS Safari / Android Chrome 刘海与底部安全区（`env(safe-area-inset-*)`）、真实手指在 390px 屏幕上的拖拽/拉伸跟手度仍需真机复核。

## 六、后续增补（按周 2026-12-27 晚两轮口头修改）

1. **三张休息卡合并为一张「空闲」卡**（`src/ui/schedule-grid-model.js`、`src/ui/layout.css`、`src/main.js`、`tests/schedule-grid.test.js`）
   - 删除 `sleep`（睡觉）/`nap`（午休）/`play`（娱乐）三张模板，新增单一 `free`「空闲」模板（`engineSubject: 'empty'`，默认时长 45 分钟）。
   - `cardsFromTimetable` 把引擎默认课表里的 `sleep` 与 `empty` 小时统一视为空闲（不生成卡片）；`cardsToTimetable` 中「空闲」映射回 `'empty'`；默认课表除 `sleep→empty` 外其余格完全一致，首月 ¥25,450 基准与引擎公式零改动。
   - 卡片库颜色改为单色 `--sub-free: #DCE3D5`，操场提示文案改为「体育/空闲」。
2. **调作息表时隐藏学校地图：校园主视图 / 作息表编辑视图双全屏切换**（`index.html`、`src/ui/layout.css`、`src/ui/schedule-grid.js`、`src/main.js`、`src/map/campus-canvas.js`）
   - `#app-shell[data-screen]` 默认 `campus`：地图撑满顶栏与底栏之间全部高度（390×844 实测 `708px`，Canvas 同步重测为 `780×1416px @2x`）；「作息表设置」工作区不渲染显示（`display:none`）。
   - 点教学楼或操场 → 切到 `timetable` 视图：`.campus-stage` 隐藏（**屏幕上方不再出现学校地图**），工作区占满 `708px`，坐标画布可视高度由约 404px 增至 **478px**；工作区顶控制条最左新增 `‹ 校园` 返回按钮（`data-act="backCampus"`），点击回到校园主视图并重新测量 Canvas。
   - 首次进入 `timetable` 时 `scheduleGrid.onShow()` 重新渲染并把滚动条定位到 06:00 顶部（避免隐藏挂载时 `scrollTop` 丢失）。
   - 食堂 / 校门 / 厕所宿舍的下阶段提示抽屉关闭按钮改为「知道了，返回校园」，关闭后仍留在校园主视图；`window.__game` 新增 `getScreen()`、`setScreen('campus' | 'timetable')`。
   - 顶控制条宽度重排（返回键 + 分段切换 + 态势摘要 + 缩放），390px 下不溢出；夜间态摘要缩短为 `夜班+¥765` 以完整显示不截断。
3. **验证**：`node --test` **22/22 全绿**（新增 `campus map and timetable editor are separate full-height screens` 静态守护测试）；ego-browser 390×844 实测初始 `screen=campus`、地图 `708px`、点教学楼后 `campus-stage display=none` 且 `planner-dock 708px`、`gridScrollTop=223`、回校园后地图恢复 `780×1416px`、点食堂弹出 T4 抽屉且 `screen=campus`、`scrollWidth=390`、无 console 报错。截图：`work/screen-campus.png`、`work/screen-timetable.png`、`work/screen-campus-sheet.png`。

## 浏览器实机手感修复（2026-12-28）

根据 390×844 有头 Chromium 实机走查报告（`/Users/zhou/Projects/agy-runs/20261228-school-sim-browser-qa/out/report.md`），在不改 `src/engine/*`、`config/*.json` 及首月 `¥25,450` 基准的前提下，修掉全部 5 项手感/无障碍问题（**未 commit / 未 push，待审阅后决定是否上线**）：

1. **拖卡防提前上滚**（`src/ui/schedule-grid-model.js`、`src/ui/schedule-grid.js`）
   - 新增纯函数 `computeAutoScrollDelta`，仅当指针真正进入 `.xy-grid-scroll` 矩形内部才滚动；模板拖卡需先进入网格主体后才开启顶部边缘上滚。
   - **修前 vs 修后**：拖「数学」穿过表头时 `scrollTop` 漂移 **90px（223→133）** → **0px（223→223）**，不再误拉出凌晨夜班红标。
2. **高频触控按钮补齐 ≥44×44px**（`src/ui/layout.css`、`src/ui/schedule-grid.js`）
   - 补齐 `−`/`+` 缩放、返回 `‹ 校园`、`七天总览`/`单日放大`、总览表头星期按钮、单日星期标签 `一..日`、底部 `复制整周`/`复制指定天`/`清空`、校园墙 `展开`、流速 `暂停/1x/2x/4x`。
   - 单日放大视图隐藏冗余的 `.xy-grid-header`，由 `44px` 星期标签直接接管。
   - **修前 vs 修后**：缩放 `30×34` → **`44×44`**、星期标签 `50.9×32` → **`50.9×44`**、返回 `47.1×34` → **`48×44`**、分段 `63×34`/`62×34` → **`57×44`/`56×44`**、整周操作高 `37` → **`44`**、展开高 `38` → **`44`**、流速高 `40` → **`44`**、表头最小高 `25` → **`44`**；34 个控件全部 `≥44×44px`、零重叠、`scrollWidth=390`；画布可视高周视图 **457px** / 单日 **453px**（均 ≥440px）。
3. **拉伸热区不越界 + 窄列时长不截断**（`src/ui/layout.css`、`src/ui/schedule-grid-model.js`、`src/ui/schedule-grid.js`）
   - `.xy-card` 改为 `overflow: hidden`；`.xy-resize-handle::after` 移除负 `bottom: -16px`，统一 `bottom: 0`（短卡 `<44px` 收敛为底部 `10px`），杜绝覆盖下一张卡顶部；拉伸时叠加滚动偏移补偿。
   - 新增纯函数 `formatCompactDurationLabel`，七天总览窄列显示 `3h26m` / `2h` / `45分`，单日视图保留完整中文（如 `07:00–08:00 · 1小时`）。
   - **修前 vs 修后**：手柄向下越界 `16px` → **`0px`（`bottom: 0`）**，真触控点击周二连排第 2 张卡顶部打开「编辑卡片 · 数学」且第 1 张卡时长不变（`60→60`）；拉长 206 分钟文案从 `3小...` → **`3h26m`（完整可读，无溢出）**。
4. **关闭抽屉/弹窗消掉 `aria-hidden` 焦点警告**（`src/ui/modals.js`）
   - 新增 `releaseFocusInside`，关闭前先 `blur()` 内部焦点并尝试把焦点还原给触发元素，隐藏根容器同步切换 `inert=true`。保留红头公文点遮罩不可关、必须点「阅知签字」规则。
   - **修前 vs 修后**：`console_warnings: 2` → **`0`**。
5. **卡片库第二行提示语收短，两行齐平**（`src/ui/schedule-grid.js`、`src/ui/layout.css`）
   - 提示语由折 4 行的 `拖入下表排课/拉底边改时长` 收为单行 `拖入排课 · 拉底边改时长`，第二行栅格改为 `1fr : 5fr`。
   - **修前 vs 修后**：「空闲」卡高 **60px**（与第一行 44px 不齐） → **`44px`（与第一行齐平，无裁切）**。

- **复测证据**：
  - `cd /Users/zhou/Projects/school-sim-web && node --test`：**24/24 全绿**（新增 `formatCompactDurationLabel`/`computeAutoScrollDelta` 单元测试及拉伸手柄/弹窗 `inert` 静态守护测试；首月 `¥25,450` 现金流基准测试通过）。
  - 有头 Chromium（`153.0.7978.0`，`390×844`，DSF 2，`is_mobile=True`，`has_touch=True`）复测 9 步 + 5 项修复检查全 **PASS**；`console_errors=0`、`console_warnings=0`、`page_errors=0`、`failed_requests=0`。
  - 报告与截图目录：`/Users/zhou/Projects/agy-runs/20261228-school-sim-touch-fix/out/`（含 `report.md`、`metrics.json`、`browser_test.py`、`screenshots/00..10.png`）。
