# finnish-learn

简体中文 · [English](README.en.md)

**一词一画，边学边练**

免登录的芬兰语分级学习网页。用中文或英文释义学芬兰语，按 A1–C2 分级、每组 5 个单词或句子；背词卡展示音标、词性、单复数、强弱词干、基本格与动词 1–6 类型，每个义项配一幅图。学习进度只存本机，靠 JSON 导出 / 导入在设备间迁移，不做自动云同步。

第一次打开会先播一段首屏动画，然后一步一步介绍功能，最后让你选一个起始级别（A1–C2），选完直接落到「今日」。之后每天第一次打开只播开屏动画，不再重复导览；导览随时可以在「我的」里重看。

## 快速开始

零依赖、零构建，直接用浏览器打开 `index.html` 即可（词包已内嵌为 `app/data.js`，双击以 `file://` 打开也能用）。

需要本地服务时：

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000/
```

`preview.html` 是词卡原型页，`tests/browser-flow.html` 是浏览器端回归页，`tests/game-layout.html` 是游戏在手机/WebKit 上的布局回归页。

## 功能

| 模块 | 说明 |
| --- | --- |
| 首屏动画与导览 | 第一次访问先放全屏开屏动画（芬兰湖夜极光插画 + 缓慢推近），轻点任意处进入 5 步功能导览，每步用**真实词包内容**做示意图（背词卡、七步流程链、图鉴网格、记忆翻牌、今日任务），最后一步选起始级别。导览结束后写入 `onboarded` 并落到「今日」。此后每天第一次打开只播开屏动画（`splashDay` 记录当天日期），不再重复导览；「我的 → 重看导览」可随时完整重播。三个开关都在「我的」里：每日开屏动画、界面音效、自动播放发音，默认全部打开。测试页用 `FI_SKIP_INTRO` / `FI_FAST_TEST` / `FI_TEST_FIXED_ITEMS` 跳过 |
| 顶栏与导航 | **吸顶**的顶栏（`position:sticky`，页面滚动时始终可见）：左侧是 logo + 项目名，中间五个标签 **今日 / 图鉴 / 短文 / 游戏 / 我的**，右侧是搜索框、背景音乐图标、主题图标、GitHub 图标。手机（≤860px）把五个标签移到底部固定标签栏，右侧工具收在顶部中间。顶栏背景与页面背景一致，宽度对齐下方 **1040px** 内容列，滚动时与内容无缝衔接。进入练习与游戏时切到**单页专注模式**：整个顶栏与底部标签栏隐藏，只留一条吸顶控制条——`✕`（进度已保存，回「今日」可继续，按 Esc 同效）/ 整体进度条 / `当前步 / 总步数` / 音乐图标，避免误触离开当前回合 |
| 全局搜索 | 顶栏搜索框输入即出候选列表（最多 8 条 + 「在图鉴中查看全部 N 个结果」），支持按**单词或释义**查询，并对 ä / ö / å 做了折叠（搜 `syoda` 也能找到 `syödä`）；排序为「完全匹配 → 前缀 → 包含 → 释义」。点候选直接进单词详情页，「上一个 / 下一个」就在这批候选里走；返回时回到发起搜索的那个标签。搜索框是常驻元素，`sync()` 从不重写它，所以重渲染不会抢走光标或打断手机输入法 |
| 主题切换 | 顶栏主题图标在 **亮 / 暗 / 冷 / 暖** 四套配色间循环切换并立即生效、写入偏好；「我的 → 外观」额外提供「跟随系统」。四套配色各有对应的 `theme-color`，手机状态栏颜色跟着变 |
| 关于与词库下载 | 顶栏 GitHub 图标（或「我的 → 关于」）打开项目信息：MIT 协议、GitHub 仓库地址，以及三份可直接下载的词库——`data/words.csv`（980 词）、`data/sentences.csv`（151 句）、`app/data.js`（JSON 内容包） |
| 短文 | 标签页已就位，内容待上线：目前是一张「即将上线」卡片，说明计划中的三件事——按 CEFR 分级的原创短文、逐句对照与重点词汇卡、整篇朗读与跟读。短文数据与阅读器尚未实现 |
| 分级与分组 | A1–C2，每组严格 5 条，单词组与句子组分开；学完一组可继续下一组或随时暂停 |
| 背词卡 | 词形、IPA、词性、单复数、词干与基本格、格与义项的 CEFR 标注、动词类型徽标、每义项一图、中英释义；词卡下方新增一句包含该词的例句，高亮词在句中的实际形式，例句释义同样跟随「只中文 / 只英文 / 中英」设置；进入每张卡片**只自动朗读单词**，例句不连读，需要时点例句旁的「🔊 发音」手动收听 |
| 例句覆盖 | 980/980 个词都有例句：19 条来自用户工作簿，126 条复用句库中确实含该词的句子，835 条人工校订（`manual`，其中 82 条来自 `suomen_mastari_1.md` 真实课文，其余为后续生成的实用例句）；模板例句已清零，界面不再出现「模板例句 · 待人工校对」。`words.csv` 中 `example_source=manual` 的行不会被重建覆盖；最新改写的 744 条例句已全部按新文本重录预录音频 |
| 练习流程 | **模式顺序固定、按难度递进**：背词 → 选词 → 听选 → 找图 → 匹配 → 填空 → 听写 → 完成，绝不随机打乱（从「看释义认词」逐级到「听音写词」）；在「我的 → 练习流程」里取消勾选只会跳过该模式，其余仍保持原顺序。只有**每组 5 条题目在每轮内随机出现**（同组内顺序稳定，暂停 / 继续、重来都不变），由 `session.seed` 保证。句子组自动跳过仅适用于单词的找图与听写。旧版乱序的暂停会话在读取时会自动重排为固定顺序并保留当前轮次 |
| 学习界面 | 开始学习后进入单页全屏（界面内 `100dvh` 布局，**不调用浏览器原生全屏**）：顶部只有 `✕ / 整体进度条 / 1/7 / 音乐图标` 一行控制条，进入时自动回到顶部；手机底部标签栏与电脑顶栏全部隐藏。进度条按「已完成步数 + 当前步内题目进度」连续推进，`1/7` 是步骤序号（句子组按实际步数显示）；游戏沿用同款控制条，数字显示当前关卡 / 总关卡。原来的暂停按钮与整块标题卡移除，组信息（等级 · 类型 · 组名 / 只练错词）压成内容区顶部一行小字，题目序号仍留在阶段标题行；内容区独立滚动；顶部控制条与学习内容共用 `--focus-width: 1040px` 内容列，但外层改为通栏连续画布：控制条铺满浏览器宽度、无边框和圆角，题目区也不再单独画卡片边界，✕ 与卡片内文仍严格对齐；手机端保留 12px 内边距与安全区。首屏浏览内容也从 960px 加宽到 1040px，顶部菜单取消底部分界线，菜单内元素与页面内容左右对齐 |
| 错词本 | 「今日」页的「错词本」统计格可点击，列出练习与游戏产生的全部错词，可按单词/句子与等级筛选、按错误次数排序；勾选最多 5 条发起**虚拟复习会话**，走与正式分组完全相同的固定流程，但不写分组进度。全程答对的条目自动移出错词本，仍答错的保留并提高错误次数；支持单条移除与两步确认清空，所有变更随进度 JSON 导出导入 |
| 游戏 | 「游戏」是独立标签页，**不插入也不改变固定七步练习链**。四个判分游戏各 5 关、每题 4 个选项：①记忆翻牌（词↔图 / 词↔释义，10 张卡配成 5 对，记录翻牌次数）；②听音寻图（自动朗读一次，四张 WebP 图选一，可反复听）；③句子拼图（只用 151 条人工句库例句，词块点选重排，可撤销）；④变格转盘（名词格 / 动词变位各四选一）。⑤单词卡（词卡 / 句卡各 5 张）：先看正面回想，再点「翻面看答案」淡入释义与例句，自己选「认识 / 再看看」；PC 支持空格翻面、1 / 2 自评；优先抽错词本里的条目。单词卡不按对错判分，只累计已复习张数；只有「再看看」进错词本，「认识」不会自动清除历史错词（毕业走错词本「已掌握」）。判分游戏的最佳成绩与单词卡复习数都存在 `state.games`，随进度 JSON 导出导入；游戏不改变分组进度 |
| 图鉴 | 「图鉴」标签页把全部 980 个单词做成一词一卡：图片 + 单词 + 中英释义 + CEFR 等级 + 话题。页内搜索框可按**单词或释义**查询（对 ä / ö / å 做了折叠，搜 `syoda` 也能找到 `syödä`）；可按 A1–C2 等级筛选，也可按话题筛选（47 个话题，按词数排序）。「分组方式」可在**不分组 / 按等级 / 按话题**之间切换——分组时每个分组都有标题和各自的「加载更多」，不会因为分页把后面的分组挤掉；不分组时是单张平铺列表。点击任意卡片进入单词详情（复用背词卡：音标、词性、单复数、格变化表、例句），**进入即自动朗读单词**（例句不连读，需要时点例句旁的「🔊 发音」手动收听）；详情页可用「上一个 / 下一个」或键盘 ← → 切换，Esc 返回，切换时同样自动朗读单词。图鉴是只读浏览层：不写分组进度，也不进错词本。图片用 `loading="lazy"` 分页加载，避免一次性拉取 980 张图 |
| 选词 / 听选 | 4 个选项；答对只把该选项变绿、答错变红并高亮正确项，不再显示任何文字提示；重来只针对答错的词 |
| 找图 | 题干只给一条单词释义、**不显示配图**；4 个纯文字单词选项。选对 → 该卡片翻面显示这个词的配图，并自动朗读一次；选错 → 只变红并高亮正确项，不翻面、不发音。四张卡片在电脑和手机上都是**同一个 1:1 方形**（与 Word Atlas 方形插画一致），选对后图片铺满整张卡，翻面前后的尺寸完全一致 |
| 听写 | 进入即自动朗读一次题干（正常语速，慢速按钮仍可手动点）；正常 1.0× 与慢速 0.5×；无预录音频时按音节断开朗读；重来包含用过提示的词。字母槽不再出现 š / ž，每题提供 12 个可点击的芬兰语字母（两排各 6 个，字母加大），包含全部待填字母。填空 / 听写的「提示」是**看一眼**：点一次在字母槽上方显示整个单词，3 秒后自动消失；显示期间按钮锁定，消失后可再点；提示从不填写槽位，所以学习者仍要自己把词拼出来，用过提示的词照旧进重练范围 |
| 发音 | 词包声明音频时优先播放预录文件（慢速用 `playbackRate=0.5` 且保持音高）；未配音频的条目回退浏览器语音合成。背词卡进入时、找图选对后各自动朗读一次**单词**（例句一律手动点击朗读，不连读）。「我的 → 自动播放发音」可整体关掉自动朗读，默认打开 |
| 今日（首页） | 顶部一张今日任务卡：按**学习起点**推荐下一组未学的单词组，直接列出这组的 5 个词，主按钮是「开始学习 / 学习下一组 / 继续学习」；卡片上有起点级别与连续天数两个小徽标、今天已完成几组与最近 7 天点阵。下方四个统计格（已完成小组 / 已学单词 / 学习天数 / 错词本），再往下是「全部小组」——六个等级标签 + 单词组与句子组网格。**在列表里浏览别的等级不会改动学习起点**，起点只在「我的」或导览里改。暂停中的会话不再单独弹横幅：是推荐组时任务卡直接显示「继续学习」，否则对应小组卡片上的按钮会接管为「继续」，从原进度接着学 |
| 我的 | 由原来的设置弹窗改成的独立页面，自上而下：学习状态（连续 / 最长 / 累计天数、已完成小组、已学单词、错词本、14 天点阵）→ 学习起点（A1–C2 六选一）→ 界面语言 → 释义语言 → 外观（亮 / 暗 / 冷 / 暖 / 跟随系统）→ 偏好开关（自动播放发音、每日开屏动画、界面音效，默认全开）→ 背景音乐开关、0–100 音量滑块（默认 100%，拖动实时生效、松手后存档）与 5 首音轨试听 → 练习流程的六个模式开关与「完整 / 精简」预设 → 功能导览重看 → 进度导出 / 导入 / 清空 → 关于 |
| 学习天数 | 「今日」页的「学习天数」统计格与任务卡上的连续天数徽标都能打开最近 14 天点阵与最长 / 连续天数。**每完成一个练习回合就记一天**（正式分组与错词本复习都算），同一天重复练习不重复计数；使用本地日期，跨天接续、断档归 1。天数列表随进度 JSON 导出，合并时取两台设备的并集 |
| 鼓励反馈 | 每个练习回合结束在**屏幕正中**浮出一张卡片，同时页面其余部分变暗并短暂拦截点击（约 2 秒自动消失，点遮罩或按 Esc 可提前关闭，卡片与暗层一起淡出），按正确率 / 提示 / 错词分四档给不同文案与星级，副行显示「选词模式 · 第 2 / 7 步完成」，并带「连续 N 天」徽标与当前模式的针对性提示。整组走完换成更大的居中卡片（约 3 秒）：奖杯 + 三星 + 组名 + 全部步骤点亮 + 连续天数徽标。全对 / 整组另有 CSS 纸屑；动画只用 `transform / opacity`，`prefers-reduced-motion` 下退化为静态文案 |
| 分享卡片 | 正式七步分组完成后，完成页新增「生成分享卡片」：先预览，再下载 1080×1440 PNG。卡片按两行 **3+2** 居中放 5 张 180px 学习插图（句子组用统一语音气泡图标），图下是单词与中英释义；下方只有**一个总正确率**（全部计分模式已完项的平均）以及连续 / 累计学习天数；最底部是 Finnish Learn Logo、标语「一词一画，边学边练」与 Word Atlas CC BY 4.0 署名。插图在构建期以 180px WebP base64 内嵌在 `app/card-thumbs.js`（约 9MB），因此 `file://` 双击打开也能稳定导出带图卡片；错词复习不显示该按钮 |
| 填空 / 听写输入 | 字母槽为只读（`inputmode="none"`），手机点候选字母时**不会弹出输入法遮挡字母条**；电脑可直接按物理键盘逐字输入（支持大写、← → 移动视觉光标、Backspace 删除、整词粘贴），也能点 12 个候选字母。两排各 6 个、字号更大（PC 26px / 手机 23px），包含本题全部待填字母，其余为芬兰语干扰字母，不含 š / ž；极个别长复合词的不同待填字母超过 12 个，每填对一个就会自动把缺的字母换进空出的键位，其余键位不动；填满最后一格自动提交 |
| 界面语言 | 中文 / English 在「我的」里切换；按钮、标题、提示、弹窗、模式名、分组名、词性与格名同步切换，词条释义不受影响 |
| 释义语言 | 只中文 / 只英文 / 中英都显示；与界面语言互相独立 |
| 外观与音乐 | 亮 / 暗 / 冷 / 暖四套配色（顶栏图标循环切换，「我的」里另有「跟随系统」）；背景音乐默认关闭，可选 **5 首轻柔纯音乐**：薄雾（毛毡钢琴分解和弦）/ 落雪（八音盒铃音）/ 极光（长音铺底 + 长笛旋律）/ 静湖（卡林巴拨音）/ 林间（钢琴 + 木笛）。**点顶栏或专注控制条上的音乐图标，都会在 薄雾 → 落雪 → 极光 → 静湖 → 林间 → 静音 之间轮流切换**，图标提示与弹出提示会显示当前音轨；「我的」里可逐首试听 12 秒再切换，音轨选择随进度 JSON 导出导入。音量和音轨各有独立偏好：`bgmVolume` 为 0–100、默认 100（即曲目原响度，只做衰减），拖动时实时生效、松手才写入存档，试听也跟随音量；0% 只是听不见，不会自动关掉开关。每首都是四小节和弦进行（maj7 / m7 / 6 和弦）+ 分解和弦 + 稀疏旋律 + 暖色长音铺底，全部由 Web Audio 实时合成（泛音衰减、程序化混响、压缩器、独立音量节点），无音频文件、无需联网、无版权问题 |
| 界面音效 | 点击、切换标签、答对、答错、完成各有短促提示音，全部由 Web Audio 实时合成（`app/sfx.js`），60ms 内重复触发会去重；「我的 → 界面音效」可关闭，默认打开。浏览器不支持 Web Audio 时静默降级，绝不报错 |
| 进度 | `localStorage` 保存分组进度、错词本、事件日志（上限 2000）与游戏得分；导出 JSON 带校验和、差异预览、合并 / 覆盖两种导入方式，`anonId + clientSeq` 去重。词包版本变化时加载时自动把 `contentVersion` 迁移到当前版本、旧版本留作 `previousContentVersion`，只弹一次提示，全部分组 / 错词 / 连续天数 / 事件保留，不再出现无法关闭的常驻横幅 |

