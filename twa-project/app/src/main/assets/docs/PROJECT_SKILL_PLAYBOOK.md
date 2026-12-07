# CN-Primary-Taxonomy 团队 Skill 手册

## 1. 文档定位

本文件不是“项目规则”，而是“怎么做事”的操作手册。

适用对象：

- 新接手项目的同事
- 继续扩科、扩版本、补资源直链的开发者
- 负责图谱体验与性能优化的前端同学

## 2. 常见任务与推荐做法

## 2.1 扩一个新学科或新版本

推荐步骤：

1. 先明确是否属于主节点扩展、版本映射扩展、还是父子节点扩展
2. 先补生成脚本，再补 schema / validate
3. 再接入 `merge.mjs`
4. 再观察前端详情面板是否需要展示新字段
5. 最后更新 README / DESIGN / memory

不要直接在 `data/topics.json` 手改长期维护数据。

## 2.2 给数学补真实作品 ID 直链

推荐步骤：

1. 先确认目标是否真的是高频、高价值单元
2. 先检查现有资源是否还是 `unit-pack` 或聚合入口
3. 资源匹配必须至少限定到：
   - 学科
   - 教材版本
   - 年级
   - 节点名称
4. 若同名单元容易混淆，要再加上册次 / 单元语义约束
5. 新增 `externalWorkId` 后，重跑合并与校验

经验原则：

- 先补准，再补多
- 宁可保留映射位，也不要误挂直链

## 2.3 给非主科推广“父节点 + 子节点 + 练习链 + 评价框架”

推荐路径：

1. 先定义该学科的子节点类型
2. 再定义该学科的 `practiceChain`
3. 再定义 `assessmentTasks`
4. 最后落 `evaluationRubric`

建议优先保持和语文 / 科学 / 道法 / 劳动 / 体音美 / 信息科技现有模式一致。

## 2.4 优化图谱页面体验

优先级顺序：

1. 先消除遮挡
2. 再降低长挂负载
3. 再优化交互细节

当前推荐做法：

- 搜索、筛选、状态提示统一放到右侧边栏
- 年级 / 学科 / 版本统一用可搜索的多选下拉
- 图谱默认只画当前筛选子图
- 页面隐藏时销毁旧图，恢复时重建
- **规模阈值（v2.2）**：节点数 > `MAX_RENDER_NODES.aggregate`（900）且非下钻态时，自动按学科聚合为超级节点（`__agg__<学科>`，含 count/weight）；点击聚合节点下钻，提供「← 返回学科总览」；大图降级（边 > 500 只画 hard、标签阈值 500、碰撞半径自适应、模拟默认 8s 停止）
- 标签显示阈值为 500（低于该值显示标签，避免 337 节点等临界情况整图无标签）

## 2.5 处理"越挂越卡"

优先排查：

1. 是否存在旧 simulation 未释放
2. 是否存在 `tick` 持续写 DOM
3. 是否存在 `requestAnimationFrame` 未取消
4. 是否存在 zoom 事件重复绑定
5. 是否存在搜索、缩放、重绘未做防抖
6. 是否关闭了聚合/大图降级，直接全量渲染 4275 节点
7. 下钻/返回总览时是否保存了全量快照（`_lastTopics` 仅非下钻态保存，否则返回后停在子集）
8. 力导向模拟是否有超时停止（默认 8s），避免长时间空转

## 2.6 根因诊断相关任务（v2.5）

> 组件：`shared/js/components/root-cause-diagnosis.js`；测试：`scripts/test-root-cause-diagnosis.mjs`。

**跑回归测试**

```bash
node scripts/test-root-cause-diagnosis.mjs   # 31 项：目标优先/薄弱掌握/根因/路线/历史/确认题→不稳/不稳不回溯/盲区再测/路径图/进阶综合题/缺陷画像/跨年级
```

**端侧接入（学生版 / H5）**

1. 入口：学生版今日学习台 + 详情「🔍 根因诊断」按钮；H5 `#btn-rcd` + 详情按钮。
2. 弹层：picker（未掌握候选前 12 + 搜索 + 历史）→ 开始诊断 → 答题（复用 `.practice-question/.practice-option`；答题卡显示「难度 · 基础/中等/拔高」标签；答对出现「⬆️ 进阶综合题」标签）→ 报告（统计/缺陷画像/根因/不稳/**路径图**/路线；项带缺陷标签与「⏪跨年级」、根因下「💡 建议」）→ 「开始补学第一个」跳转练习；未测 > 0 时出现「🧪 盲区再测」。
3. 桥接：H5 用 `window._h5StartRcd(id)`，禁止 inline onclick。
4. 数据：题目只从 `window.__CNPT_DIAGNOSTIC_QUESTIONS__` / `topic.quizQuestions` / `commonMistakes+evidence` 取，禁止硬编码。

