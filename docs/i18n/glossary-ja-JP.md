# Japanese (ja-JP) glossary — for the reviewer

**Status: machine-drafted 2026-12-16, NOT reviewed by a native speaker.** The
`ja-JP` overlay in `src/i18n/overlays/ja-JP.ts` covers the core UI, settings,
panels, command titles, plotting/publishing, and CAM/profile keys as a marked
**preview** until someone who drafts in Japanese has read it. This page is what
the draft was held to, so a reviewer can disagree with a *rule* once rather
than with its consequences five hundred times.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address & tone | Polite **です・ます** (*desu/masu*) in full sentences, echoes, and hints. | *先にブロック参照を 1 つ選択してください。* |
| Prompts | Terse noun/verb endings (**〜を指定**, **〜を選択**, **〜を入力**), as Japanese CAD prompts are written. | *最初の点を指定* · *オブジェクトを選択* |
| Buttons and menu items | Concise verbal nouns or dictionary-form phrases, without unnecessary particles. | *保存* · *開く…* · *元に戻す* |
| Quotation marks | Japanese corner brackets **「{name}」** around a substituted name. | *「{name}」を開きました。* |
| Parentheses | Full-width parentheses **（…）** in Japanese prose; half-width in technical tags/units when paired with ASCII (`(.nc)`, `(SVG)`). | *{language}（プレビュー）* |
| Punctuation | Japanese full stop **。** and comma **、** in prose. Omit trailing **。** on short tooltips, labels, and menu items. | *設定が見つかりませんでした。* |
| Colon & dashes | Half-width colon **:** with one trailing space in status/echo prefixes (`画層: {name}`), or spaced em dash ** — ** where English separates two clauses. | *言語: {language}。* · *{name} — {tip}* |
| Spacing | Half-width space between Japanese and ASCII/numbers only when readability benefits in dense technical prose, or keep Japanese tight around short tokens; no space before **%** (`50%`). | *4 MB* · *G21* · *{percent}%* |
| Keyboard keys | **Ctrl**, **Shift**, **Alt**, **Esc**, **Enter**, **Delete**, **Space** (standard on Japanese Windows/macOS keyboards). | *Ctrl+Enter で確定* |
| Ellipsis | Unicode **…** (matching canonical). | *名前を付けて保存…* |

## What is never translated

These are typed input or identity, and a translated keyword is a word the parser
rejects:

- **Command names and aliases** — `LINE`, `BCLOSE`, `COMPPARAM`, `REPORT`, … stay upper-case English.
- **Option keywords** a prompt offers, wherever they appear: inside `[Add/Remove/eXit]`,
  inside a literal default such as `<Yes>` or `<Size>`, and in prose that tells the drafter
  what to type — *Bottom、Top、または Floating を指定してください。* The capital letter inside a keyword (`eXit`)
  is its shortcut and stays.
- **Values the drafter types**: `ByLayer`, `ByBlock`, angle forms `45d30'`, `0.785r`, coordinates `2,3`.
- **Numbers keep the decimal point (`.`)**. The comma is the coordinate separator on the
  command line.
- **File-format names** (`DXF`, `DWG`, `PDF`, `SVG`, `STEP`, `STL`, `GLB`, `IFC`, `.amdr`, `.amsys`, `.ammat.json`) and the product name *Amalgative Draft* / *Draft* / *Redline* / *Sequence* / *Draft Space*.
- Anything inside backticks or `{placeholders}`.

## Plurals

Japanese has only **one** CLDR plural category (`other` — no grammatical
singular/plural distinction). Every `.one` and `.other` pair in the overlay
uses the same natural Japanese phrasing (for example `{count} 個のオブジェクト`
or `{count} 件`), with no English-style plural suffixes.

## Terms

Follows standard Japanese 2D/3D CAD conventions (IJCAD / JIS B 0001 / conventional 2D CAD):