界面语言（`preferences.uiLang`，默认 `zh`）与释义语言（`meaningLang`）是两套独立设置，都保存在本机并随进度 JSON 一起导出 / 导入。`app/i18n.js` 的 `zh` / `en` 字典键一一对应（领域测试会校验），新增界面文案必须同时补两种语言；芬兰语词条、中英释义、IPA、例句属于内容，不参与翻译。

## 内容与数据

- 运行时词包：`data/packs/a1-core.json`；浏览器内嵌版：`app/data.js`（供 `file://` 使用）
- 分组索引：`data/groups.json`（当前 228 组，每组 5 条）
- 可编辑种子：`data/content-source.mjs`（50 词 / 35 句的人工复核基线）
- 人工编辑层：`data/words.csv`（980 词）、`data/sentences.csv`（151 句），UTF-8 BOM，可用表格软件打开；`words.csv` 的 `example_fi / example_zh / example_en / example_token / example_source / example_reviewStatus` 六列存放每词例句，`example_source=manual` 可人工覆盖自动生成结果
- 主题映射：`data/topics.json`；导入统计与待办清单：`data/import/import-report.json`
- 素材与许可清单：`data/sources.json`；内容类型定义：`src/types/content.ts`

### A1–B1 词库从哪来

`data/import/finnish_A1-B1_vocabulary_database.xlsx` 是用户提供的 A1–B1 工作簿（6 个工作表：960 词条 / 44 固定表达 / 30 句 / 6 段对话 / 语法目录 / 使用说明）。CEFR 与 YKI **都不发布官方逐词词表**，工作簿自己也在「等级核验」列写明「建议等级，非官方逐词CEFR定级」，因此等级只作为本产品的内部建议。

