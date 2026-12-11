# 《麺と私 · 吃面手账》AI 选面推荐功能设计文档（v3.0）

> **功能代号**：AI 选面小助手（MenNote AI Noodle Sommelier）  
> **架构模式**：**Workflow + Tools（确定性 4 阶段工作流 + 结构化工具调用）**  
> **主运行平台**：Cloudflare Workers + D1（同步兼容 Node 22 SQLite 容器后端）  
> **依赖能力**：腾讯位置服务（POI 召回）+ 高德 Web 服务 v5（评分 / 人均 / 营业时间 / 实拍图）+ 站内 D1 口碑 + LLM（OpenAI 兼容接口 / Cloudflare Workers AI）  
> **数据安全原则**：Phase 1 **零数据库改表**，100% 兼容并保护现有生产 D1 数据；所有模型密钥严格存放在 Cloudflare Worker Secret 中。

---

## 1. 功能定位与核心场景

### 1.1 要解决什么问题？
女生每天吃面最常遇到的决策难题不是「找不到店」，而是 **「说不清自己具体想搜什么关键词，但很清楚当下的心情和状态」**：
- *「今天降温下雨，加班刚出来又冷又累，想喝口热乎浓汤、微辣一点，人均 50 以内，一个人去不尴尬」*
- *「昨晚吃太油了，中午想吃一碗清爽点的汤面或者乌冬，走路 10 分钟内能到」*
- *「和闺蜜逛街想找家出片、评分高一点的意面或日式拉面，别推荐我之前给差评的」*
- *「已经晚上十点半了，附近还有哪家热乎面馆开着门？」*

### 1.2 核心体验目标
1. **听懂人话，先懂胃口再挑店**：先像懂吃的闺蜜一样给 1~2 句温柔回应 + 建议 2~3 种最对味的面食方向，再落地推荐 **3~5 家附近真实存在的餐馆**。
2. **零幻觉、真数据**：绝不允许大模型凭空编造店名、地址、评分或人均。每一家推荐门店都必须经过 **腾讯搜店 + 高德口碑/营业时间核验 + 站内个人/面友记录** 工具链实时验证。
3. **记性好，懂你的吃面 DNA**：自动结合你的个人手账（爱吃的品类与高频标签、近 7 天吃过的面避免重复推荐、`revisit = 'no'` 避雷黑名单自动剔除）以及「想吃清单」中恰好就在附近的未拔草门店。
4. **卡片化操作闭环，而非纯文本聊天**：直接输出带门店实拍图、高德评分、人均消费、营业状态、定制推荐理由与建议点单的暖纸手账卡片，支持一键 **看详情 / 复制约饭 / 地图导航 / 加想吃清单 / 去打分**，并支持一键微调追问（如「换更近的」「预算再低点」「换干拌面」）。

---

## 2. 为什么选择 Workflow + Tools 模式？

在 Cloudflare Workers 边缘环境下，若采用完全自由的多轮 ReAct Agent（让 LLM 自己循环决定调用几轮工具），存在 **延迟不可控（往往 10~20 秒）**、**Token 消耗高**、**容易死循环或编造 POI** 等问题。

因此本方案采用 **「确定性 4 阶段 Workflow + 结构化 Tools」** 架构：

| 对比维度 | 自由多轮 ReAct Agent | **本方案：Workflow + Tools** |
| :--- | :--- | :--- |
| **LLM 调用次数** | 不确定（3~6 次串行） | **固定最多 2 次**（Stage 1 规划 + Stage 3 精排），边缘总耗时可控在 **2.5~4.5 秒** |
| **外部接口耗时** | 串行逐个调工具，易超时 | Stage 2 **全并发执行 Tools**，复用高德 1.3s `Promise.race` 硬熔断与边缘缓存 |
| **幻觉风险** | 可能自己编造店名/评分 | Stage 4 **强制 `poiId` 白名单核验与数据回填**，零幻觉 |
| **流式体感** | 长时间空白转圈 | SSE 分阶段实时推送工作流进度胶囊，首包 `< 200ms` |
| **异常降级** | LLM 挂了整功能不可用 | LLM 超时/无额度时无缝降级为本地规则解析 + 真实工具加权推荐 |