| English | Japanese | Note |
|---|---|---|
| drawing | 図面 | |
| layer | 画層 | standard Japanese CAD term; alternative *レイヤー* |
| block / block reference | ブロック / ブロック参照 | |
| component (parametric block) | コンポーネント | |
| dimension (object) | 寸法 | |
| dimension style | 寸法スタイル | |
| hatch / hatch pattern | ハッチング / ハッチング パターン | |
| viewport | ビューポート | |
| layout | レイアウト | the paper-space tab |
| sheet | シート | the page a layout describes |
| model space / paper space | モデル空間 / ペーパー空間 | |
| polyline | ポリライン | |
| object snap (Osnap) | オブジェクト スナップ | snap marker: *スナップ マーカー*; aperture: *アパーチャ* |
| grid snap | グリッド スナップ | |
| grip / hot grip | グリップ / アクティブ グリップ | |
| command line | コマンドライン | |
| command | コマンド | |
| prompt | プロンプト | |
| ribbon | リボン | |
| panel (docked) | パネル | *画層パネル* |
| pane (the 3D pane) | ペイン | *3D ペイン* |
| tab | タブ | |
| object / entity | オブジェクト / 図形 | *オブジェクト* in UI/props, *図形* where natural for geometry |
| selection / select | 選択 / 選択 | |
| specify (a point) | 指定 | |
| linetype / lineweight | 線種 / 線の太さ | |
| text style / font | 文字スタイル / フォント | |
| multiline text | マルチテキスト | |
| leader / multileader | 引出線 / マルチ引出線 | |
| attribute | 属性 | |
| insertion point / base point | 挿入基点 / 基点 | |
| origin | 原点 | |
| UCS / WCS | UCS / WCS | kept: `UCS` is also the typed command |
| external reference (xref) | 外部参照（Xref） | short label: *外部参照* |
| underlay | アンダーレイ | |
| plot / plot style | 印刷 / 印刷スタイル | standard Japanese CAD term (*印刷* rather than *プロット*) |
| print | 印刷 | |
| scale (ratio) / scale (command) | 尺度 / 尺度変更 | |
| annotative | 異尺度対応 | |
| view / named view | ビュー / 名前付きビュー | |
| visual style | 表示スタイル | |
| wireframe / shaded / hidden | ワイヤフレーム / シェーディング / 隠線処理 | |
| solid / surface / mesh / region | ソリッド / サーフェス / メッシュ / リージョン | |
| vertex / edge / face | 頂点 / エッジ / 面 | |
| extrude / revolve / sweep / loft | 押し出し / 回転 / スイープ / ロフト | |
| elevation / thickness | 高度 / 厚さ | |
| fillet / chamfer | フィレット / 面取り | |
| trim / extend / offset | トリム / 延長 / オフセット | |
| array / mirror / rotate | 配列複写 / 鏡像 / 回転 | |
| move / copy / stretch / explode / join | 移動 / 複写 / ストレッチ / 分解 / 結合 | |
| erase | 削除 | |
| line / construction line | 線分 / 構築線 | |
| arc / circle / ellipse / spline | 円弧 / 円 / 楕円 / スプライン | |
| rectangle / polygon | 長方形 / ポリゴン | |
| endpoint / midpoint / center | 端点 / 中点 / 中心 | snap labels |
| geometric center | 図心 | snap label |
| quadrant / intersection / extension | 四半円点 / 交点 / 延長 | snap labels |
| apparent intersection | 仮想交点 | snap label |
| perpendicular / tangent / nearest | 垂線 / 接線 / 近接点 | snap labels |
| node / insertion | 点 / 挿入基点 | snap labels |
| window / crossing / fence (selection) | 窓 / 交差 / フェンス | |
| zoom / pan | ズーム / 画面移動 | |
| ortho / polar tracking | 直交モード / 極トラッキング | |
| template | テンプレート | |
| library / symbol | ライブラリ / シンボル | |
| graph / node | グラフ / ノード | the component node graph |
| branch / version | ブランチ / バージョン | version history |
| profile | プロファイル | CAM / extrusion profile |
| parameter / formula | パラメータ / 数式 | |
| undo / redo | 元に戻す / やり直し | |
| settings | 設定 | |
| default | 既定 | `<既定>` in prose, *既定値* |
| recovery / autosave | 修復 / 自動保存 | |
| licence | ライセンス | |
| freeze / thaw (a layer) | フリーズ / フリーズ解除 | |
| purge | 名前削除 | standard Japanese CAD command term for `PURGE` |
| plug-in | プラグイン | |
| material / materials | マテリアル | |
| ordinate dimension / datum | 座標寸法 / データム | |
| jogged radius | 半径折り曲げ寸法 | |
| kerf (laser) | カーフ（切り代） | first mention; *カーフ* thereafter |
| isoplane | アイソメ平面 | |
| SW/SE/NE/NW isometric | 南西 / 南東 / 北東 / 北西アイソメ | display only; parser reads canonical names |

## Uncertain — for the reviewer

- **画層** vs **レイヤー** for *layer* — *画層* follows standard Japanese 2D CAD conventions; *レイヤー* is common in general design tools and shorter on narrow headers.
- **印刷** vs **プロット** for *plot* — *印刷* matches Japanese CAD conventions (*印刷スタイル*, *ページ設定*) and merges naturally with Print; *プロット* distinguishes plotting from OS printing where both appear.
- **表示スタイル** vs **ビジュアル スタイル** for *visual style* — *表示スタイル* is concise and clear; *ビジュアル スタイル* is the literal loanword.
- **データム** vs **基準点** for *datum* (ordinate dimension).
- **名前削除** vs **パージ** for *Purge* — *名前削除* is standard Japanese CAD terminology for removing unused definitions.

## The preview mark

| English | ja-JP | Note |
|---|---|---|
| `{language} (preview)` | `{language}（プレビュー）` | `language.label.preview` |
| `language.echo.preview` | `{language} はプレビュー表示です（未翻訳キーは英語で表示されます）。誤訳の報告は REPORT を実行してください。` | preserves `{language}` and uppercase `REPORT` |