工作簿只有芬兰语词条、中文释义、词性、建议等级和主题，缺少 IPA、英文释义、词干、格变化、动词变位、插画与音频。导入脚本按以下顺序补齐：

```bash
node scripts/export-sheets.mjs        # XLSX → 6 份可审阅的 CSV 快照（零依赖 OOXML 解析）
node scripts/build-en-glosses.mjs     # 中文 → 英文缓存（已提交，正常构建无需联网）
node scripts/import-a1-b1.mjs         # 合并生成 data/words.csv / data/sentences.csv
node scripts/import-atlas-images.mjs  # 用 Word Atlas WebP 替换全部配图（见下节；重跑导入后必须执行）
node scripts/build-examples.mjs       # 为每个词补一条例句（工作簿 → 句库 → 模板）
node scripts/build-content.mjs && node scripts/build-groups.mjs
```

- 英文释义来自 `data/import/en-glosses.csv`（1049 条缓存），`en-overrides.tsv` 与 `en-verbs.tsv`（166 个手写不定式）覆盖机器翻译的错例。
- 形态来自 `data/import/kotus-sanalista-2024.tsv`（Kotus 变格/变位类号 + 辅音交替字母，CC BY 4.0，署名见 `KOTUS-NOTICE.txt`），由 `scripts/fi-morphology.mjs` 推导词干、6 个基本格与动词 1–6 类的主干形式。
- 50 个人工复核词条 / 35 句保持原 ID 与等级不变，重复词条跳过；导入行的 ID 以 `x` 开头，重跑脚本是幂等的。
- 例句由 `scripts/build-examples.mjs` 按「工作簿 → 句库 → 模板」固定优先级补齐，每条都记录 `example_token` 以便界面高亮；模板句在界面和 CSV 中都标为待人工校对。`example_source=manual` 的行不会被覆盖。
- 真正不变化的词（Kotus 99、副词、连词）显示 `—`；推导不出来的词标为 `paradigm pending` 并显示 `—`，**不会冒充「不变化」**。
- 整条流水线**确定性可复现**：`SOURCE.txt` 与 `import-report.json` 记录输入内容的 SHA-256，而不是构建时间戳；`csv-pack.mjs import` 同理。输入不变时连跑两遍，15 个生成文件字节完全一致，`git diff` 为空即说明数据没有漂移。

