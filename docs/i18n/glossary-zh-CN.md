# Simplified Chinese (zh-CN) glossary — for the reviewer

**Status: machine-drafted 2026-12-16, NOT reviewed by a native speaker.** The
`zh-CN` overlay in `src/i18n/overlays/zh-CN.ts` is intended as a marked
**preview** until a CAD drafter who works in Simplified Chinese has reviewed it;
promoting it removes its preview status. This page records the conventions and
terminology the draft was held to, so a reviewer can adjust a rule once rather
than correcting the same choice across hundreds of strings.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address | Polite, neutral phrasing without unnecessary pronouns; direct imperatives for actions. | *请先选择一个块参照。* |
| Prompts | Terse CAD verb-object phrases matching standard Simplified Chinese CAD prompts. | *指定第一点* · *选择对象* |
| Buttons and menu items | Concise verb or noun phrases; keep `…` for commands opening a dialog. | *保存* · *打开…* · *撤销* |
| Quotation marks | Standard Simplified Chinese double quotation marks `“…”` around substituted names or titles. | *“{name}”已打开。* |
| Dashes | Em dash `——` or spaced separator `—` where English separates clauses or label/value pairs. | *打印 — {name}* |
| Colon and punctuation | Fullwidth Chinese punctuation (`：`, `，`, `。`, `？`, `！`, `（…）`) in prose; no extra space before colons or question marks. Halfwidth `:` is kept only inside URLs, ratios, and command-line prompt suffixes (`命令: `). | *图层：{name}* · *确定要放弃更改吗？* |
| Keyboard keys | Keep standard English keycaps **Ctrl**, **Shift**, **Alt**, **Esc**, **Enter**, **Space** (or **空格**) as used on Chinese keyboards and in CAD docs. | *按 Ctrl+Enter 完成* |
| UI label conciseness | Keep Settings dropdown choice labels concise (generally ≤ 24 characters, never > 36) and ribbon/panel labels compact. | *线框* · *真实着色带边* · *居中* |

## What is never translated

These are typed input or canonical identifiers, and translating them would break
command parsing, scripts, or interoperability:

- **Command names and aliases** — `LINE`, `ERASE`, `BCLOSE`, `REPORT`, `MVIEW`, `PSPACE`, `VS`, `UNITS`, `CANNOSCALE`, `PROFILEOUT`, `PUBLISHREDLINE`, `SEQSYNC`, … stay upper-case English.
- **Option keywords** a prompt offers, wherever they appear: inside `[Add/Remove/eXit]`,
  inside a literal default such as `<Size>`, and in prose telling the drafter what to
  type (such as `UCS World`, `RIBBON 0`, `CMDDOCK Floating`, `PLOTSTYLE New`).
- **Values the drafter types**: `ByLayer`, `ByBlock`, `World`, angle/coordinate syntax `45d30'`, `0.785r`, `2,3`.
- **Numbers keep the decimal point `.`** (the comma `,` is the coordinate separator on the command line).
- **File-format names** (`DXF`, `DWG`, `PDF`, `SVG`, `STEP`, `IGES`, `STL`, `3MF`, `OBJ`, `PLY`, `GLB`, `SKP`, `IFC`, `ACIS SAT`, `G-code`, `.amdr`, `.amsys`, `.ammat.json`), DXF versions (`R2000`, `R12`), and the product name *Amalgative Draft* / *Draft* (as well as *Redline*, *Sequence*, *Draft Space*).
- Anything inside backticks `` `...` `` and all `{placeholder}` tokens.

## Plurals

Simplified Chinese has a single CLDR plural category (`other`). The catalogue's
`.one` and `.other` keys both remain present and use identical natural Chinese
wording with `{count}` (no plural suffix on nouns).

## Terms