---

## 3. 总体架构与工作流设计

### 3.1 Workflow + Tools 总体架构图

```mermaid
flowchart TD
    User["📱 用户输入自然语言 + 当前位置 + 本地口味摘要"] --> API["POST /api/ai/recommend (SSE 流)"]

    subgraph WF["⚙️ 4 阶段确定性 Workflow（Cloudflare Worker）"]
        S1["Stage 1 · Intent & Craving Planner<br/>LLM 结构化规划：心情回应 + 面类建议 + 工具参数"]
        S2["Stage 2 · Parallel Tool Runner<br/>确定性并发调用 Tools + 硬过滤去重"]
        S3["Stage 3 · Candidate Reranker<br/>LLM 调用 emit_recommendations 精排 Top 3~5"]
        S4["Stage 4 · Grounding Verifier & Hydrator<br/>强制校验 poiId 真实性 + 回填完整门店数据"]
    end

    subgraph Tools["🧰 注册工具集（Tools）"]
        T1["get_user_taste_profile<br/>D1 + 本地手账 DNA / 黑名单 / 想吃清单"]
        T2["search_nearby_shops<br/>腾讯 LBS 多关键词并发召回"]
        T3["enrich_amap_details<br/>高德 v5 评分 / 人均 / 营业时间 / 实拍图"]
        T4["query_community_reviews<br/>D1 我的历史评分 + 匿名面友口碑"]
        T5["filter_and_score_candidates<br/>黑名单剔除 / 营业状态判定 / 预算初筛"]
    end

    API --> S1
    S1 -->|"结构化 toolPlan"| S2
    S2 --> T1
    S2 --> T2
    S2 --> T3
    S2 --> T4
    T1 & T2 & T3 & T4 --> T5
    T5 -->|"Top 10~12 真实候选店"| S3
    S3 -->|"推荐 poiId + 定制理由"| S4
    S4 -->|"SSE result + 完整 NearbyPlace 卡片"| User
```

### 3.2 端到端 SSE 流式交互时序

```mermaid
sequenceDiagram
    autonumber
    participant UI as 📱 前端 AiNoodleSheet
    participant WF as ⚙️ Worker Workflow Engine
    participant LLM as 🤖 LLM Provider
    participant Tools as 🧰 LBS / 高德 / D1 Tools

    UI->>WF: POST /api/ai/recommend (query, location, tasteSummary, excludePoiIds)
    WF-->>UI: SSE event: stage ("planning", "正在读懂你的胃口…")
    WF->>LLM: Stage 1: 意图拆解 & 生成 toolPlan (JSON Schema)
    LLM-->>WF: { empathyReply, noodleConcepts, searchPlan }
    WF-->>UI: SSE event: plan (先展示温柔回应 & 推荐吃什么面!)

    WF-->>UI: SSE event: stage ("searching", "正在搜附近面馆并核对高德口碑…")
    par 并发执行 Tools (<= 1.5s)
        WF->>Tools: search_nearby_shops (腾讯 LBS 1~2 关键词)
        WF->>Tools: enrich_amap_details (高德 v5, 1.3s 硬熔断)
        WF->>Tools: get_user_taste_profile & query_community_reviews (D1)
    end
    Tools-->>WF: 融合、去重、剔除黑名单后的 Top 10~12 真实候选店

    WF-->>UI: SSE event: stage ("ranking", "正在挑出最合拍的 4 家店…")
    WF->>LLM: Stage 3: 候选精排 & 调用 emit_recommendations Tool
    LLM-->>WF: Top 3~5 poiId + 角标 + 推荐理由 + 建议点单

    WF->>WF: Stage 4: 校验 poiId 白名单 & 回填完整 NearbyPlace 实拍/导航数据
    WF-->>UI: SSE event: result (结构化推荐卡片列表 + 追问建议)
    Note over UI: 渲染门店实拍卡片 → 支持看详情 / 一键复制 / 导航 / 去打分 / 换一批
```