改词库推荐走 CSV 桥接，改完再重建分组与内嵌数据：

```bash
node scripts/csv-pack.mjs export   # JSON 词包 → CSV
# 编辑 data/words.csv、data/sentences.csv
node scripts/csv-pack.mjs check    # 只校验、不写文件
node scripts/csv-pack.mjs import   # CSV → JSON 词包
node scripts/build-content.mjs && node scripts/build-groups.mjs && node scripts/validate-content.mjs --self-test
```

`csv-pack.mjs import` 会保留人工复核状态，并检查悬空义项、缺失释义等问题。注意：手工改过的 CSV 若重跑 `import-a1-b1.mjs`，只有 `x` 前缀的导入行会被重新生成，人工复核行不受影响。

### 一行 CSV = 一条完整生产单元

扩词时每加一行就一次性配齐「词条 + 释义 + 词形 + 图 + 音频」，避免同一批词返工三遍。新增列：

| 列 | 用途 |
| --- | --- |
| `image_path` / `image_status` / `image_source` / `image_license` / `image_reviewStatus` / `motif` | 每义项一图；`ready` 必须指向真实文件，复核状态为 `pending` 或 `human-verified` |
| `audio_file` / `audio_source` / `audio_license` / `audio_duration` / `audio_reviewStatus` | 每个词或句子一条音频；`audio_file` 留空表示暂无音频，前端回退合成语音 |

