# school-sim-web

《校领导模拟器》竖屏 9:16 网页版（零 npm 依赖、零外部 CDN、零构建步骤，原生 HTML/CSS/ES Modules + Canvas 2D）。

## 本地启动游玩

```bash
cd /Users/zhou/Projects/school-sim-web
python3 -m http.server 8765
```

浏览器打开：`http://127.0.0.1:8765/`（建议在桌面端直接查看居中 `390×844` 竖屏画框，或用手机/浏览器设备模拟打开）。

## 目录结构

```text
school-sim-web/
├── index.html                   # 9:16 竖屏入口
├── DESIGN.md                    # 配色、字号、间距、触控红线与动效规范
├── package.json                 # "type": "module"，零依赖
├── config/                      # 数值与事件配置 JSON（未改动 T1 基准）
│   ├── balance.json
│   ├── events.json
│   ├── policies.json
│   └── sandbox-rules.json
├── src/
│   ├── main.js                  # 主循环、自动存档、Tab 切换、window.__game
│   ├── engine/                  # 纯函数引擎（Node 与浏览器共用）
│   │   ├── rng.js
│   │   ├── formulas.js          # 既有公式 + 课表边际衰减/夜班费/生物钟偏移
│   │   ├── state.js             # createInitialState + 默认 7×24 课表
│   │   ├── events.js            # T2 前 10 条事件与 7 天滑动窗口评估
│   │   └── sim.js               # applyAction 扩展 + stepDay（保持 T1 兼容）
│   ├── map/
│   │   └── campus-canvas.js     # 纯代码像素校园 + 20 个像素块小人 + 气泡
│   └── ui/
│       ├── layout.css           # 米黄宣纸公文风 + 印章红主题
│       ├── topbar.js            # 顶栏、流速按钮、局务菜单与重开确认
│       ├── timetable.js         # 单日两列 24h 大卡课表、8 画笔、作息滑块
│       ├── danmaku.js           # 校园墙双轨弹幕（可收起、点击跳 Tab）
│       └── modals.js            # 红头公文弹窗队列与签字
└── tests/
    ├── inertia.test.js          # T1：RNG 与非对称惯性公式
    ├── month1-cashflow.test.js  # T1：首月 30 天现金流基准对账
    ├── soak.test.js             # T1：180 天随机压测
    └── ui-smoke.test.js         # T2：课表/夜班/事件/弹幕/弹窗/静态资源校验
```

## 运行测试

```bash
cd /Users/zhou/Projects/school-sim-web && node --test
```

## 已实现功能（T1 + T2）

- **T1 底座**：首月 30 天基准 `Day29=¥450 / Day30=¥25,450`、非对称满意度惯性、180 天压测。
- **T2 竖屏主界面**：
  - 固定顶栏（红头方章、资金与日收支、满意度表情、天数时钟、距拨款、`[暂停][1x][2x][4x]`、局务菜单与「重开新局」二次确认）。
  - 俯视 Canvas 像素校园：教学楼、操场、宿舍楼、食堂、厕所（小得离谱）、校门，20 个纯代码像素块小人按课表走动并冒气泡，支持点击建筑跳 Tab，午夜排课教学楼亮灯。
  - 校园墙弹幕流：从 `config/events.json` 抽吐槽滚动，可收起，点击可跳转对应规划 Tab。
  - 单日两列 24h 大卡课表：8 种画笔选刷涂格、复制到整周/复制到指定天/清空当天、起床/熄灯/午休滑块；接入单日同科 `≥8` 节边际衰减与教师疲劳、午夜 `00:00–06:00` 排课夜班费 `×1.8`（满 6 节 `+¥765/天`）、生物钟偏移 `Shift_bio`。
  - 前 10 条事件（`EV01、EV03、EV05、EV07、EV11、EV24、EV25、EV26、EV27、EV32`）自动检测、红头公文弹窗排队签字。
  - `localStorage` 自动存档（每次 `stepDay` 自动存），**无局内一键重置按钮**。

## 调试接口（`window.__game`，界面不显示）

- `getState()`、`setCell(day, hour, subject)`、`setSpeed(n)`、`advanceDays(n)`、`triggerEvent(id)`、`pressTab(name)`、`getModalText()`、`getDanmaku()`。

## 本轮未做 / 留给后续（T3–T7）

- **T3**：2.5 倍建筑特写拆件抽屉（厕所/宿舍拆卖残值、100% 补建计价、施工粉尘）。
- **T4**：核心 8 原料食堂配方盘（差额账本、弃餐衰减、维生素 4 折、Day 22–24 秋老虎）。
- **T5**：手机 `P0/P2/P4` 三档与两步高亮锚点 `SEC1` 安检门。
- **T6**：宿敌「县一中」月度联考双校四柱揭榜、`RES01/RES02` 救火公文与四条红线结算。
- **T7**：Day 10/40 简化被动突击视察（`INS01/INS02` + `EV43–EV45`）、新手便签、PNG 成绩单导出。