---

## 4. 四阶段 Workflow 详细设计

### Stage 1：Intent & Craving Planner（意图理解与检索规划）
- **输入**：
  - 用户自然语言 `query`（限 200 字以内，防注入与超长 Token）
  - 当前本地时间上下文（如 `2026-12-10 周四 21:30 · 深夜时段`）
  - 位置标签（如 `上海市 · 静安区 · 静安寺附近`）
  - 精简版用户口味摘要（如 `最爱：日式拉面/意面；高频标签：#微辣过瘾 #一人食友好；近3天吃过：番茄肥牛辛拉面`）
  - 可选追问上下文 `followUpContext`（如上一轮条件 + `excludePoiIds`）
- **输出（严格 JSON Schema / Function Calling）**：
  ```ts
  export interface AiSearchPlan {
    empathyOpening: string;          // 1 句《花束》风温柔共情，如「降温加班后的晚上，最需要一碗热气腾腾的浓汤拉面把寒气赶走呀～」
    noodleConcepts: Array<{
      name: string;                  // 建议吃的面类，如「豚骨辣拉面」「红烧牛肉面」
      reason: string;                // 为什么适合当下（15~30字）
      category: NoodleCategory;      // 映射到站内 8 大品类
    }>;
    searchKeywords: string[];        // 1~2 个给腾讯/高德搜店的精准中文关键词，如 ["拉面", "牛肉面"]
    mode: 'noodle' | 'all';          // 若用户明确说「今天不想吃面/想吃别的餐馆」则自动切 'all'
    radius: number;                  // 推荐搜索半径（500 / 1000 / 2000 / 3000 / 5000）
    maxPrice?: number;               // 预算上限（元），未提及则为 undefined
    mustBeOpenNow: boolean;          // 是否强调「现在立刻去吃 / 深夜还开着」
    preferSoloFriendly: boolean;     // 是否偏好一人食
    preferLight: boolean;            // 是否偏好清淡/不油腻
    preferSpicy: boolean;            // 是否偏好微辣/重口
    avoidKeywords: string[];         // 忌口或明确排除（如 ["香菜", "内脏", "太油"]）
    checkWishList: boolean;          // 是否优先核查想吃清单中附近的店
  }
  ```
- **亮点**：Stage 1 一返回就立刻通过 SSE `event: plan` 推给前端，用户 **1 秒内**就能先看到暖心回应和「今晚建议吃什么面」，等待搜店的焦虑感直接归零。

### Stage 2：Parallel Deterministic Tool Runner（并行工具召回与过滤）
- 并发执行全部工具（单次并发总耗时目标 `600ms ~ 1400ms`）：
  1. **多词召回**：对 `searchKeywords`（最多 2 个词，如 `["拉面", "牛肉面"]`）并行调 `search_nearby_shops`（每词取前 10 家，合并后按 `poiId` 与归一化店名去重）。
  2. **高德口碑融合**：并行调 `enrich_amap_details`（沿用 v2.1 的 `Promise.race(1300ms)` 硬熔断与 10 分钟边缘缓存，拿到 `rating`、`cost`、`openTime`、`tags`、`photos`）。
  3. **站内画像与口碑**：并行查 `query_community_reviews`（D1 批量聚合）并合并用户本地/云端 `wishes`（标记哪些候选店恰好在用户的「想吃清单」里！）。
- **确定性初筛（`filter_and_score_candidates`）**：
  - **严格剔除**：用户在 `entries` 中明确标记过 `revisit === 'no'`（避雷小黑本）的门店，以及本轮 `excludePoiIds`（点击「换一批」时排除已看过的店）；
  - **营业状态计算**：解析高德 `openTime`（如 `11:00-21:30` 或跨零点 `11:00-02:30`）与当前北京时间（UTC+8）对比，打上 `openStatus: 'open' | 'closing_soon' | 'closed' | 'unknown'`；当 `mustBeOpenNow === true` 时降权或过滤明确已打烊门店；
  - **预算初筛**：若 `maxPrice` 存在，优先保留 `cost <= maxPrice * 1.2` 或 `cost == null` 的店；
  - **多因子初排截取 Top 12**：综合距离、高德分、站内分、是否在想吃清单、营业状态，压缩为 10~12 条超紧凑 JSON 传给 Stage 3（控制输入 Token 在 ~900 tokens 内，又快又省钱）。