音频约定：文件放 `assets/audio/<id>.mp3`（也支持 `ogg` / `m4a` / `wav` / `webm`），`audio_source` 取 `tts` / `human` / `other`，`audio_license` 写明授权，`audio_duration` 填秒数（可空），`audio_reviewStatus` 为 `pending` / `human-verified`。**声明了文件但文件不存在、或只填了半行，`csv-pack.mjs check`、`build-content.mjs` 与 `validate-content.mjs` 都会报错并拒绝生成词包**；未人工复核的素材只报警告。

图片与音频元数据都写在 CSV，不要写进 `app/*.js` 或 `data/content-source.mjs`——CSV 是权威编辑层，从种子重建时也会覆盖回去。素材齐了以后前端会自动优先播放预录文件，无需改代码。

### 全量配图（980 张 Word Atlas WebP 插画）

`assets/illustrations/` 里每个词条各有一张 `<id>.webp`（共 980 张、互不重复），来自兄弟项目 **Word Atlas** 的 `word-atlas-main/public/atlas/img/`（**CC BY 4.0**），全部由 `scripts/import-atlas-images.mjs` 按词义映射并复制，**不调用任何生图服务、不消耗积分**。这批 512 × 512 全彩插画比之前的矢量图标质量更高、画面更丰富：