**验证 H5 布局（实测注意）**

- 根容器必须是 `#app`（CSS 强耦合）；改动 `h5/index.html` 后先查模板 id / skip-link / 闭合注释三处一致。
- 浏览器有缓存：验证新 HTML/JS/CSS 是否生效，以桥接函数或新样式存在为准，必要时给资源加时间戳破缓存。
- 用移动视口实测：今日学习台 `#btn-rcd` 入口 + 详情预设目标 + 弹层答题 + 报告补学跳转。

## 2.7 数据备份与题目难度标注（v2.6）

> 组件：`shared/js/components/data-export.js`；测试：`scripts/test-data-backup.mjs`；审计：`scripts/audit-question-difficulty.mjs`。

**跑回归测试**

```bash
node scripts/test-data-backup.mjs        # 8 项：空结构/有数据收集/往返/v1.0 兼容/非法输入/角色隔离/legacy 回写/缺失字段不覆盖
node scripts/audit-question-difficulty.mjs   # 诊断题难度覆盖审计（735/735，基础 392/中等 270/拔高 73）
```

**端侧接入**

1. 三端 `initDataExport({ role })`：h5 / student = `student`，teacher = `teacher`；入口按钮「📦 数据备份」。
2. 面板：完整备份/恢复区（导出 JSON v2.0；恢复 JSON 文件选择 + 二次确认）、分类 CSV、危险清除（同时清新键与旧键）。
3. 恢复只写备份中存在的字段（缺失字段不覆盖）；兼容 v1.0 备份（`userData`/`compliance`/设置）。
4. 难度标签：根因诊断答题卡 `.rcd-diff-tag diff-basic|diff-medium|diff-hard`，映射取 `CNPT.rootCause.DIFFICULTY_NAMES`。

## 2.8 提示模式 · 分步自查 · 预算排期 · 学习画像（v2.7）

> 组件：`root-cause-diagnosis.js`（buildHints/buildSelfCheck）、`fsrs-engine.js`（预算感知选卡）、`learning-profile.js`（画像）；调研笔记：`docs/RESEARCH-NOTES-v2.7.md`。

**跑回归测试**

```bash
node scripts/test-root-cause-diagnosis.mjs   # 45 项（新增提示/自查/计数）
node scripts/test-budget-plan.mjs            # 8 项（估算/贪心/裁剪/封顶）
node scripts/test-learning-profile.mjs       # 8 项（聚合/建议/转义）
```

**端侧使用**

1. **提示**：答题卡下方「💡 看提示」渐进显示（最多 3 条），用于「先看提示再作答」；使用计入 `hintCount`。
2. **自查**：答错后展示步骤级清单 + 「继续 →」，主动确认才进入下一题；计入 `selfCheckCount`；报告「🛟 答题辅助」可见两次数。
3. **今日学习台**：标题显示「今日排入 X · 约 Y 分 / 到期 Z」，超预算复习进入「⏳ 预算外顺延」分区，不丢失、可明天再做。
4. **学习画像**：学生端 / H5 点击「📊 我的学习画像」查看掌握分布、缺陷画像、最该补、复习元认知与建议（只读 localStorage）。
5. 修改时保持既有向后兼容字段（`review`、原统计键），不要删除旧的自动跳题路径（答对仍自动推进）。

## 2.6.1 主题研修相关任务（v2.4）

> 组件：`shared/js/components/theme-learning.js`；数据：`data/themes.json`；测试：`scripts/test-themes.mjs`。

**跑回归测试**

```bash
node scripts/test-themes.mjs   # 16 项：数据完整性/关联点存在/组件 API/未知主题空路径
```

**端侧接入（学生版 / H5）**

1. 入口：`#btn-theme`（学生版今日学习台 / H5 学习页），弹层 `#theme-modal`。
2. 流程：列表（3 主题 + 已掌握数）→ 详情（简介/目标/路线/活动/缺口）→ 「开始主题学习」→ 关弹层并打开第一个未掌握点详情（`showTopicDetail` / `showNodeDetail`）。
3. 约束：主题点必须是既有 id，顺序走 `CNPT.path.topologicalSort`；缺口必须展示（`gaps`），禁止伪造练习。
4. 实测注意：验证闭环时确认详情页确实打开（缓存会复现"点了没反应"的假象）。