| English | Simplified Chinese | Note |
|---|---|---|
| drawing | 图形 / 图纸 | *图形* for the CAD document/model; *图纸* for plotted sheet contexts |
| layer | 图层 | |
| block / block reference | 块 / 块参照 | |
| component (parametric block) | 组件 | |
| dimension (object) | 标注 | |
| dimension style | 标注样式 | |
| hatch / hatch pattern | 填充 / 填充图案 | |
| viewport | 视口 | |
| layout | 布局 | paper-space tab |
| sheet | 图纸 | a printed page / layout sheet |
| model space / paper space | 模型空间 / 图纸空间 | |
| polyline | 多段线 | |
| object snap (snap) | 对象捕捉 | snap marker: *捕捉标记*; aperture: *靶框* |
| grid snap | 栅格捕捉 | |
| grip / hot grip | 夹点 / 热夹点 | |
| command line | 命令行 | |
| command | 命令 | |
| prompt | 提示 | |
| ribbon | 功能区 | |
| panel (docked) | 面板 | *图层面板* |
| pane (e.g. 2D / 3D pane) | 窗格 / 视图区 | *3D 窗格* |
| tab | 选项卡 / 标签页 | ribbon tab: *选项卡*; drawing tab: *标签页* |
| object / entity | 对象 / 图元 | *对象* in UI & selection; *图元* when referring to raw geometry counts |
| selection / select | 选择集 / 选择 | |
| specify (a point) | 指定 | |
| linetype / lineweight | 线型 / 线宽 | |
| text style / font | 文字样式 / 字体 | |
| single-line / multiline text | 单行文字 / 多行文字 | |
| leader / multileader | 引线 / 多重引线 | |
| attribute | 属性 | |
| insertion point / base point | 插入点 / 基点 | |
| origin | 原点 | |
| UCS / WCS | UCS / WCS | kept uppercase as typed/standard CAD abbreviation |
| external reference (xref) | 外部参照 (Xref) | short label: *外部参照* |
| underlay | 底图 | |
| plot / plot style | 打印 / 打印样式 | |
| publish | 发布 | |
| scale (ratio) / scale (command) | 比例 / 缩放 | |
| annotative | 注释性 | |
| view / named view | 视图 / 命名视图 | |
| visual style | 视觉样式 | |
| wireframe / hidden / shaded | 线框 / 消隐 / 着色 | *Shaded with Edges*: *着色带边*; *X-Ray*: *X 射线* |
| solid / surface / mesh / region | 实体 / 曲面 / 网格 / 面域 | |
| vertex / edge / face | 顶点 / 边 / 面 | |
| extrude / revolve / sweep / loft | 拉伸 / 旋转 / 扫掠 / 放样 | |
| shell / thicken / draft face | 抽壳 / 加厚 / 拔模面 | |
| fillet / chamfer | 圆角 / 倒角 | |
| trim / extend / offset | 修剪 / 延伸 / 偏移 | |
| array / mirror / rotate | 阵列 / 镜像 / 旋转 | |
| move / copy / stretch / explode | 移动 / 复制 / 拉伸 / 分解 | |
| erase / purge / audit / recover | 删除 / 清理 / 核查 / 修复 | |
| line / construction line / ray | 直线 / 构造线 / 射线 | |
| arc / circle / ellipse / spline | 圆弧 / 圆 / 椭圆 / 样条曲线 | |
| rectangle / polygon | 矩形 / 多边形 | |
| endpoint / midpoint / center | 端点 / 中点 / 圆心 | snap labels |
| geometric center / quadrant / node | 几何中心 / 象限点 / 节点 | snap labels |
| insertion / intersection / apparent intersection | 插入点 / 交点 / 外观交点 | snap labels |
| perpendicular / tangent / parallel | 垂足 / 切点 / 平行 | snap labels |
| extension / nearest | 延长线 / 最近点 | snap labels |
| zoom / pan / orbit | 缩放 / 平移 / 动态观察 | |
| ortho / polar tracking | 正交 / 极轴追踪 | |
| isoplane | 等轴测平面 | |
| SW/SE/NE/NW isometric | 西南 / 东南 / 东北 / 西北等轴测 | display labels only |
| template | 样板 | |
| block library / symbol | 块库 / 符号 | |
| node graph / node | 节点图 / 节点 | |
| branch / version | 分支 / 版本 | |
| profile (CAM / laser) | 轮廓 | |
| kerf | 切缝宽度 | laser beam width |
| parameter / formula | 参数 / 公式 | |
| constraint (geometric / dimensional) | 约束（几何约束 / 标注约束） | |
| material / PBR | 材质 / 基于物理 (PBR) | |
| texture map / UV mapping | 纹理贴图 / UV 映射 | |
| system definition / reference plane | 系统定义 / 基准面 | |
| undo / redo | 撤销 / 重做 | |
| settings / preferences | 设置 / 首选项 | |
| default | 默认 | |
| recovery / autosave | 恢复 / 自动保存 | |
| license | 许可证 | |

## Preview mark

| English | zh-CN | Note |
|---|---|---|
| `{language} (preview)` | `{language}（预览版）` | Exact required chooser label template |
| `REPORT` | `REPORT` | Kept uppercase English in `language.echo.preview` |