```bash
node scripts/import-atlas-images.mjs          # 按词义替换全部配图 + 回写 CSV + 报告 + 审阅页
node scripts/import-atlas-images.mjs --check  # 只校验（唯一性 / 文件存在 / 字节漂移），不写文件
```

| 要求 | 实现 |
| --- | --- |
| 图不重复 | 980/980 张 WebP 的 SHA-256 都不同。词义首选图片被同义词占用时，按人工维护的 `ALTERNATES` → Word Atlas 词族 / 同义词 → 同主题同等级的顺序挑一张未占用的图，保证一条一词一画 |
| 大小一致 | 源图统一 512 × 512，复制后按 `<id>.webp` 命名；前端所有图片盒统一 `object-fit:cover`，背词 / 选词 / 填空 / 听写用方形画框，听选与找图选项卡同样保持 1:1，桌面和手机只缩放不裁切出不同比例 |
| 简明反映词义 | 匹配链为「人工 override（101 个无对应图片的数字 / 代词 / 功能词）→ 英文释义精确匹配 → 去 to / 单数 / 去括号变体 → 中文释义对应 Word Atlas 词义」。数字、代词、语法术语用最接近的具象图（如 `kaksi`→一双、`kolme`→三角形、`minä`→自己） |

**主题处理**：WebP 是自带背景的完整画作，浅色 / 暗色主题下**原样显示**，不再做 `.dark.svg` 变体替换。`app/main.js` 的 `picture()` 直接使用 CSV 声明的路径，主题切换不再改动图片 URL。

**版式适配**：替换 WebP 后重新调整了图片相关的全部练习界面：背词 / 选词 / 填空 / 听写的画框放大到统一的方形；听选的四个选项是「整幅插画 + 中英释义」；找图的四个选项仍是纯文字，选对后整幅插画铺满 1:1 卡片并显示词名。桌面把四张卡放在一行，手机（≤640px）改成 2×2，卡片只等比缩放，不出现竖长条、留白小图或逐字竖排。

**来源与署名**：插画取自 [Word Atlas](../../word-atlas-main)（内容 CC BY 4.0），署名 **Word Atlas contributors — CC BY 4.0**（授权链接 https://creativecommons.org/licenses/by/4.0/）；原图仅复制并按芬兰语词 id 重命名，未做视觉修改。许可与来源也记在 `data/sources.json` 与 `data/import/atlas-image-report.json`。映射表含每张图的源文件名、匹配方式与 SHA-256；**打开 `tools/illustration-review.html`** 可按芬兰语 / 中文 / 英文 / 源图名搜索并按匹配方式筛选，逐张人工复核（当前全部 `image_reviewStatus=pending`）。审阅页把 980 张 WebP 的 256px 缩略图以 base64 内嵌（成品仍是 512 × 512），完全自包含，`file://` 打开或只发布单个 HTML 也能显示。

输出是确定性的：没有时间戳、没有随机数，输入不变时连跑两遍 980 张 WebP、CSV、报告与审阅页都字节一致。重跑 `import-a1-b1.mjs` 会把导入行的图片列重置为 `pending`，所以重建链路里必须紧接着执行本脚本。旧的 SVG 生成器 `generate-illustrations.mjs` 仅作后备保留，默认构建链不再调用它。

## 验证

```bash
node scripts/fi-morphology.mjs --self-test     # 芬兰语形态推导规则（59 例）
node scripts/validate-content.mjs --self-test  # 内容结构与分级校验
node scripts/csv-pack.mjs --self-test          # CSV 往返与反例
node scripts/import-a1-b1.mjs --dry-run        # 只出报告、不写文件
node scripts/test-flow.mjs                     # 领域流程与练习行为测试
node scripts/import-atlas-images.mjs --check # 980 张 WebP 的唯一性 / 文件存在 / 字节漂移
node scripts/build-examples.mjs --check       # 980 条例句的来源 / 目标词 / 确定性
node scripts/test-mobile.mjs                   # 找图模式手机适配（需 Node 22+ / 本地 Chrome）
node scripts/test-webkit.mjs                   # 全 6 种练习模式 + 6 个游戏变体 + 错词本真实 WebKit 回归（需 macOS + swiftc）
```

可复现性自检：依次重跑 `export-sheets.mjs → build-en-glosses.mjs → import-a1-b1.mjs → import-atlas-images.mjs → build-examples.mjs → build-content.mjs → build-groups.mjs`，`git diff` 应为空（生成文件不含时间戳）。若出现差异，说明输入快照或推导规则被改过，需要复核。

浏览器端到端回归：用 headless Chrome 打开 `tests/browser-flow.html`，页面内会输出逐项断言结果。

