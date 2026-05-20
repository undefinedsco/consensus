# Ontology 共识机制讨论

This page preserves the original research notes that preceded the product MVP.

## 起因

CLI agent 的 pod-thread-store.ts 中 chatId 硬编码为 `cli-default`，没有关联到 cwd。
讨论"chatId 应该跟 cwd 关联"这个业务语义应该怎么表达、记录在哪里。

## 核心问题

不是"加个字段"能解决的。自定义字段只解决自己的问题，不能解决下一个开发者的问题。
本体和表的区别 = 有共识 vs 没共识。
根源问题：如何形成共识？如何让共识自动化？

## 已有词汇调研

### sioc:has_space

- SIOC 中 Space 代表"站点/用户空间"
- domain 是 sioc:Item，range 是 sioc:Space
- 语义接近但粒度偏差：Space 偏站点级，cwd 是项目级
- 关键缺陷：未验证 meeting:LongChat 是否是 sioc:Item 的子类，如果不是则 has_space 不能合法使用

### schema:isPartOf

- 定义太宽泛："in some sense part of"
- 语义太弱，看到 Chat isPartOf X 不知道 X 是什么
- 不推荐

### DOAP

- 描述软件项目的词汇（项目名、仓库、语言）
- 没有"内容归属"概念，不直接契合
- 不推荐

## 用户三个关键立场

1. **不反对 AI 独裁** — 中心化效率最高，问题在于是否公正
2. **人类已在其中** — AI 训练数据就是人类知识总和，再让人投票是重复输入
3. **需要消除偏见的机制** — 参考陪审团

## 陪审团机制分析

### 现实陪审团消除偏见的机制

- **随机抽选** — 消除自选择偏见
- **Voir Dire 预审** — 主动过滤已知偏见
- **均等投票权** — 无知之幕，避免加权标准本身成为偏见源
- **一致裁决** — 保护异见，少数派声音必须被回应

### 映射到 AI ontology 共识

- 随机抽选 → 用不同训练来源、不同架构的模型
- Voir Dire → 检测并排除在特定领域有已知偏见的模型
- 均等投票 → 不因参数量大就给更高权重
- 一致裁决 → 要求所有参与模型收敛，非简单多数决

### LLM 陪审团已有研究

- **PoLL** (Panel of LLM evaluators) — 多个小模型组成陪审团比单个大模型更准确、偏见更少、成本低 7 倍
- **LMC** (Language Model Council) — 20 个 LLM 民主化基准测试
- **关键发现**：同一模型的多 agent 辩论会放大偏见（回声室），必须用不同模型家族
- **开放问题**：陪审团机制在"评估"场景验证过，但 ontology 建模是创造性决策

### 用户洞察：开放问题也可以二元化

- 任何开放问题都可以拆成"提案 → 投票"
- 类比立法过程：法律条文是创造性的，但最终都是投票通过的
- 提案和裁决分离 — 提案方可以有偏见，裁决方消除偏见

## 第一性原理分析

用户要求用第一性原理分解：

1. 如果有共识机制，什么指标会提高？
2. 有了指标，才能判断陪审团能不能提高共识
3. 如果陪审团能达成共识，陪审员应具备什么能力

### 指标定义

- 用户要求：指标必须可自动评估，否则评估本身又需要共识（死循环）
- 结果指标（复用率、互操作性、建模时间、歧义率）都难以自动评估
- **最终确定：IRI 分歧率** — 给 N 个不同 AI 同一个建模任务，看它们选择的 IRI 是否一致
- IRI 一致性是严格的：语义等价不算一致（如 dcterms:created vs schema:dateCreated 算分歧），因为共识的目标就是收敛到同一个 IRI
- 加权方式：不是投票权，而是 rollout 次数 — 按 AI 在 coding 市场的占比决定被调用次数，因为未来代码就是这些 AI 写的

### 分歧率的度量

- **分歧率 = 1 - (最高频 IRI 的选择次数 / 总 rollout 次数)**
- 可用标准 inter-rater agreement 工具：Fleiss' Kappa、Krippendorff's Alpha
- 阈值参考：Kappa > 0.8 几乎完美一致，0.6-0.8 实质一致