## 2.7 教育管理者视角操作手册

> 本节专为教育管理者/教育局工作人员设计，介绍如何建设性使用知识图谱系统辅助管理决策

### 2.7.1 开展区域学情诊断

推荐步骤：

1. 收集学校使用数据（知识点掌握度、错题分布、学习路径完成率）
2. 利用图谱的"薄弱知识点"识别功能，输出区域薄弱点TOP20
3. 对比城乡、校际数据，定位均衡度短板
4. 生成《区域学科质量诊断报告》
5. 组织教研活动针对性改进

### 2.7.2 推进教材版本适配

推荐步骤：

1. 梳理区内学校使用的教材版本分布
2. 对照图谱现有版本覆盖情况（人教版/北师大/苏教/统编/外研/译林等）
3. 识别缺口版本（如西师版、冀教版、青岛版等）
4. 协调资源完成缺失版本的知识点映射
5. 组织对应版本教师验收适配准确性

### 2.7.3 建立质量监测体系

推荐步骤：

1. 定义区域质量监测指标（掌握率、优秀率、合格率、薄弱点改善率）
2. 配置数据采集机制（日报/周报/学期报）
3. 设置关键指标预警阈值
4. 建立"发现问题→分析归因→制定对策→跟踪改进"的闭环流程
5. 定期发布《区域教育质量监测报告》

### 2.7.4 组织教师培训

推荐步骤：

1. 区分四类培训对象：学科教师、信息技术教师、教研员、管理者
2. 开发分层培训材料（基础操作→深度应用→数据分析→管理决策）
3. 先行试点培养"种子教师"
4. 通过"种子教师→校本培训→全员覆盖"逐层推广
5. 建立常态化答疑与支持机制

### 2.7.5 保障数据安全合规

必做清单：

1. 编制并发布《隐私政策》《用户协议》
2. 建立数据分级分类制度
3. 确保学生数据本地存储、不上传云端（除非有明确授权）
4. 敏感报告输出前进行脱敏处理
5. 制定数据泄露应急预案

### 2.7.6 推进规模化推广

推荐路径：

```
准备期(1-3月) → 试点期(3-6月) → 扩展期(6-12月) → 常态化(12月+)
├─ 领导小组        ├─ 选定1-2校       ├─ 扩大至10-20校     ├─ 区域全覆盖
├─ 试点学校        ├─ 种子教师        ├─ 校本培训          ├─ 纳入云平台
├─ 合规文件        ├─ 数据收集        ├─ 迭代优化          ├─ 长效机制
└─ 培训材料        └─ 反馈优化        └─ 效果验证          └─ 经验输出
```

## 3. 推荐工作流

### 3.1 数据层改动

```bash
node scripts/merge.mjs
node scripts/compute-centrality.mjs
node scripts/enrich-topics.mjs
node scripts/generate-dependencies.mjs
node scripts/enrich-edge-explanations.mjs   # 可解释边：category/explain/explainSource
node scripts/generate-manifest.mjs
node scripts/validate.mjs

# 依赖质量评测（重复边/对称边/度分布/最长链/枢纽）
node scripts/evaluate-dependencies.mjs

# 诊断引擎离线基准（gap 检测/BKT 校准/题目区分度）
node scripts/evaluate-diagnostic.mjs

# FSRS-6 升级评估（官方公式 + 17→21 迁移对比）
node scripts/evaluate-fsrs-v6.mjs
# FSRS-6 影子日志消费（真实 reviewLog，输出间隔差分布）
node scripts/evaluate-fsrs-v6.mjs --logs=<导出的fsrs-state.json>

# 诊断题引用审计（孤儿题/候选映射；默认只报告）
node scripts/audit-diagnostic-questions.mjs

# FSRS 引擎回归测试（15 项：含 FSRS-6 内核/影子运行）
node scripts/test-fsrs-engine.mjs

# 校准 FSRS 参数（输入：导出的复习日志 JSON）
node scripts/calibrate-fsrs.mjs <导出文件.json> [--out=data/fsrs-params.json]
```

### 3.2 页面层改动

```bash
node build.mjs --standalone
node scripts/build-standalone.mjs
node scripts/build-split-standalone.mjs
node scripts/validate-build.mjs
```