`test-mobile.mjs` 通过 DevTools 协议把视口真正模拟成 1280（桌面基准）/ 641（4 列断点）/ 390 / 360 / 320px 并派发**真实 touch 事件**（headless Chrome 的 `--window-size` 最小 500px，模拟不了手机），断言找图模式为 2 列栅格、长芬兰语单词不逐字竖排、点击后图片可见，并把每个手机视口下四张卡片与翻面后的 1:1 方形比例逐一和桌面基准比对。缺少 Node 22 的 `WebSocket` 或本地 Chrome 时会 `SKIP` 并返回 0，不影响其它环境。

`test-webkit.mjs` 补的是 Chrome 测不到的引擎差异：它会编译 `tests/webkit-find-image.swift`，在 **WKWebView**（iOS Safari、微信内置浏览器的同一排版引擎）里跑三套断言页。WebKit 会在每个 `<button>` 内部保留一个匿名弹性盒并继承 `align-items`，所以块级按钮里的子元素会收缩到内容宽度：找图模式曾因此让四个不同长度的词得到四种卡宽（进而四种不同高度），选词与匹配按钮也曾比栅格列窄 4px；Blink 会忽略块级按钮上的 `align-items`，纯 Chrome 回归一直全绿。

- **深度套件**：`tests/mobile-find-image.html` 在 1280 / 641 / 390 / 360 / 320px 量四张 face 与翻面后的盒子、听选栅格列宽，并与桌面 1:1 基准比对。
- **全模式套件**：`tests/mobile-all-modes.html` 把暂停中的会话直接落到指定模式，覆盖选词 / 听选 / 找图 / 匹配 / 填空 / 听写，在 390 / 360 / 320px 检查横向溢出、逐字竖排、卡片与栅格列对齐、可用点击区域，并**真的点一次**（答题反馈 / 选中 tile / 提示展开），避免「画出来了但点不动」蒙混过关。另有 3 个暗色用例验证 `<img>` 加载的是与浅色主题相同的 `.webp` 路径，而不是变体文件或占位图。
- **游戏与错词套件**：`tests/game-layout.html` 通过真实 UI 进入 6 个游戏变体（翻牌的图卡/释义卡、听音寻图、句子拼图、格变化、动词变位）和错词本，在 390 / 360 / 320px 检查卡片对齐、方形比例、图片路径、复选框大小与按钮可点击区域。

非 macOS 或缺 `swiftc` 时 `SKIP` 并返回 0，不影响其它环境。

## 项目结构

```
index.html / preview.html     入口页与词卡原型
app/data.js                   内嵌词包（window.FI_DATA）
app/grouping.js               分组、题目生成、判分等纯领域逻辑；5 首音轨的合成配方
app/i18n.js                   中英文界面文案、模式/分组/词性/格名映射
app/icons.js                  内联 SVG 图标集（Lucide 风格，24×24，currentColor）
app/games.js                  四个复习游戏的确定性出题器（不碰 DOM）
app/store.js                  本地进度、导入导出、偏好、游戏成绩
app/shell.js                  应用外壳：吸顶顶栏、标签导航、全局搜索、主题循环、关于弹窗、首屏动画与导览
app/sfx.js                    界面音效（Web Audio 实时合成的短提示音）
app/main.js                   界面与流程控制
app/styles.css                亮 / 暗 / 冷 / 暖四套配色 + 外壳、导览、今日与我的样式
app/bgm.js                    背景音乐：5 首轻柔音轨的实时合成（泛音、铺底、混响、压缩、音量节点）与试听/切换
app/share-card.js             1080×1440 分享卡片的 Canvas 绘制、预览与 PNG 导出
app/card-thumbs.js            构建期生成的 980 张 180px WebP base64 缩略图（供离线卡片使用）
data/                         词包、分组、CSV、主题映射、素材清单
data/import/                  原始 XLSX、六份 CSV 快照、英文缓存、Kotus 词表、导入报告
assets/illustrations/         成品插画（980 张 Word Atlas WebP，一词一画）
assets/ui/                    界面配图（开屏湖夜极光、短文占位插画，AI 生成）
assets/audio/                 预录音频（当前为空，按 CSV 声明填充）
tools/illustration-review.html  980 张 WebP 的可搜索自包含审阅页
scripts/xlsx-read.mjs         零依赖 XLSX 解析（inlineStr / sharedStrings）
scripts/export-sheets.mjs     工作簿 → 六份 CSV 快照
scripts/build-en-glosses.mjs  中文 → 英文翻译缓存
scripts/fi-morphology.mjs     芬兰语形态 / IPA 规则推导
scripts/import-a1-b1.mjs      A1–B1 合并导入（幂等）
scripts/import-atlas-images.mjs     词义匹配 Word Atlas WebP 配图导入器
scripts/build-examples.mjs          每词例句生成器（工作簿 → 句库 → 模板，幂等）
scripts/generate-illustrations.mjs  旧版语义 SVG 生成器（后备，默认链不调用）
scripts/test-mobile.mjs       找图模式手机适配回归（CDP 视口 + touch）
scripts/test-webkit.mjs       全 6 模式真实 WKWebView 回归（macOS）
scripts/                      其余构建、校验、CSV 桥接、领域测试
tests/browser-flow.html       全模式浏览器回归
tests/mobile-find-image.html  找图深度断言页（视口 / 长单词 / 真实 touch）
tests/mobile-all-modes.html   6 种练习模式的布局 / 交互 / 主题断言页
tests/game-layout.html        6 个游戏变体与错词本的布局断言页
tests/webkit-find-image.swift WKWebView 几何探针（由 test-webkit.mjs 编译）
```

