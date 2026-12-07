# PROVENANCE · 上游来源与授权声明

> 本文件记录 `cn-primary-taxonomy`（CN-Primary-Taxonomy）的上游数据来源、授权条款与署名要求。
> 最后更新：2026-12-07。

## 1. 上游数据来源

### 1.1 Marble Skill Taxonomy v1（本项目的主要二次开发来源）

- **项目名称**：Marble Skill Taxonomy (v1)
- **出品方**：Generative Spark, Inc.（Marble，withmarble.com）
- **仓库**：https://github.com/withmarbleapp/os-taxonomy
- **规模（上游原版）**：1591 个微主题、3225 条先修边、8 个学科（科学 547、数学 504、英语 286、历史 90、个人与社交发展 88、生活技能 37、计算机 21、学会学习 18）
- **本项目的本土化改造**：完全重构为中国小学 1-6 年级、11 学科、多教材版本（统编版/人教版/北师大版/苏教版/外研版/译林版/教科版等）的结构化图谱，对齐《义务教育课程标准（2022年版）》，并新增增强字段（一句话核心价值、家长指导、教师指导、随堂小题、易错点、考法提示、评价量规等）。

### 1.2 课标与其他上游

- 义务教育课程标准（2022 年版）及各学科课标文件（本项目仅引用编码与关键术语，不复制原文）。
- 各教材版本目录信息（用于章节/课时映射）。
- 参考文章与外部工具（见 `docs/references/` 与 `docs/四篇文章借鉴反哺报告*.md`）：
  - 诗泉 / chinese-poetry（古诗词开源数据，仅作方法借鉴，本项目未内嵌其数据）
  - Marble Skill Taxonomy 解读文章（字段与合规口径来源）
  - 四轮闯关背单词、会动的模型等（交互设计方法来源）

### 1.3 开源业界借鉴（v2.2，2026-11-16）

- **FSRS-4 / open-spaced-repetition**（算法来源）
  - 仓库：`open-spaced-repetition/fsrs4anki`、`open-spaced-repetition/fsrs-rs`（GitHub）
  - 用途：间隔复习内核（稳定性 S / 难度 D / 可提取性 R、17 参数、Again/Hard/Good/Easy 分支）的方法与默认参数参照。
  - 落地：`shared/js/components/fsrs-scheduler.js` 按 FSRS-4 论文公式自研实现（零依赖），**未引入其代码**；参数可被 `scripts/calibrate-fsrs.mjs` 用本地导出日志校准。
  - 授权：本项目代码层为 MIT；上游实现未复制，仅参照公开算法与默认参数。
- **K12-KGraph**（方法参照）
  - 用途：多关系类型设计（`relationType`: prerequisite / related / visual / experiment / assessment）。
  - 说明：其仓库未逐条核实，仅作方法参照；当前数据仍以 prerequisite 口径生成。
- **sigma.js / cytoscape.js**（调研结论）
  - 用途：大规模图渲染器调研。
  - 结论：本项目 4275 节点规模无需引入更重渲染器，沿用 D3 + 学科聚合/大图降级（见 `docs/DESIGN.md` 5.6.7）；**未引入 vendor**。
- **其他调研来源**（16 项分类清单）：Anki/SuperMemo、LangChain/LlamaIndex、Obsidian 图谱视图、Neo4j、ECharts/D3/G6 等，作为架构与交互参照，未直接引入代码。完整清单与落地结果见 [docs/开源项目借鉴反哺报告-第三批.md](docs/开源项目借鉴反哺报告-第三批.md)。

### 1.4 开源业界借鉴（v2.3，2026-11-17）

- **CAHLR/pyBKT**（方法参照）
  - 仓库：`CAHLR/pyBKT`（GitHub，`pip install pyBKT`）。
  - 用途：BKT 掌握概率校准口径（pInit/pLearn/pGuess/pSlip、AUC/MAE、题目区分度）。
  - 落地：`scripts/evaluate-diagnostic.mjs` 自研轻量 BKT 与评测口径，**未引入其代码**。
- **pykt-team/pykt-toolkit**（方法参照）
  - 仓库：`pykt-team/pykt-toolkit`（MIT）。
  - 用途：知识追踪基准方法论（统一预处理、留出评估、AUC 口径）。
  - 落地：评测脚本的留出评估与可复现种子设计参照其方法论，**未引入其代码**。
- **ManimCommunity/manim**（方法参照）
  - 仓库：`ManimCommunity/manim`（MIT，3b1b/manim 原版已不维护）。
  - 用途：「分步演示 + 状态驱动」的动画思路。
  - 落地：`shared/js/components/visual-models.js` 的「自动演示」交互，**未引入其代码**。
- **antvis/G6**（候选，未引入）
  - 仓库：`antvis/G6`（MIT）。
  - 用途：分层 DAG 布局 / Combo 折叠 / 大图渲染候选。
  - 结论：当前 4275 节点规模暂不引入，沿用 D3 + 聚合降级（见 `docs/DESIGN.md` 5.6.7 与 `docs/开源项目借鉴反哺报告-第四批.md` 6.2）。
- **open-spaced-repetition/fsrs-rs**（公式参照）
  - 仓库：`open-spaced-repetition/fsrs-rs`。
  - 用途：FSRS-6 官方公式与 17→21 参数迁移规则。
  - 落地：`scripts/evaluate-fsrs-v6.mjs` 按公开公式自研实现，**未引入其代码**；线上引擎仍FSRS-4，未切换。

