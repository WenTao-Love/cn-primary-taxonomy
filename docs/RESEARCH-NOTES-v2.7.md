# 外部产品 / 开源项目研究笔记（v2.7 反哺专项）

> 调研截止：2026-12-05。来源：GitHub 仓库、开源社区、微信公众号推文与公开论文。
> 目的：把值得借鉴的做法「落地」到本项目，而不是只做收藏。每条给出：做法 → 本项目现状 → 落地状态 / 接入点。
>
> 说明：本笔记区分「已落地」「部分落地」「暂不接入」三档。涉及算法实现细节处标注了证据强度，未公开公式规范的不臆造算法。

---

## 一、已落地

### 1. fsrs-rs（Open Spaced Repetition 官方 Rust 实现）· FSRS-7 / Cost-AdrPolicy

- **做法**：仓库 `open-spaced-repetition/fsrs-rs` 中存在 `ComputeParametersVersion::Fsrs7` 与 `CostAdrPolicy`（见 `benches/cost_adr.rs`），后者把「每张卡的复习时间成本」纳入选卡：`cost_weights`、`baseline_desired_retentions`、`max_cost_perday = 720*60` 秒，用 `SimulatorConfig` 做大规模仿真选参数。核心思想：在每日时间预算内最大化记忆收益，而不是无脑按到期顺序全排。
- **本项目现状**：线上为 FSRS-4 混合调度（17 参数），FSRS-6 内核影子运行对比（`fsrs6-scheduler.js` + `evaluate-fsrs-v6.mjs`）。
- **落地**（本次）：
  - `fsrs-engine.js` 新增 `estimateReviewCost / estimateNewCost / estimateReviewValue / selectReviewWithinBudget`，在 `buildTodayPlan` 的复习预算（37 分钟封顶的一半预算）内按「价值/耗时」贪心选卡，其余进入 `reviewCropped` 顺延。
  - 保持率子模型采用与 FSRS 同族的简化幂律 `R(t,S)=(1+19/81·t/S)^-0.5`；**FSRS-7 无公开公式规范，故不自称实现了 FSRS-7**，只把 Cost-Adr 的「预算感知」思想落地为可解释的启发式。
  - UI：今日学习台显示「今日排入 X · 约 Y 分 / 到期 Z」与「⏳ 预算外顺延」。
  - 测试：`scripts/test-budget-plan.mjs` 8 项。
- **后续可选**：用 `calibrate-fsrs.mjs` 的真实日志拟合 cost 系数；或等 FSRS-7 规范公开后把影子内核升级为主内核。

### 2. PNAS 2025 数学辅导实验（GPT-4 辅导提升 48–127%，但必须「提示而非答案」）

- **做法**：随机对照实验表明，给出直接答案的 AI 辅导对成绩几乎无益甚至有害；而「提示下一步该想什么」的辅导显著提升成绩。护栏要点：不报答案、分层提示、让学生自己完成最后一步。
- **落地**（本次）：`root-cause-diagnosis.js` 新增 `buildHints(question, topic)`——按缺陷类型分层给最多 3 条提示，首条固定「先审题 + 考点名」，后续按 memory/language/concept/skill/meta 分支，**不含正确选项内容**（有测试断言）。双端答题卡在选项下方提供「💡 看提示」渐进按钮，使用即记录 `hintUsed`，报告统计「提示 X 次」。
- **教学闭环**：答错后不再 650ms 自动跳题，而是用 `buildSelfCheck` 生成步骤级自查清单（技能类含「列式/运算顺序/符号/单位/代入验证」），学生点击「继续 →」才进入下一题，同时记录 `selfCheckCount`。这就是研究笔记里「提示而非答案」的可执行化。
- 测试：`test-root-cause-diagnosis.mjs` 45 项（原 31 + 新增 14）。

### 3. 松鼠 Ai（步骤级错因）+ 探数蚁（多维错题归档）

- **做法**：把错题归档从「题目 + 正确答案」升级为「错在哪一步 / 哪个规则」，并允许多维度标签（知识点、错因、题型、来源）。
- **落地**：本次的分步自查清单（同上）落地了「步骤级」；项目的 `classifyDefect` 六类缺陷画像 + `crossGrade` 跨学段标注已覆盖「多维」中的知识维度。提示模式与自查清单共同构成「错因可定位」的最小闭环。

### 4. 《AI 自学数学账本》式的学习统计