## 已知限制

- 980 条配图现在全部是成品 Word Atlas WebP（512 × 512 全彩插画，一词一画），不再是几何占位图；但**全部 `image_reviewStatus` 仍是 `pending`**，需用 `tools/illustration-review.html` 逐张人工复核语义与观感后才能标记为 `human-verified`。数字、代词、功能词用最接近的近似图（语义可能不精确，审阅页可按匹配方式 `override` / `topic` 筛选重点复核）。
- 词包目前 0 条预录音频，全部走浏览器语音合成；多数设备没有 `fi-FI` 语音，长短音与 `ä/ö/å` 会失真。补齐 CSV 的 `audio_*` 列并放入文件后会自动切换为预录播放。
- **导入行的 IPA、英文释义、词干、6 个基本格、动词主干形式全部是 `auto-derived` 规则推导，未经芬兰语专家校对，不可直接当教材发布。** 800/930 个词条有 Kotus 类号，其余按词形猜测或标 `paradigm pending`。工作簿的等级只是建议值，CEFR / YKI 并无官方词表。
- 句子目前只提供逐词 chip，没有 `senseId` / 格标注（工作簿未给逐词注解），因此句子的 CEFR 门槛不会由 gloss 反推。
-  workbook 的「日常口语（Puhekieli）」「常见搭配」「语法目录」暂存在 `data/import/*.csv`，尚未进入运行时数据模型。
- A1 一屏会列出 83 张分组卡（69 词组 + 14 句组）；数据规模上来后建议加分页或「只显示未学」，目前仍是全量平铺。
- 5 首背景音乐是浏览器实时合成的轻音乐（和弦进行与分解和弦型固定，旋律音与力度带随机），不是录好的乐曲：离线、无文件、无版权，但每次听到的细节略有不同，音色取决于设备。`FI.Bgm.renderOffline()` 可离线渲染并返回峰值 / RMS，测试用它确认既不爆音也不静音；离线渲染始终按 100% 音量进行，测的是曲子本身而非滑块位置。音量走独立的 `GainNode`，`setVolume()` 用 `setTargetAtTime` 平滑过渡，不与淡入的 master 增益互相打断。若日后要换成真实录音，把文件放进 `assets/bgm/`，再把 `app/bgm.js` 的合成图换成 `<audio loop>` 播放即可，`FI.BGM_TRACKS` 的曲目清单与设置 UI 无需改动。
- `app/card-thumbs.js` 由 `python3 scripts/build-card-thumbs.py` 生成（需要 Pillow），把 980 张插画缩成 180px WebP 并以 data URL 内嵌；这样 `file://` 下 Canvas 不会被本地图片污染，分享卡片始终能导出。词包或插画更新后要重跑该脚本。
- 分享卡片上的插画沿用 Word Atlas CC BY 4.0，卡片底部保留署名；句子组没有专属插画，统一用语音气泡图形代替。
- 无账号、无后端、无自动同步；换设备只能靠导出 / 导入 JSON。
- `assets/ui/` 的两张界面配图（开屏湖夜极光、短文占位）是 AI 生成的插画，风格与 Word Atlas 的单词插画不同；它们只做装饰，不承载任何学习内容，替换成自有插画或实拍照片都不影响功能。
- 内部标识 `finnish-learn:v1`（存储键）与 `finnish-learn-progress`（导出格式）不要改，否则旧进度与已导出的文件会读不出来。

## 许可

项目源码为 MIT License，详见 [LICENSE](LICENSE)。第三方素材另有许可：**配图来自 Word Atlas，内容 CC BY 4.0，署名 Word Atlas contributors**（授权链接 https://creativecommons.org/licenses/by/4.0/；原图仅复制并按词 id 重命名）；**`assets/ui/` 里的开屏与短文配图是 AI 生成的原创图**（生成后裁掉了角标并转成 WebP，仅用于本项目界面）；旧版 Lucide Icons v1.74.0 为 ISC（见 `data/import/LUCIDE-NOTICE.txt`，仅作后备生成器的图标源），Kotus / Yle 词表为 CC BY 4.0（见 `data/import/KOTUS-NOTICE.txt`），用户提供的 A1–B1 工作簿按项目所有者授权使用。完整来源清单见 `data/sources.json`。