### 1.5 汉字笔顺能力（v2.8，2026-12-07）

- **chanind/hanzi-writer v3.7.3**（[GitHub](https://github.com/chanind/hanzi-writer)，**MIT**）
  - 用途：SVG 笔顺动画 + 描红跟写判定的渲染库。
  - 落地：已 vendor 到 `shared/vendor/hanzi-writer.min.js`（本地加载，无 CDN 依赖）；许可文本 `shared/vendor/licenses/HANZI-WRITER-MIT.txt`。
- **chanind/hanzi-writer-data v2.0.1**（[GitHub](https://github.com/chanind/hanzi-writer-data)，数据派生自 Make me a Hanzi / Arphic PL 字体，**Arphic Public License**）
  - 用途：字形数据（每字 `strokes` + `medians`）。
  - 落地：**仅收录 77 个汉字**（覆盖 9 个语文知识点），逐字原样复制未改动，存于 `data/vendor/hanzi-writer-data/`；授权文本 `shared/vendor/licenses/ARPHICPL.TXT`。
  - 说明：Arphic PL 允许在保留许可文本的前提下原样再分发；该数据与本项目 MIT 代码层为分离的聚合关系，代码层不受其条款约束。
- 借鉴而非复制的来源：`skishore/makemeahanzi`（字形数据方法与 IDS 分解思路）、hanzi-writer 的交互范式（目标轮廓 / 逐笔动画 / 描红测验）。
- 组件：`shared/js/components/hanzi-stroke.js`（零额外依赖封装）；用字映射 `data/hanzi-model-map.json`（由 `scripts/add-hanzi-model-refs.mjs` 物化到 `topics.modelRef/modelChars`）。

### 1.6 无障碍扫描能力（v2.9，2026-12-07）

- **deque-labs/axe-core v4.14.1**（[GitHub](https://github.com/dequelabs/axe-core)，**MPL-2.0**）
  - 用途：`scripts/a11y-smoke.mjs` 在 Node + jsdom 中对四个关键页面做静态无障碍冒烟扫描（wcag2a/2aa/21a/21aa 标签集）。
  - 落地：已 vendor 到 `shared/vendor/axe.min.js`（仅作为扫描库本体随仓库保存，不在浏览器运行时加载）；许可文本 `shared/vendor/licenses/AXE-CORE-MPL-2.0.txt`。
  - 说明：MPL-2.0 为文件级弱著佐权，axe-core 以独立文件原样再分发并附许可文本，本项目自研代码不受其条款影响。

## 2. 授权条款（多层）

Marble Skill Taxonomy 为**多授权层**结构，本项目遵循如下口径：

| 层 | 内容 | 许可 | 要求 |
|---|---|---|---|
| 数据库层 | 图谱结构、id、topic↔topic 与 topic↔standard 关系 | **ODbL 1.0** | 研究与商用免费；须署名；衍生数据库须保持开放 |
| 文本内容层 | Marble 撰写的描述、证据、原因等文字 | **CC BY-SA 4.0** | 须署名、相同方式共享 |
| 课标原文层 | curriculum-standards 中第三方框架原文 | 遵循各自上游许可 | 本项目仅引用编码与关键术语 |
| vendor 渲染库层 | hanzi-writer（v3.7.3） | **MIT** | 保留版权与许可文本（已入库） |
| 扫描工具层 | axe-core（v4.14.1） | **MPL-2.0** | 保留许可文本（已入库），不参与浏览器运行时 |
| 字形数据层 | hanzi-writer-data 子集（77 字） | **Arphic Public License** | 保留 ARPHICPL.TXT，不得声称为自研字形 |
| 本项目代码层 | 本项目全部代码、脚本、前端 | **MIT** | 保留版权声明 |

### 2.1 ODbL 关键澄清（摘自上游说明）

- **衍生数据库**（对图谱本身的扩展/修改）：须保持开放。
- **产出作品**（把图谱用进产品/模型/App）：仍归你所有。
- 因此本项目可以基于该图谱做商业产品，但**对图谱本身的改进应回馈到开放数据库**。

## 3. 署名要求（必须保留）

在任何使用、引用、再分发本项目的场景（含商业产品），须保留以下署名：

> **Marble Skill Taxonomy (v1) · © Generative Spark, Inc. (Marble)**

并附上本文件（PROVENANCE.md）中的上游声明。

## 4. 数据版本锁（SHA-256）

- `data/manifest.json` 记录 `topics.json` / `dependencies.json` / `curriculum-standards.json` / `clusters.json` 的字节数与 SHA-256。
- 用途：持续集成与数据更新时比对版本，避免「无声升级导致路径推荐失真」。
- 校验方式：`node scripts/generate-manifest.mjs` 重新生成后比对；或 `node scripts/validate.mjs` 校验数据完整性。

## 5. 合规边界（本项目自我约束）

- 本项目**不包含任何儿童个人数据**（学习记录仅存于用户本地 localStorage）。
- AI 生成的增强字段（一句话、家长/教师指南、随堂小题）均带「AI 生成初稿，未经学科教师审核」声明，不直接作为教学依据。
- 资源挂接以「学科 + 教材版本 + 年级 + 节点名称」为口径，外部直链均标注来源与作品 ID，不伪装成未验证的精准资源。