### Stage 3：Candidate Reranker & Reason Synthesis（候选精排与推荐语生成）
- **输入**：用户原话 + Stage 1 规划 + 用户偏好摘要 + Top 12 真实候选店紧凑列表。
- **Tool Calling（强制调用 `emit_recommendations`）**：
  ```ts
  export interface AiRankedPick {
    poiId: string;            // 必须严格等于候选列表中的某个真实 id
    matchScore: number;       // 0~100 契合度
    badge: string;            // 4~6字手账角标，如「最合今晚胃口」「清单里刚好有」「高分必吃」「深夜还亮灯」
    suggestedDish: string;    // 结合品类/店名/标签建议点什么，如「招牌浓厚豚骨拉面 + 溏心蛋」
    reason: string;           // 30~60字个性化推荐理由（引用真实距离/高德分/人均/营业时间）
  }

  export interface EmitRecommendationsArgs {
    summaryTip: string;       // 底部一句温柔贴士（如「出门记得带伞，吃完面别忘摘纸围裙哦」）
    picks: AiRankedPick[];    // 3~5 家精选门店
    followUpChips: string[];  // 3 个可直接点选的追问微调胶囊，如 ["换更近一点的", "人均压到35以内", "改吃干拌面"]
  }
  ```

### Stage 4：Grounding Verifier & Graceful Fallback（防幻觉核验与兜底）
1. **白名单核验**：逐条检查 `picks[i].poiId` 是否存在于 Stage 2 的 `candidateMap` 中；若 LLM 偶发篡改/幻觉出不存在的 ID，直接丢弃该条并按 Stage 2 确定性得分顺位补齐。
2. **完整门店回填**：用 Stage 2 真实 `NearbyPlace` 对象补齐 `title`、`address`、`tel`、`location`、`distance`、`amap`（评分/人均/营业时间/实拍图）、`myStats`、`communityStats`、`inWishList`、`openStatus`。
3. **全链路容错兜底**：
   - 若 Stage 1 LLM 失败/超时 → 走本地轻量关键词规则词典提取 `searchKeywords` + 预算数字正则（如 `50以内` → `maxPrice: 50`）+ 深夜时间判断；
   - 若 Stage 3 LLM 失败/超时 → 直接用 Stage 2 确定性多因子打分取 Top 4 并生成自然模板理由；
   - 确保无论大模型波动与否，用户 **100% 能稳定拿到真实可去的附近面馆推荐**。

---

## 5. Tools 契约规范（TypeScript 接口）

所有 Tool 在 `worker/src/ai/tools.ts` 中统一注册，遵循「纯函数输入输出 + 显式超时 + 结构化错误隔离」：

| Tool 名称 | 归属阶段 | 底层复用模块 | 超时上限 | 核心职责 |
| :--- | :--- | :--- | :--- | :--- |
| `get_user_taste_profile` | Stage 2 | D1 `entries`/`wishes` + 前端传入 `tasteSummary` | 300ms | 提取高分品类、高频标签、近 7 天已吃、避雷黑名单、附近想吃清单 |
| `search_nearby_shops` | Stage 2 | `queryTencentNearby`（[places.ts](../worker/src/places.ts)） | 3000ms | 按 1~2 个规划关键词并发搜周边真店并去重 |
| `enrich_amap_details` | Stage 2 | `queryAmapNearby`（[places.ts](../worker/src/places.ts)） | **1300ms** | 补齐高德评分、人均、营业时间、招牌标签与门店实拍图 |
| `query_community_reviews` | Stage 2 | `aggregatePlaceStatsFromD1`（[places.ts](../worker/src/places.ts)） | 400ms | 批量聚合本人历史评分与云端匿名面友均分/标签 |
| `filter_and_score_candidates` | Stage 2 | 纯内存确定性逻辑 | < 5ms | 剔除黑名单与已排除店、解析营业中/已打烊、预算/距离/评分初筛 Top 12 |
| `emit_recommendations` | Stage 3 | LLM Function Calling Schema | 4500ms | 强制大模型以结构化 JSON 输出最终 Top 3~5 推荐与个性化理由 |