## 机制设计

### 三方角色分离

- **描述者**（当前建模的 AI 或人类）：只描述业务场景（competency question），不参与提案或裁决
- **提案者**（陪审团角色）：基于场景检索现有词汇表，独立提出 IRI 方案
- **裁决者**（陪审团角色）：评估各提案，判断是否达成共识

关键：描述者完全不参与词汇选择，只提供需求描述。提案者需要向描述者询问更多细节以消歧。

### 纯 AI 机制

- 个人权重算不出来，即使能算也小得可怜
- 人类的作用已通过训练数据进入 AI，再让人投票是重复输入
- **核心洞察：这件事未来必然达成共识（AI 会收敛），我们做的是加速进程，不是发明共识**

### 陪审团要求

- 必须知道现有广泛使用的词汇表（LOV、Schema.org、Dublin Core、SIOC...）
- 必须有全量数据和检索能力（RAG/工具调用，不能纯靠参数记忆）
- 必须能处理新案例（现有词汇都不合适时能识别出来）

### 待细化参数

1. 提案者数量：≥ 3，必须来自不同模型家族
2. 裁决者数量：奇数，≥ 3，与提案者不同家族
3. 辩论轮次：参考 Multi-Agent Debate 研究 2-3 轮后收益递减，但 ontology 场景可能不同
4. 共识阈值：需实验确定

## 两个时间尺度

### 微观时间：辩论收敛

一次共识过程内部，辩论轮次 t 下的分歧率衰减。

DeGroot 模型：`分歧率(t) = 分歧率(0) × λ₂^t`，λ₂ 是影响矩阵第二大特征值。

### 宏观时间：社会收敛（用户核心关注）

AI 不断写新代码改造社会，某些 IRI 自然胜出的演化过程。

- **Pólya Urn 模型**：越多人用的词汇越容易被新代码采用（正反馈），最终锁定到一个。可算锁定概率和预期锁定时间
- **Bass Diffusion Model**：技术采纳 S 曲线，可预测"什么时候过半数 AI 收敛到同一个 IRI"
- **Arthur (1989) Increasing Returns**：多个竞争标准，正反馈下必然锁定，但锁定到哪个有随机性

**共识机制的价值 = 在自然锁定发生之前，通过陪审团提前选出"对的那个"，避免锁定到次优选择。**

预测公式思路：

```text
P(IRI_x 成为事实标准 | 当前各 AI 的选择分布, AI 市场份额变化趋势)
```

## 论文与参考文献

### 直接相关

| 文献 | 价值 | 场景一致性 |
| --- | --- | --- |
| PoLL (Verga et al. 2024) | 多小模型 > 单大模型，成本低 7x | 评估 vs 创造性决策，"多模型优于单模型"可迁移 |
| Multi-Agent Debate (Du et al. 2023) | 辩论轮次、收敛行为 | 事实性问答 vs ontology，轮次行为可参考 |
| LLM for OE (SWJ SLR) | LLM 在 OE 全生命周期能力 | 用户推荐，待完整阅读 |
| OntoURL Benchmark | 自动化测试 AI ontology 理解 | 可直接用于测试陪审员资质 |

### 数学工具

| 工具 | 用途 |
| --- | --- |
| Condorcet 定理 + Condorcet-Young 扩展 | 陪审团规模理论下界（需多选扩展） |
| Fleiss' Kappa / Krippendorff's Alpha | 分歧率标准化度量 |
| DeGroot / Bounded Confidence / Deffuant 模型 | 微观辩论收敛建模 |
| Pólya Urn / Bass Diffusion / Arthur Increasing Returns | 宏观社会收敛建模 |
| Power Analysis | 实验前计算所需样本量 |
| Sequential Testing | 边跑边判断是否有足够证据停止 |

### 可改造的评测集

| 评测集 | 改造方式 |
| --- | --- |
| OAEI (Ontology Alignment Evaluation Initiative) | alignment 任务改成"给定场景选 IRI"，gold standard 用参考映射 |
| OntoURL (57,303 问题) | Understanding 维度直接测试 AI 词汇认知 |