- **做法**：首做正确率（重测不计）、独立答对率、信心校准、同类错误复发率。
- **落地**（本次）：这些指标原本散落在 `fsrs-engine` 的查询方法里（`getFirstAttemptAccuracy` 等），本次新增共享组件 `learning-profile.js` 把它们聚合成「学习画像」面板，学生端与 H5 双端入口（`#btn-profile`），包含：掌握分布、分学科进度、缺陷画像累计、当前最该补、复习与元认知、投入度、最近诊断记录、可执行建议。
- 测试：`scripts/test-learning-profile.mjs` 8 项。

---

## 二、部分落地 / 暂缓

### 5. Tree-KG（树状知识结构 / 层级知识图谱）

- **做法**：把知识点组织成多棵「概念树」，同一概念在不同粒度层级出现（如「分数 → 异分母加减 → 通分」），用于可视化与路径推荐。
- **可行性**：本项目已有 DAG（4275 点、硬/软前置、拓扑排序、`path.js`），DAG 是比树更一般的结构；真正值得借的是「同一概念的多粒度视图」和「按层级展开/折叠」。
- **接入点（低风险）**：`CNPT.path.getSubgraphIds` 之上加一个 `depthOf(topicId)`（到根的最长 hard 链长度），UI 用 depth 作为缩进/分组依据，零数据结构改动。
- **结论**：暂不作为独立里程碑，先观察 `depthOf` 是否对学习路径推荐有增益。

### 6. human-skill-tree / ALEKS 式知识空间理论（KST）

- **做法**：用「知识状态 = 已掌握概念的集合」，通过极少量的自适应提问（ fringe 探测）快速收敛到学生的知识边界；ALEKS 是商业化的典型。
- **与本项目关系**：本项目的根因回溯诊断（从目标沿 hard 前置向下找最薄弱点）本质上是 KST 的「下边界探测」，只是问题集来自 AI 生成的 diagnostic-questions，而非形式化的知识状态空间。
- **可行增强（中成本）**：
  1. 给每个知识点的「能力估计算法化」：用其 quiz/诊断题的对错历史维护一个掌握概率（类似贝叶斯知识追踪 BKT 的单点版本）；
  2. 诊断选题从「先确认再回溯」改为「优先选能最大区分已掌握/未掌握的题」（信息量选题），可减少题量。
- **结论**：BKT 单点估计可以复用现有 FSRS 卡片字段（`consecutiveCorrect/consecutiveWrong`）先做个粗糙版，列入 v2.8 候选；完整 KST 需要题目层面的 Q 矩阵，数据成本高，暂不接入。

### 7. OpenMAIC（开源 AI 数学课程/评测）

- **做法**：模块化数学课程 + 自动评测（含过程评分），强调题目到知识点的细粒度标注。
- **可行性**：本项目的 `diagnostic-questions.json`（735 题，难度分布 基础 392 / 中等 270 / 拔高 73，见 `reports/question-difficulty-audit.json`）已经具备「题目→知识点→难度」三元组，与 MAIC 的标注思路一致。
- **接入点**：把难度纳入诊断选题策略（对薄弱点优先出「基础」题定位根因，对已掌握点出「拔高」题做进阶——`advanceStrength/advanceLimit` 已部分支持）；以及把难度标签展示在答题卡（v2.6 已完成 `.rcd-diff-tag`）。
- **结论**：无需引入外部引擎；建议后续在诊断报告里加「难度漂移」提示（连续两题基础也错 → 降级出题）。

### 8. DeepTutor / 对话式深度辅导

- **做法**：多轮追问、苏格拉底式提问、按学生回答动态生成下一步问题。
- **可行性**：纯前端 + localStorage 的形态下做多轮对话需要 LLM 网关；本项目明确「数据不上传服务器」，直接接外部大模型与隐私约束冲突。
- **折中方案**：把 `buildHints/buildSelfCheck` 的规则表做成可扩展的「提示脚本」（JSON 配置 + 模板），未来若接入本地模型（如 WASM 推理）可直接复用同一套交互协议；当前先不接任何网络模型。
- **结论**：架构预留，功能暂不落地。

---

## 三、方法学备注

- **不臆造算法**：FSRS-7 与 Cost-Adr 未见公开公式规范，笔记中凡涉及「自研简化」处均已在代码注释与文档标注启发来源。
- **每项落地都带测试**：新增 `test-budget-plan.mjs`（8）、`test-learning-profile.mjs`（8），扩展 `test-root-cause-diagnosis.mjs`（31→45）。
- **数据合规**：所有画像/排期计算只读 localStorage；`data-export.js` 已支持一键导出/导入/恢复（v2.6），新字段（提示/自查次数、排期预计耗时）随报告 JSON 一起导出。