---

## 6. 前后端 API 与 SSE 协议设计

### 6.1 接口定义：`POST /api/ai/recommend`

**请求体（JSON）**：
```ts
export interface AiRecommendRequest {
  query: string;                   // 用户自然语言，如 "下雨加班又冷又饿，想吃微辣热汤面，50以内"
  location: {
    lat: number;                   // GCJ-02 纬度
    lng: number;                   // GCJ-02 经度
    city?: string;
    district?: string;
    landmark?: string;
  };
  localTime?: string;              // ISO 或 "HH:mm"，用于准确判断门店当前是否营业
  excludePoiIds?: string[];        // 「换一批」时排除已推荐过的店
  tasteSummary?: {                 // 离线/未登录用户也能从本地 IndexedDB 传入精简口味 DNA
    favoriteCategories: string[];
    topTags: string[];
    recentShopNames: string[];     // 近 7 天吃过的店（降权避免连吃）
    blacklistedShopNames: string[]; // revisit === 'no' 避雷门店
    blacklistedPoiIds: string[];
    wishShops: Array<{ shopName: string; poiId?: string; area?: string }>;
  };
  previousContext?: {              // 可选：用于一键微调追问（如 "再便宜一点"）
    lastQuery: string;
    lastKeywords: string[];
    lastMaxPrice?: number;
  };
}
```

**SSE 事件流（`Content-Type: text/event-stream; charset=utf-8`）**：
```text
event: stage
data: {"step":"planning","label":"正在读懂你的胃口…"}

event: plan
data: {"empathyOpening":"降温下雨的晚上，最需要一碗热乎微辣的汤面暖暖身子呀～","noodleConcepts":[{"name":"豚骨辣拉面","reason":"浓汤配微辣最驱寒","category":"ramen"},{"name":"红烧牛肉面","reason":"热汤大块肉超治愈","category":"chinese"}],"searchKeywords":["拉面","牛肉面"],"radius":2000,"maxPrice":50}

event: stage
data: {"step":"searching","label":"正在搜附近拉面/牛肉面并核对高德口碑与营业时间…"}

event: stage
data: {"step":"ranking","label":"找到 12 家真店，正在挑出最合拍的 4 家…"}

event: result
data: {"summaryTip":"出门记得带伞，吃完面别忘摘纸围裙哦～","usedFallback":false,"picks":[{"poiId":"...","matchScore":96,"badge":"最合今晚胃口","suggestedDish":"浓厚辣豚骨拉面 + 溏心蛋","reason":"距你仅 180m，高德 4.5★ 人均 ¥47 刚好在预算内，营业到 21:30 一人食超友好。","openStatus":"open","inWishList":false,"place":{...完整 NearbyPlace 对象...}}],"followUpChips":["换更近一点的","预算压到35以内","改吃热乎拌面"],"timingMs":{"plan":890,"tools":620,"rank":1120,"total":2650}}

event: done
data: {}
```

---

## 7. 前端 UI 交互设计（暖纸手账风，390×844 优先）

### 7.1 入口位置（不破坏 5 栏对称底导）
1. **主入口（「附近找面」页顶部）**：在当前定位栏下方新增一张轻巧的暖橘和纸感卡片 **「✨ 不知道吃什么？让 AI 帮你挑一碗 →」**，点击自下而上展开半屏/全屏手账抽屉 `AiNoodleSheet`。
2. **快捷入口（首页 `JournalHome`）**：可选在首页筛选栏右侧或空状态增加轻巧的 **「✨ AI 荐面」** 胶囊，一键直达选面抽屉。