### 3.3 完整交付前

```bash
node scripts/merge.mjs
node scripts/compute-centrality.mjs
node scripts/enrich-topics.mjs
node scripts/generate-dependencies.mjs
node scripts/enrich-edge-explanations.mjs
node scripts/generate-manifest.mjs
node scripts/validate.mjs
node scripts/evaluate-dependencies.mjs
node scripts/evaluate-diagnostic.mjs
node scripts/evaluate-fsrs-v6.mjs
node scripts/audit-diagnostic-questions.mjs
node scripts/test-fsrs-engine.mjs
node build.mjs --standalone
node scripts/build-standalone.mjs
node scripts/build-split-standalone.mjs
node scripts/validate-build.mjs
```

## 4. 高风险点清单

### 4.1 资源治理高风险

- 同名节点跨教材版本串挂
- 用宽松关键词把“圆”挂到“圆柱圆锥”
- 把聚合入口误写成精准直链

### 4.2 图谱性能高风险

- 把控件重新放回主画布浮层
- 恢复全量节点默认渲染
- 新增动画但没有销毁逻辑
- 新增缓存但没有失效机制
- 关掉聚合阈值或大图降级，让全量 4275 节点直接渲染
- 下钻后覆盖总览快照（`pc-graph.js` 的 `_lastTopics`），导致返回总览时停在子集
- FSRS 存储升级（v2→v3）时改动 `nextReview`，导致老用户排期突变

### 4.3 文档高风险

- 数据已经变了，README 还写旧数字
- 交互已经变了，DESIGN 还写旧布局
- 团队已经形成新约束，但 memory 没更新
- 新增评测脚本（evaluate-*）或模型后，PLAYBOOK 3.1/3.3 工作流与 DESIGN 模型清单未同步
- 可解释边（category/explain/explainSource）变更后，schema 与 validate 未同步

### 4.4 教育管理者视角高风险

- **数据安全事件**：学生隐私数据泄露（法规风险+公信力风险）
- **区域不平等加剧**：城乡数字鸿沟导致图谱只惠及城市学校
- **内容错误误导教学**：知识点失误导致区域性的教学偏差
- **推广受阻**：教师抵触或技术门槛过高导致推广失败
- **政策合规缺失**：未完成备案或缺乏隐私政策即推广至学校
- **可持续性断裂**：资金/人员变动导致项目无以为继

### 4.5 构建与交付高风险

- **独立版本路径断链**：构建脚本生成的HTML引用了不存在的文件路径，导致用户双击白屏
- **CDN依赖失效**：网络环境受限时D3.js无法加载，图谱无法渲染
- **构建产物未验证**：构建后未自动检查引用完整性，问题直到用户反馈才被发现
- **FSRS 参数未注入**：`data/fsrs-params.json` 更新后未重新构建，页面仍用旧参数（参数链路：`data/fsrs-params.json` → `shared/data/fsrs-params.js` + `window.__CNPT_FSRS_PARAMS__`）
- **大内嵌数据编码**：数据脚本必须注入在 `<meta charset>` 之后，并写 UTF-8 BOM，否则中文乱码

## 5. 新同学接手建议

### 5.1 学科/技术方向

建议按这个顺序熟悉项目：

1. `README.md`
2. `docs/PROJECT_RULES.md`
3. `docs/PROJECT_SKILL_PLAYBOOK.md`
4. `docs/PROJECT_MEMORY.md`
5. `docs/DESIGN.md`
6. `scripts/merge.mjs`
7. `scripts/validate.mjs`
8. `web/index.html`

### 5.2 教育管理方向

建议按这个顺序熟悉项目：

1. `README.md`
2. `docs/EDUCATION_MANAGER_REVIEW.md`（管理者视角复盘）
3. `docs/PROJECT_RULES.md`（重点关注第8章）
4. `docs/PROJECT_SKILL_PLAYBOOK.md`（重点关注2.7节）
5. `docs/TEACHER_REVIEW.md`（一线教师视角）
6. `docs/TEACHER_REVIEW_CHOZIXIAOSHENG.md`（培训机构视角）

## 6. 当前默认共识

- 体验优先于花哨
- 精准优先于覆盖
- 显式配置优先于隐式推断
- 结构复用优先于另起一套
- 任何会导致资源泄露、内存泄露、IO 泄露、CPU 常驻空转的实现，都不应进入长期方案