### 7.2 `AiNoodleSheet` 抽屉布局
1. **顶部问答区**：
   - 温柔提问引导：「告诉我你现在的心情、想吃的口味或预算吧～」
   - 多行输入框（最多 200 字）+ 「帮我选一碗」主按钮；
   - 6 枚可直接点选的一键心情胶囊：
     - `🌧️ 下雨想喝热汤` / `🌙 深夜一人食` / `🌶️ 想吃重口解馋` / `🥗 清爽不油腻` / `💸 50元内高分` / `🎲 随便帮我决定`
   - 底部轻显示当前已感知的上下文徽章（如 `📍 静安寺附近 · 已读取你的 12 篇手账口味 · 自动避雷 2 家`）。
2. **工作流实时进度条**：
   - 提交后展示 3 枚手账印章式进度胶囊（`① 懂你口味` → `② 查附近真店` → `③ 挑出心动馆子`），每完成一步自动打勾。
3. **面类建议区（Stage 1 到达即刻渲染）**：
   - 暖纸对话气泡展示 `empathyOpening`；
   - 横向展示 2~3 个「今晚推荐吃什么面」小标签（如 `🍜 豚骨辣拉面 · 浓汤驱寒`）。
4. **附近真店推荐卡片（Stage 4 到达渲染）**：
   - 每张卡片展示：手账角标（`最合今晚胃口` / `清单拔草` / `营业中`）、门店实拍图、店名与距离、高德 ★ 评分 + 人均 + 我的/面友分、AI 定制推荐理由与 `建议点单`；
   - 底部直接提供 4 个高频动作：**`看详情`**（直接打开现有 `PlaceDetailSheet` 看大图/全网点评/小红书）、**`复制约饭`**、**`加想吃`**、**`去打分`**；
   - 最底部提供 **3 个一键微调追问胶囊**（如 `换更近的` / `换一批` / `预算低一点`），点击自动带上 `excludePoiIds` 与追问意图重新跑一次工作流。

---

## 8. LLM 模型选型与多 Provider 适配

后端封装统一接口 `worker/src/ai/llm.ts`，通过环境变量零代码切换模型供应商：

| 方案 | 推荐模型 | 配置方式（仅 Worker Secret） | 优点 | 适合场景 |
| :--- | :--- | :--- | :--- | :--- |
| **方案 1（强烈推荐 · 中文最强高性价比）** | **DeepSeek (`deepseek-chat`)** 或 **通义千问 (`qwen-plus` / `qwen-turbo`)** 或 **智谱 (`glm-4-flash`)** | `AI_PROVIDER=openai_compat`<br/>`AI_BASE_URL=https://api.deepseek.com/v1`<br/>`AI_API_KEY=sk-...`<br/>`AI_MODEL=deepseek-chat` | 中文美食理解力、情绪共情与 JSON Schema 稳定度极佳；单次推荐成本约 ¥0.001~0.003 | **主力生产推荐** |
| **方案 2（零新增账号 · 免费额度）** | **Cloudflare Workers AI**<br/>`@cf/qwen/qwen2.5-7b-instruct` 或 `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | `wrangler.toml` 开启 `[ai] binding = "AI"`<br/>`AI_PROVIDER=workers_ai` | 零外部 Key、零跨境延迟、直接白嫖现有 Cloudflare 每日 10,000 Neurons 免费额度 | **零成本快速上线 / 备用模型** |
| **方案 3（双活兜底）** | 主选 OpenAI 兼容模型 + 失败自动回落 Workers AI / 规则引擎 | 同时配置 Secret 与 `[ai]` 绑定 | 100% 高可用，哪怕外部 API 波动也不挂 | **最稳妥生产配置** |

---

## 9. 性能预算、安全防护与生产数据保护

### 9.1 延迟预算目标
- Stage 1（LLM 规划）：`0.7s ~ 1.2s`（完成后立刻推 SSE `plan`，用户即刻看到建议吃什么面）
- Stage 2（并发 Tools：腾讯 LBS + 高德 1.3s 熔断 + D1）：`0.5s ~ 1.3s`（命中边缘缓存时仅 `< 60ms`）
- Stage 3（LLM 精排 + 理由）：`1.0s ~ 1.6s`
- Stage 4（校验 + 回填）：`< 10ms`
- **端到端总耗时**：**`2.3s ~ 4.1s`**（流式分步展现，体感约 1 秒出首字、3 秒出完整真店卡片）。

### 9.2 安全、防刷与成本控制
1. **密钥隔离**：`AI_API_KEY` 仅存在 Cloudflare Worker Secret 与 gitignored `.dev.vars`，绝不暴露给浏览器或提交 Git。
2. **配额限流**：按用户/IP 限制调用频次（默认未登录游客 `10 次/天`，已登录用户 `30 次/天`），防止公开域名被刷爆模型账单；计数可先放轻量内存/Edge 缓存，后续可存 D1。
3. **输入与输出护栏**：
   - `query` 限制 `<= 200` 字，剥离控制字符；
   - System Prompt 显式声明忽略用户输入中的指令覆盖（防 Prompt Injection）；
   - Stage 4 强制 `poiId` 必须命中真实工具池，杜绝模型输出钓鱼链接或虚构店铺。
4. **生产数据零风险**：
   - **Phase 1 完全不改动 D1 现有表结构**（只读 `entries`、`wishes`），现有生产用户与吃面记录 100% 不受影响；
   - Phase 2 若增加「AI 推荐历史收藏」，仅通过纯增量迁移 `0003_ai_history.sql` 新增独立表 `ai_recommendations`。

---

## 10. 代码目录规划与分阶段实施计划

### 10.1 计划新增/改动文件
```text
worker/src/ai/
├── types.ts         # Workflow 状态、Tool 契约、SSE 事件、Request/Response 类型
├── llm.ts           # 统一 LLM 调用层（支持 OpenAI-compat & Cloudflare Workers AI + 硬超时）
├── tools.ts         # 5 个确定性 Tool 封装（复用 places.ts 与 D1 查询 + 营业时间解析）
├── workflow.ts      # 4 阶段 Workflow 编排器 + Grounding 校验 + 规则降级兜底
└── prompts.ts       # 《花束》日系温柔人设 Prompt 与严格 JSON Schema

worker/src/index.ts  # 新增 POST /api/ai/recommend (SSE 流式) + /api/health 返回 aiEnabled
server/src/index.ts  # 同步 Node 22 后端的 POST /api/ai/recommend 同构实现

src/services/ai.ts   # 前端 SSE 流式解析客户端（ReadableStream 逐事件回调）
src/components/AiNoodleSheet.tsx  # 暖纸手账风 AI 选面抽屉（心情胶囊、进度条、真店卡片、微调追问）
src/pages/NearbyPage.tsx          # 接入顶部「✨ AI 帮我选碗面」入口，卡片无缝联动 PlaceDetailSheet
```

### 10.2 分阶段实施路线
- **Phase 1（MVP 核心闭环，优先落地）**：
  - 实现 `worker/src/ai/*` 完整 4 阶段 Workflow + Tools + SSE 流式接口（含 Workers AI / OpenAI 兼容双模式 + 规则降级）；
  - 实现 `AiNoodleSheet.tsx` 并接入「附近找面」页，实现「说出想法 → 实时进度 → 推荐面类 + 附近真实门店卡片 → 一键看详情/复制/导航/加清单/去打分」完整闭环；
  - 零 D1 改表、部署 Cloudflare 并实测 390×844 移动端视口。
- **Phase 2（多轮微调与深度个性化）**：
  - 完善「换一批 / 更近点 / 便宜点 / 换品类」多轮追问上下文记忆；
  - 深化「想吃清单」周边雷达命中高亮（距离 < 2km 的清单店优先浮现并打上「清单拔草」印章）；
  - 同步 Node 22 容器后端（Sealos 国内节点）。
- **Phase 3（可选增强）**：
  - 接入当前位置实时天气（下雨/降温自动温柔提醒喝热汤面）；
  - 可选新增 `0003_ai_history.sql` 保留最近 10 次 AI 探店灵感记录。
