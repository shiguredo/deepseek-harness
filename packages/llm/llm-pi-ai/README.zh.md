---
description: "面向用户与维护者的 pi-ai 多提供方适配器说明：通过 pi-ai 目录与手工声明网关路由 harness LLM（大语言模型）服务。"
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-pi-ai

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-llm-pi-ai` 通过一份配置把模型请求路由到多个 pi-ai 提供方、OpenAI 兼容网关或自托管服务器。已安装的 pi-ai 提供方提供默认值；本构建内置 Ollama Cloud 与 Akamai Inference，并从 Fireworks 目录派生 Fireworks Nexus；自定义路由自行声明端点和协议。profile、凭据以及按模型配置的 peak 目的地都按请求解析，因此设置变更会在下一个请求生效，无需重启。受支持的提供方可以使用已存储的 OAuth 或交互式密钥登录，并通过跨进程锁刷新凭据，在适配器运行期间还可在后台刷新。本包可以在没有路由时启动，并在用户设置添加路由后将其激活。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

当组合需要通过 pi-ai 的提供方目录、或通过 pi-ai 已安装目录未描述的网关路由模型请求时挂载本插件。`providers` 字典配置本条目自己的路由：每个键都是请求用 `GenerateOptions.provider` 选择的提供方路由名。需要添加路由而又不重写该字典的配置层，改为写一个[提供方条目](#add-a-route-from-another-composition-layer)。

适配器接受 LLM 服务的[仅供请求使用的 user 输入](../llm/README.zh.md#use-this-package)，并可将其与持久历史混用。user 身份与来源不会进入 pi-ai 内容；assistant 回放元数据和工具调用关联仍由持久消息携带。

### 何时选择

当同一组合服务多个提供方、某条路由需要 pi-ai 目录默认值并修正少数字段、或必须通过自有端点与协议到达手工声明网关时，选择本适配器。当部署不需要其他提供方时，选择 `dsh-llm-deepseek` 直连 DeepSeek 路由。两个适配器可以同时挂载，因为它们的路由名不冲突；注册其他适配器已拥有的路由会导致插件加载失败。

### 本构建内置的路由

pi-ai 的已安装目录是它所随附的每个提供方的权威答案，被它命名的路由都使用该答案。pi-ai 从未听说过的提供方则一无所获，因此本构建内置了 **Ollama Cloud**（`ollama-cloud`）：仅声明凭据的 profile 即会解析出 `https://ollama.com/v1`、OpenAI Responses 协议，以及该服务的模型及其真实的上下文窗口、输出上限、输入模态与推理等级。DeepSeek V4.1 Flash 的两个快照共用名称 `DeepSeek-V4.1-Flash`，并把各自的构建号 `1017` 或 `1214` 显示为选择器徽标。该路由键属于该云服务；本地 Ollama 服务器仍作为手工声明路由，使用部署赋予它的任意 id。该内置路由无需任何配置，且没有任何一处是硬编码到 profile 上的：声明 `baseURL`、`api`、`models` 或 `modelOverrides` 仍按字段覆盖，因此把该路由指向代理或修正某个容量与目录路由的行为完全一致。内置目录未命名的模型会像任何手工声明条目一样，依据路由的 `defaultContextWindow` 与 `defaultMaxTokens` 解析。profile 未指定名称时，选择器显示内置的产品名。**Akamai Inference**（`akamai`）也按同样方式内置，通过 `https://api.akamai-inference.com/v1` 上的 OpenAI Chat Completions 提供其模型页面在 2026 年 12 月 21 日下线后列出的 11 个聊天模型。

**Fireworks Nexus**（`fireworks-nexus`）是从已安装目录派生的 Nexus 订阅路由。它保留已安装 Fireworks 的协议实现以及逐模型的兼容性与推理元数据，但提供的是录制的 `nexus model list --json` 快照中的模型 id（通常是短 id；网关尚不能解析短 id 的路由使用完整资源 id），并采用 Nexus 的显示名称、上下文与输出上限和图片输入支持。`auto`、选定的 DeepSeek 别名与 1017 快照（`deepseek-flash-latest`、`deepseek-v4p1-flash`、`deepseek-v4p1-flash-1017`、`deepseek-v4p1-flash-1017-flex`、`deepseek-v4p1-flash-1017-ultrafast`）、`serverlessMode: "spot"` 与 `serverlessMode: "flex-spot"` 的路由会被省略。`serverlessMode: "flex"` 的路由会被提供。1214 快照显示共享名称 `DeepSeek V4.1 Flash`（以及 `DeepSeek V4.1 Flash Ultra-fast`、`DeepSeek V4.1 Flash Flex`），并带有 `1214` 徽标，而不是在名称中重复构建号。该路由只通过自己的凭据引用认证，例如 `apiKeyEnv: FIREWORKS_NEXUS_API_KEY`；它绝不会借用基础提供方原生的 `FIREWORKS_API_KEY` 查找，`fireworks` 保持不变。录制的列表未命名的模型在该路由上不可用。

内置路由的推理等级来自内置数据而非配置。无论请求什么都会继续思考的模型不会提供 `off` 等级，因此选择器不会呈现提供方会忽略的设置。每个等级都带有自己的线上拼写，而 `off` 会作为抑制思考的参数值发送，而不是省略该字段。

### 配置提供方路由

每个 profile 都可以设置 `retryPolicy`；省略时使用 normal mode、最多重试五次。`apiKeyEnv` 是按请求经 harness 凭据 seam 解析的凭据引用，因此配置文件绝不包含密钥；解析为空的引用会让请求以 `MISSING_CREDENTIAL` 失败。省略它会让路由保持已配置但无密钥（configured-but-keyless）状态，对已安装目录路由而言即交由 pi-ai 提供方原生的环境发现。

```yaml
- name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      openai:
        apiKeyEnv: OPENAI_API_KEY
        baseURL: https://proxy.example.com:8443
        reasoning: high
        requestImagePixelBudget: 4194304 # total pixels; 2048 by 2048 default
        requestImageMaxDimension: 3000  # override catalog width and height limits
        requestImageMaxBytes: 1048576   # hard per-image cap before allocation
        requestImageBudgetCount: 20     # fixed number of equal budget shares
        maxRequestImageBytes: 20971520   # accumulated base64 payload
        maxRequestImages: 50             # retained image occurrences
        imageOffloadCountQuantum: 10     # oldest images offloaded per count overflow
        retryPolicy:
          mode: normal
          maxRetries: 3
      anthropic:
        apiKeyEnv: ANTHROPIC_API_KEY
        models:
          - id: claude-sonnet-4-6
            contextWindow: 200000
      acme-gateway:
        displayName: Acme Gateway
        apiKeyEnv: ACME_GATEWAY_API_KEY
        api: openai-completions
        baseURL: https://gateway.acme.example/v1
        compat:
          thinkingFormat: deepseek
        models:
          - id: acme-think
            name: Acme Think
            contextWindow: 262144
            defaultReasoningEffort: high
            reasoningEfforts:
              off:
              high: high
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `apiKeyEnv` | 无 | 按请求解析的凭据引用；省略时交由 pi-ai 环境发现 |
| `displayName` | 提供方名 | 选择器界面显示的标签 |
| `api` | 目录协议 | 协议格式；仅目录不提供的路由需要 |
| `baseURL` | 目录端点 | 路由上所有模型的端点 |
| `models` | 已安装目录 | 整体替换路由目录；每个条目从已安装模型取默认值 |
| `modelOverrides` | 无 | 重塑个别已安装目录模型，而不替换其余模型 |
| `compat` | 目录检测 | 无法识别端点的协议兼容开关 |
| `defaultContextWindow` | `1,000,000` | 未描述模型的容量回退 |
| `defaultMaxTokens` | `128,000` | 未描述模型的输出上限回退 |
| `requestImagePixelBudget` | `4,194,304` | 每张确定性请求图片的总像素预算 |
| `requestImageMaxDimension` | 目录中的宽高上限，缺失的上限默认为 2000 像素 | 为每张请求图片的宽度和高度设置相同的上限 |
| `requestImageMaxBytes` | 目录的 base64 上限换算为原始字节；否则为 `1 MiB` | 分摊前的单图硬上限；显式配置会覆盖目录上限 |
| `requestImageBudgetCount` | `20` | 图片总预算的固定分摊张数，与当前保留图片数量无关 |
| `maxRequestImageBytes` | `20 MiB` | base64 图片载荷总上限，保留图片超过时请求以 `IMAGE_OFFLOAD_REQUIRED` 失败 |
| `maxRequestImages` | `50` | 保留请求图片数量上限，保留图片超过时请求以 `IMAGE_OFFLOAD_REQUIRED` 失败。默认值取 Azure OpenAI 的 50 张上限；提供方接受更多图片的路由应调高 |
| `imageOffloadCountQuantum` | `10`，不超过 `maxRequestImages` | 每次数量超限时省略的最老图片数 |
| `retryPolicy` | normal，5 次重试 | 由 `dsh-llm-retry` 执行的提供方自有重试策略 |

适配器按所选提供商和模型读取 `inputLimits.images.resize`。未设置 `requestImageMaxDimension` 时，宽度和高度分别采用目录中的上限，缺少哪一项就将该项设为 2000 像素。`requestImagePixelBudget` 仍限制总像素数。

目录还提供单张图片的 base64 字节上限。`requestImageMaxBytes` 按原始编码字节覆盖单图上限。最终硬上限为 `min(3 × floor(maxRequestImageBytes / (4 × requestImageBudgetCount)), requestImageMaxBytes 或目录上限或 1 MiB)`，其中目录上限通过 `3 × floor(catalogBytes / 4)` 换算。总预算须为每份预算至少提供 4 个 base64 字节。默认每张图分得 0.75 MiB，20 张达到该上限的图片最多占用 20 MiB base64 载荷。历史增长不会改变分摊张数。`maxRequestImages` 单独控制保留图片数量。

pi 不暴露单独的软字节目标，共享编码器的 `imageTargetBytes` 等于最终 `maxImageBytes`。质量阶梯结束后仍超限的图片会继续缩小尺寸并重新编码，直到满足上限；无法满足的极小上限会明确报错。存储附件保持不变。图片描述和截图坐标使用最终编码尺寸。调大 `requestImageBudgetCount` 会减小每张图的分配额度，调小则增加额度；总预算仍按实际载荷执行。

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-llm-pi-ai)是每个受支持字段及其 JSDoc 的穷尽式真源。

<a id="add-a-route-from-another-composition-layer"></a>
### 由其他配置层添加路由

设置 `providers` 的 patch 会替换此前各层的整个字典，因此只需添加路由的配置层改为写一个提供方插件 `@deepseek-ai/dsh-llm-pi-ai/provider` 的条目。条目的配置是 `provider` 中的路由键，以及与它并列的上表各 profile 字段。部署方的 home patch 以这种方式添加自己的提供方，Models 页写入 profile patch 的字典保持原样。

```yaml
- insert:
    - id: llm-pi-ai-team-gateway
      name: '@deepseek-ai/dsh-llm-pi-ai/provider'
      config:
        provider: team-gateway
        displayName: Team Gateway
        apiKeyEnv: TEAM_GATEWAY_API_KEY
        api: openai-completions
        baseURL: https://gateway.team.example/v1
        models:
          - id: team-large
```

适配器条目把各提供方条目的路由与自身字典的路由一并提供。多处声明同一条路由时，组合后条目列表中位置最靠后的那处生效，字典按适配器条目所在的位置计：home patch 或 `--patch` overlay 添加的条目会替换字典中同一路由的条目，该条目移除后字典条目重新生效。一个路由键只选择一份 profile，因此部署方的提供方若要与用户自己的同厂商提供方并列出现，应给条目使用独立的路由键并设置 `displayName`。只有路由键与已安装的 pi-ai 提供方同名时，才继承该提供方的端点、协议和模型；使用其他键的条目需要声明 `api`、`baseURL` 和 `models`。

Settings 以条目 id 为每个提供方条目提供独立表单；对由 home patch 或 overlay 添加的条目的写入会被配置编辑器拒绝。Models 页把这个表单识别为 pi-ai profile：它把该条目的路由与字典的路由并列列出，不提供删除，并以 pi-ai 卡片打开，显示该条目运行时的配置。在卡片中输入的密钥保存在该条目指名的凭据引用下。

### 登录提供方

pi-ai 提供登录的提供方可以通过 harness 授权 seam 登录：流程提供 OAuth 或交互式密钥提示（密钥键入 pi-ai 自己的登录提示，而非设置表单），得到的凭据存储在 harness 凭据存储的 `llm-pi-ai/<provider id>` 记录中。存储的登录在其路由的 `apiKeyEnv` 覆盖之下完成认证，并在存储的跨进程锁下自行刷新；退出登录即删除存储记录。落在记录文法之外——小写连字符标识符——的手工声明路由键无法登录，因为对它的记录写入会以 `LlmError('UNSTORABLE_PROVIDER_ID')` 拒绝；这类路由改用 `apiKeyEnv` 或提供方 ambient 设置认证。

存储的登录会在签发方记录的到期时间前不久自动刷新。若签发方提前吊销了访问令牌，被拒绝的请求会在凭据存储的锁内交换一次刷新令牌，并在新凭据上重试，因此仍可刷新的吊销无需人工介入。若交换被拒绝，流会报告需要重新登录，而不是留下提供方的原始拒绝信息。

适配器运行期间，还会扫描使用已存储登录的有效路由 profile（未设置 `apiKeyEnv` 的 profile）的已存储 OAuth grant，并按 `oauthRefresh.intervalMs` 的周期在记录的到期时间之前通过同一存储锁刷新 grant。首次扫描在启动时运行，因此安装停止期间过期的 grant 会在任何请求之前完成交换；之后的扫描按该间隔重复。`oauthRefresh.enabled` 关闭扫描；`oauthRefresh.leadMs` 限制到期前最早何时刷新（剩余有效期不足该 lead 四倍的 grant 在剩余有效期过去四分之三后刷新）；`oauthRefresh.intervalMs` 同时决定 grant 尚未过期时交换失败后的重试间隔。若其他进程或登录已替换 grant，扫描会跳过它；交换失败会保留 grant，只记录同一连续失败中的首次失败，并在 grant 的记录到期时间过去后停止重试。

`openai` 是唯一在登录时标识应用安装实例而非路由的提供方。[OpenAI 的指南](https://developers.openai.com/siwc/token-sharing-open-source)面向开源与本地托管的 app 描述该流程：客户端动态注册、请用户授权 ChatGPT 计划用量，并为运行它的主机发送稳定的 `ext_agent_host_id`。本适配器在首次登录前将主机 ID 保存在 `$DSH_HOME/agent-host-id`，并以 `urn:uuid:<uuid>` 形式发送；该 ID 不是凭据，也不会随复制到另一台主机的凭据一同迁移。Codex 流程开头会提供免头显（headless）的设备代码登录与浏览器登录二选一；本适配器以浏览器登录回答该问题，因为本界面通过浏览器或其重定向 URL 完成，与在另一页面输入代码无关。harness 以 `deepseek-harness` 名义介绍自己，并自行命名这两个账号登录：`openai` 流程沿用 OpenAI 公布的「Continue with ChatGPT」，`openai-codex` 流程显示为「OpenAI (ChatGPT plan)」——pi-ai 自己的名称只数了它编写时的两档套餐，而 OpenAI 帮助中心为计划用量列出 Go、Plus、Pro 与 Business 订阅者。只有部署设置 `chatGptSignIn: true` 时才提供该流程，因为开启它意味着请用户在这里使用自己的 ChatGPT 计划；否则该路由改用 API key 登录。资格由 OpenAI 判定：[其帮助中心](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)为计划用量列出 Go、Plus、Pro 与 Business 订阅者，授权流程要么授予、要么拒绝，被拒的用户、工作区或策略由请求路径以 `subscription_sharing_user_not_eligible` 回答。Business 工作区还有本适配器不读取的第二道门：Standard 与 Premium 席位在工作区自身控制下使用所含额度，按量计费席位仅在获准后使用工作区额度，因此同一次登录可能在一个工作区可推理、在另一个不行。同意页面、计划额度、用量设置，以及该集成所遵循的[「使用 ChatGPT 登录」条款](https://openai.com/policies/sign-in-with-chatgpt-terms/)均属 OpenAI，因此本适配器只陈述这些事实，不作额外声明。这些条款同时界定了集成 app 可做的事：请求来自用户自己的运行时，计划只服务签约的用户与其连接的 app，且登录本身不得向用户收费——这正是本适配器把凭据存放在运行它的主机上、绝不跨人共享计划的原因。付费或远程托管服务需先完成 OpenAI 的[Sign in with ChatGPT 流程](https://openai.com/form/sign-in-with-chatgpt-interest/)，且一个人的计划不得供多人使用。

### 解析模型目录

profile 的 `models` 列表会替换而非扩展路由的已安装目录；每个条目从同 id 已安装模型取未设置字段的默认值，因此把路由收窄到两个模型、修正一个容量或添加比已安装目录更新的模型都是一行编辑。`modelOverrides` 无需该代价即可重塑个别已安装目录模型——修正一个模型，保留其余三十七个——当它与 `models` 列表并存、位于手工声明路由上、或点名目录未描述的模型时会被拒绝，因为静默不变的模型会成为别人日后寻找的拼写错误。

### 在公布的高峰时段切换提供方

`models` 条目可以声明 `peak`：该模型在其公布的高峰窗口内，请求改发往的目的地。时段是提供方的价格政策而非部署的偏好，因此随公布低峰价的那几个模型的目录数据一起内置，配置只说明此期间请求去往哪里。Ollama Cloud 对 `deepseek-v4.1-flash:1017` 与 `deepseek-v4-pro:0813` 在工作日 UTC 12:00 至 18:00 计高峰价，其余时刻与整个周末按低峰价计。

```yaml
providers:
  ollama-cloud:
    apiKeyEnv: OLLAMA_CLOUD_API_KEY
    models:
      - id: deepseek-v4.1-flash:1017
        peak:
          - provider: opencode-go
            model: kimi-k3
            apiKeyEnv: OPENCODE_GO_API_KEY
```

路由保留自己的提供方、端点与显示名，因此 Session 日志与所有选择器保持同一稳定身份，只有线上请求随窗口变化。

目的地不必属于本适配器。已安装目录未描述的目的地会经由部署以该 id 注册的路由执行——`deepseek-official` 就是本构建与本适配器并列挂载的原生 DeepSeek 路由——LLM 服务在配置路由的身份下把请求分派到那里：

```yaml
providers:
  ollama-cloud:
    apiKeyEnv: OLLAMA_CLOUD_API_KEY
    models:
      - id: deepseek-v4.1-flash:1017
        peak:
          - provider: deepseek-official
            model: deepseek-flash
```

已注册的目的地解析自己的凭据，因此其窗口不点名 `apiKeyEnv`。只使用第一个目的地。

已安装目录描述的目的地在本适配器内运行，无论它是否有自己的 profile；配置会拒绝不提供它将收到的模型的目的地。本适配器无法描述的目的地运行在部署以该 id 注册的路由上，该路由拥有自己的模型与凭据；设置写入会拒绝没有适配器提供的路由，YAML 加载则会在首次需要它的请求上失败。该模型在目的地自带 `model` 时就是它，否则是被路由模型自身的 id，因此窗口可以把请求换到同一提供方或另一提供方的另一个模型。目录目的地的 `apiKeyEnv` 与路由自身的一样按请求解析；它本身也是已配置路由时，未点名凭据则沿用该路由的凭据，而仅为已安装目录所知的目的地则交由 pi-ai 提供方原生的环境发现。运行在自己路由上的目的地会拒绝 `apiKeyEnv`。

在本构建未随附窗口的模型上声明 `peak` 会在加载时被拒绝，因为配置无法回答的时段是一条永远不会触发的路由规则。仍带旧形状时段的已存储条目会按其目的地读取，内置时段生效。

报告的身份不变：配置的提供方、模型 id、推理强度以及 Session 日志都保持所选值，而线上的请求发往窗口点名的候选——候选项自带 `model` 时用它，否则用被路由模型自身的 id——容量取自执行路由为该候选保存的描述符。需要确知实际处理请求的后端时，应查阅该提供方自身的记录。模型目录会公布这些窗口，选择器因此可以在窗口生效时标记该模型。发往另一适配器路由的历史会从提供方中立内容开始，因为 replay 状态属于产生它的适配器。

### 带推理（reasoning）与协议兼容运行

`reasoningEfforts` 声明模型可选择的 thinking 等级：每个键都是选择器提供的等级，其值是分派时在协议中发送的拼写，因此 `max: ultra` 可以为拥有自有词汇的网关重命名等级。声明 `off` 表示该模型支持关闭思考；其值可以留空，此时 pi-ai 发送协议自己的指令：Responses 协议为 `reasoning.effort: "none"`，Anthropic Messages 为 `thinking: {type: disabled}`，Chat Completions 不发送任何内容，除非 `compat.thinkingFormat` 选择了厂商格式。未声明 `off` 时，Responses 协议与 Anthropic Messages 不带任何推理参数；`deepseek` 与 `openrouter` 格式同样不发送，`zai`、`qwen` 与 `qwen-chat-template` 格式仍会发送各自的关闭字段，Gemini 则发送为零的思考预算，对按等级思考的模型发送最低等级。省略该字段时保留已安装目录条目的能力；`false` 声明非推理模型。对于 pi-ai 无法识别的端点，`compat` 开关重塑请求——哪个角色携带系统提示词、哪个字段限制输出、thinking 等级如何传递——可逐路由、逐模型配置。条目与已安装目录都没有尺寸的模型，会采用路由的 `defaultContextWindow` 与 `defaultMaxTokens` 回退值。

确切模型元数据将 `reasoning.efforts` 按可选强度从低到高排列。配置函数可从该列表中选择，再由 `prepareCall()` 校验具体强度。适配器只接收解析后的控制项。模型的 `defaultReasoningEffort`（写在 `models` 条目或 `modelOverrides` 中）设置请求未指定等级时使用的等级；该等级必须由解析后的模型提供，否则解析会拒绝该路由。profile 的路由级 `reasoning` 优先于模型默认值，模型默认值又优先于 `off`：pi-ai 把未指定等级的请求按 `off` 执行，因此支持 `off` 的模型在模型与 profile 均未设置其他等级时以它作为 `defaultEffort`，不支持 `off` 的模型只有在模型设置默认值时才报告默认等级；未设置时，其请求携带的内容即所在协议在未声明 `off` 时发送的内容。选择 `off` 不保证禁用推理：以省略推理字段表达该值的协议会沿用网关默认行为。所选等级下产生的推理 token 都计入该请求的输出上限。

对于自托管 Chat Completions 端点，`thinkingTokenBudgetField` 选择推理预算参数，`vllmPriority` 在服务端启用优先级调度时设置整数调度优先级。模板参数接受 `$var: thinking.budget`。`openai-responses` 网关可设置 `supportsMaxOutputTokens: false` 来省略 `max_output_tokens`；Azure 与 Codex 传输会忽略这个共享兼容字段。这些控制均需显式启用；目录拥有的 Anthropic effort 和回退能力不是可配置开关。

端点接受时，`anthropic-messages` 路由可以声明 `supportsMidConvoSystemMessages` 和 `supportsMidConvoToolChanges`。两者同时声明后，对话期间添加或移除工具时，请求的 `tools` 列表保持不变：路由把每次变化作为 `tool_addition` 或 `tool_removal` 块放在后续 `system` 消息中发送，并携带 `inline-tools-2026-09-15` beta。已安装目录未收录的模型在任何路由上都需要这项声明，因为它没有可继承这些能力的目录条目。只声明 `supportsMidConvoToolChanges` 不产生效果。端点不接受这些请求形式的目录路由把该字段设为 `false`，随后在 `tools` 中发送当前工具。路由自行设置 `anthropic-beta` 请求头时，必须在其中写出该 beta，因为配置的请求头会替换 pi-ai 计算出的列表。

Gemini 路由可设置 `thinkingConfig` 和 `requiresToolCallId`。已安装目录为其中的 Google 模型设置了这两项。对于目录未收录的模型，pi-ai 根据模型 id 判断，因此使用 pi-ai 无法识别的 id 的 Gemini 3 或更新模型（例如手工声明路由上的 `gemini-helium`）会收到 token 预算且不带工具调用 id，直到路由或模型设置 `thinkingConfig: level` 和 `requiresToolCallId: true`。

### 运行时更改配置

每次操作捕获当前 `providers` Config 引用。新增或修改的 provider 配置在表单持久化前验证；未更改的目录故障仍可编辑。路由集合或重试策略变化时原子更新注册；如果其他适配器已拥有所请求的路由，则保留先前路由。提供方条目的 profile 字段变化会就地生效，变更后的条目在保存前校验；路由已被其他适配器拥有的条目只让自身失败。配置重载移动条目后，适配器会重新判定每条路由由哪处声明生效。

### 从端点发现模型

插件会回答「该提供方可以提供哪些模型？」，供配置界面正在编辑或起草的路由使用。已安装目录提供的路由——或本构建内置的路由——直接由该目录回答，不发网络请求，并将其 `input` 数组保留为发现结果的 `inputModalities`；只有两者均未描述的路由才会经网络询问。`openai-completions` 与 `openai-responses` 使用带 bearer 鉴权的 `GET {baseURL}/models`，`anthropic-messages` 则以 `x-api-key` 和 `anthropic-version` 使用原生 `GET /v1/models?limit=1000` 语义；其列表 URL 接受带或不带末尾 `/v1` 的 API 根地址，因为网关文档两种写法都会发布，且只有该列表 URL 会归一化这一段，模型请求收到的仍是配置原样的 `baseURL`。`google-generative-ai` 以 `x-goog-api-key` 使用 `GET {baseURL}/models?pageSize=1000`，因为其 `baseURL` 已包含 API 版本，例如 `/v1beta`。已配置且具名的路由会在 Host 内部提供已存凭据与 profile `headers`，因此通过 `cordis.patch.yml` 或 Cordis 配置设置的部署标头可以到达模型发现请求，但不会成为发现请求或 Models 页面的字段；表单中新键入的密钥仍优先于已存凭据。解析器接受标准 `data` 数组或富信息 `models` 对象，并归一化每个候选的 id、显示名、上下文窗口与最大输出 token 数；Anthropic 的 `max_input_tokens` 与 `max_tokens` 会进入相同容量字段，即使对象条目点名了另一个规范 id，对象键仍是请求 id，原始类型的对象属性会被忽略，缺失的显示名则回退到该请求 id。Gemini 的回答则是 `models` 数组：每个 `name` 去掉 `models/` 前缀后成为请求 id，`displayName`、`inputTokenLimit` 与 `outputTokenLimit` 填入相同字段，`supportedGenerationMethods` 不含 `generateContent` 的条目会被跳过。回答是界面可以提供给用户采纳的候选元数据——不存储任何内容，`cordis.patch.yml` 仍然是决定路由服务内容的唯一事实。

### 失败与恢复

pi-ai 不提供且本构建未内置的路由需要 `api`、`baseURL` 与非空 `models` 列表；无法服务的 profile 会在写入处被拒绝，并点名路由与模型。内置路由无需其中任何一项，仅声明凭据的 profile 即按原样可服务。失败携带稳定 code：无法使用的凭据以 `INVALID_CREDENTIAL` 失败并点名路由与引用，`apiKeyEnv` 引用解析为空的路由以 `MISSING_CREDENTIAL` 失败，未配置模型以 `UNKNOWN_MODEL` 失败，终止性提供方失败则区分 `QUOTA` 与暂时性 `RATE_LIMIT`。`GenerateOptions.stop` 以 `UNSUPPORTED_OPTION` 被拒绝，因为 pi-ai 的通用流式 UI 无法跨提供方保证它。

Config 更新严格验证发生变化的 provider。初始加载将已存储的目录故障保留为可编辑的 provider 诊断；未更改的故障 provider 不阻止其他编辑。可用模型仍可选择，无法解析的模型在网络 I/O 前失败。修复或删除问题配置会清除其诊断。

只修改 `displayName`、`apiKeyEnv` 或 `baseURL` 而未解决提供方的模型配置错误时，保存仍会被拒绝。例如，OpenRouter 路由的模型 `111` 缺少 `api` 时，不能单独保存路由名称的修改：需要在同一份编辑草稿中修复或删除该模型，再保存完整的提供方配置。中间修复状态保留在草稿中，直到整条提供方配置通过校验；其他提供方可以独立保存。

模型发现会解析各路由的凭据配置。缺少必需凭据时返回空目录；其他解析错误继续抛出。使用原生认证或无需密钥的路由保留其配置的目录。此检查不会探测推理端点。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节解释适配器背后的设计；可观察行为已在[使用本包](#use-this-package)中完整说明。

### 设计理念

适配器建立在不可变快照与按操作解析之上。每个操作都会在第一次 `await` 前捕获整个快照——profile 加一个持有每条路由所构建 `Provider` 的 `createModels()` 集合——配置变更会构建新集合而非修改使用中的集合，因此在一个配置下开始的请求绝不会在另一个配置下结束。路由自己的凭据引用经 harness seam 解析，并以请求 `apiKey` 选项传入，pi-ai 将其视为优先级最高的 auth 覆盖——这正是明确失败引用语义的所在。该覆盖未覆盖的一切都经集合自身的 auth 到达 pi-ai：凭据存储持有登录写入、刷新轮换的记录（以 `llm-pi-ai/<provider id>` 寻址），auth context 回答提供方解析时提出的 ambient 问题。两者跨快照保持稳定，因此配置变更重建集合时不会忘记谁已登录。运行时 import 使用 pi-ai 的 provider、API 与 utility 入口；`src/models.ts` 提供本适配器所需的少量 model helper，而不会求值 pi-ai 聚合入口。

初始提示词文本和可用工具分别使用 pi-ai 的 `Context.systemPrompt` 与 `Context.tools`；后续系统消息和工具更新保留在 `Context.messages` 中。pi-ai 负责规范化这些字段，并应用所选协议的序列化规则。用户和工具文本块保持独立，由 pi-ai 序列化。系统文本（包括 developer 更新）在交给 pi-ai 前用空行拼接，因为 pi-ai 原本会用单个换行符拼接独立的系统文本块。初始提示词和 system-reminder 回退使用相同的分隔符。空文本块会被忽略。系统文本块会先去除首尾空白，因此仅含空白的块也会被忽略；用户和工具文本保留其空白。

<a id="request-headers"></a>
### 请求头

插件可通过同步的 `llm-pi-ai/request-headers` waterfall 贡献模型不可见的传输元数据。每次推理调用提供不可变的路由元数据（`PiAiRequestHeaderContext`）和从 profile 标头复制出的独立 `Headers`；配置名称仅大小写不同时，以最后一个条目为准。端点来自已准备的模型，因此并发调用与配置变更不会交换请求头状态。监听器修改该副本、调用 `next()`，并在返回时释放对它的引用；所属插件卸载时，`ctx.on()` 会移除注册。Harness 的应用标识在所有贡献器之后写入，pi-ai 接收独立的标头记录。

该事件覆盖有无 Session id 的推理调用及辅助调用，不用于模型发现。贡献器异常或无效 HTTP 标头会在推理发送前以 `REQUEST_HEADERS` 使调用失败，不发送部分准备好的请求。失败信息包含 provider 和贡献器的顶层错误消息，该消息必须排除凭据与标头值。原生标头校验可能在 `TypeError` 中回显值，因此 TypeError 详情与非 Error 抛出值改用安全的排查提示；嵌套 cause 仍附在抛出的错误上，但不会复制到公开失败信息中。贡献不会改变消息、工具 schema 或 Session 日志。直接使用 `PiAiAdapter` 的调用方可提供等效的 `prepareHeaders` 回调。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | Config 快照、目录及路由注册 |
| [`src/auth.ts`](src/auth.ts) | 覆盖 harness 凭据平面的凭据存储与 ambient auth context |
| [`src/background-refresh.ts`](src/background-refresh.ts) | 为有效路由的已存储 OAuth grant 安排后台刷新 |
| [`src/login.ts`](src/login.ts) | 面向提供登录的已安装提供方的授权流程 |
| [`src/registry.ts`](src/registry.ts) | `ctx.piAiProviders`：各提供方条目添加的路由，按组合后的条目列表排序 |
| [`src/provider-row.ts`](src/provider-row.ts) | 提供方条目插件，以 `@deepseek-ai/dsh-llm-pi-ai/provider` 导出 |
| [`src/config.ts`](src/config.ts) | Profile schema、解析与可服务性校验 |
| [`src/catalog.ts`](src/catalog.ts) | 已安装目录集成与漂移门禁 |
| [`src/bundled-catalog.ts`](src/bundled-catalog.ts) | 本构建描述而 pi-ai 目录未随附的路由 |
| [`src/derived-catalog.ts`](src/derived-catalog.ts) | 从已安装提供方目录派生的路由 |
| [`src/fireworks-nexus.generated.ts`](src/fireworks-nexus.generated.ts) | 生成的 Fireworks Nexus 模型快照 |
| [`src/provider-data.ts`](src/provider-data.ts) | 配置界面使用的认证与端点生成数据 |
| [`src/models.ts`](src/models.ts) | 基于 pi-ai 窄入口的 model collection、静态 provider 与 reasoning level |
| [`src/provider.ts`](src/provider.ts) | 受支持协议表与提供方构建 |
| [`src/context.ts`](src/context.ts) | Harness 到 pi-ai 的上下文转换、图片处理、回放恢复 |
| [`src/stream.ts`](src/stream.ts) | 把 pi-ai 事件转换为 harness `StreamChunk` 值 |
| [`src/replay.ts`](src/replay.ts) | 带版本的 `ReplayEnvelope` 存储与校验 |
| [`src/prefix-binding.ts`](src/prefix-binding.ts) | 请求前缀变化后省略 Anthropic thinking |
| [`src/discovery.ts`](src/discovery.ts) | 面向配置界面的端点询问 |

### 注册与目录

插件会在可配置提供方目录中声明它能认证的每个已安装目录提供方，并加入每条内置路由与当前 profile 声明的每条路由，因此配置界面可以在任何路由存在之前提供完整目录。目录列出了模型却没有聊天模型的提供方（例如只有分类器模型）不进入目录，也不注册登录流程，因为本适配器只分派聊天请求。每个条目都携带 `declared`——pi-ai 是否在该键下不提供任何内容——因为只有适配器能区分手工声明路由与收窄目录路由。内置路由不是 `declared`：pi-ai 同样不为它提供任何内容，但本适配器描述了它，因此它的行为等同随附路由，而不是部署自创的路由。目录条目以 `defaultBaseURL` 表示提供方的固定端点或全部模型共用的固定端点，以 `baseURLEnv` 表示端点配置变量，以 `nativeAuth` 表示认证变量和 OAuth 可用性。不同模型的端点和未展开的 URL 模板不会显示为单一固定默认值。路由注册具有原子性：与其他适配器冲突的候选集合会让此前路由继续服务。零路由的裸挂载即休眠姿态：settings 分节或提供方条目提供 profile 前不注册任何内容，两者都为空时路由随之消失。提供方条目所服务的路由，目录以该条目寻址，条目的整个配置分节就是 profile；其余路由以 `providers` 字典中的条目寻址。

<a id="generated-provider-metadata"></a>
### 生成的提供方元数据

[`scripts/gen-provider-data.ts`](scripts/gen-provider-data.ts) 负责生成 [`src/provider-data.generated.ts`](src/provider-data.generated.ts)。它通过公开 resolver 和模拟的 `AuthContext` 回答，探测空配置、单个变量及变量后缀组合下的环境读取。resolver 失败时使用临时兼容入口的 `findEnvKeys`。当前所有认证变量都来自 resolver，无需认证变量补充。生成器会报告回退；缺少回退数据时生成失败。它不读取真实凭据，不启动登录流程，也不发送模型请求。探测覆盖已安装的 resolver，不能证明所有依赖具体变量值的分支。

端点数据来自公开的提供方及模型目录，以及 URL 中的大写变量占位符。Azure、Vertex 和 Bedrock 需补充认证上下文之外读取的变量。运行时读取目录不执行探测。依赖范围保持不变。用户安装的新版本新增提供方时，重新生成之前不显示其认证变量提示。已有提供方的环境变量名和端点发生变化时，也会继续使用生成快照，直到重新生成。环境提示只检查列出的凭据引用，不检查 AWS profile 或 Google 应用默认凭据等提供方管理的文件。

更新 pi-ai 或修改生成器后，先按更新的锁文件安装依赖，再从仓库根目录运行以下命令：

```sh
pnpm run gen-provider-data
pnpm run verify-provider-data
git add packages/llm/llm-pi-ai/src/provider-data.generated.ts
```

检查生成的 diff，并一同暂存依赖或生成器的改动。不要手工编辑生成文件。生成失败时，先解决错误再提交。

暂存 `pnpm-lock.yaml`、本包的 `package.json`、生成器或生成文件时，`pre-commit` 钩子会直接运行 `node_modules/.bin/tsx packages/llm/llm-pi-ai/scripts/gen-provider-data.ts --check --cached`，无需 Git 客户端的 PATH 中有 `pnpm`。它将暂存的生成文件与基于已安装依赖和当前生成器计算的预期数据比较，不改写或暂存文件。只更新工作区文件还不够；生成文件也必须暂存。检查报告元数据过期时，请重新运行上述命令，再尝试提交。即使本地钩子未触发，CI 仍会基于检出文件和按锁文件安装的依赖运行 `pnpm run verify-provider-data`。

Fireworks Nexus 有自己的生成器：[`scripts/gen-fireworks-nexus.ts`](scripts/gen-fireworks-nexus.ts) 从录制快照渲染 [`src/fireworks-nexus.generated.ts`](src/fireworks-nexus.generated.ts)，快照位于 [`scripts/fixtures/fireworks-nexus-models.json`](scripts/fixtures/fireworks-nexus-models.json)。它只读取该 fixture 与已安装的 Fireworks 目录，不运行 Nexus CLI，也不发起网络请求。生成时会省略 `auto`、`deepseek-flash-latest`、`deepseek-v4p1-flash`、`deepseek-v4p1-flash-1017` 快照（含 `deepseek-v4p1-flash-1017-flex`），以及按 `serverlessMode` 或 id 后缀识别的 spot / flex-spot 路由。已安装目录未列出的路由从 Nexus 给出的基础模型继承协议元数据。更新时，在有 CLI 的环境用当前的 `nexus model list --refresh --json` 输出替换 fixture，运行 `pnpm run gen-fireworks-nexus && pnpm run verify-fireworks-nexus`，检查差异，并暂存 fixture 与生成文件。如果列表中的模型在已安装的 Fireworks 目录中既没有对应条目、也没有已安装的基础模型，生成会失败，直到补充协议元数据。单元测试会比较生成文件与录制 fixture。

### 回放与词汇

成功 assistant 响应会存储带版本的、无损 JSON 回放状态，与产生它们的提供方和模型放在一起——响应级事实加每个流式块一条逐块条目。请求时，`LlmRuntime` 仅当同一适配器实例拥有两条路由时才传递回放状态；适配器校验它并恢复原生响应 id、提供方签名与可选的 `providerThinkingLevel` effort 元数据，缺失的 effort 元数据仍保持缺失。回放会对照 assistant 来源校验请求模型身份，并用它保留同模型签名；提供方报告的响应模型仅作为诊断元数据。回放状态缺失或无法使用时会降级为提供方无关内容，并保留 assistant 来源中必需的提供方和模型。pi-ai 工具调用参数是解析后的对象，因此适配器解析输入并重新字符串化输出，以符合 harness 原始 JSON 约定；pi-ai 流内错误事件映射为终止 `finish` 分片。 协议转换仅作用于请求副本。从 A 切换到 B 再切回 A 时，存储的内容保持完整，包括空文本块、工具 id、原始块顺序和原生回放元数据；发给不同提供方、API 或模型的请求会省略不受支持的签名和推理块。缺少原生元数据的降级回放也会省略推理。切回原模型时，有效的原生回放会保留已存储的推理。

Anthropic 可以将每个已签名 thinking 块绑定到生成它时的请求前缀：系统提示词、工具和此前的消息。执行此检查的账户和请求会拒绝回放过期块的请求。因此，Anthropic Messages 响应会将其请求上下文的 SHA-256 摘要记录为 `prefixDigest`。后续 Anthropic Messages 请求会在每个回放响应之前重新计算重建前缀的摘要；摘要不同时，例如在压缩、工具结果裁剪、图片卸载或系统提示词或工具变化之后，省略该响应的已签名 thinking 与 redacted thinking。不含 `prefixDigest` 的回放状态（在此检查出现之前写入）按同样方式处理，从而修复已经失败的对话。文本、工具调用和未签名 thinking 保留；只含已签名 thinking 的响应不再发送。已省略的 thinking 在后续请求中保持省略。手动思考要求工具轮次的最后一个 assistant 轮次以 thinking 块开头，因此当请求启用 thinking 且模型的 compat 未设置 `forceAdaptiveThinking` 时，请求以工具结果延续的工具轮次对应的 assistant 消息会保留其 thinking。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包级约定不够用时阅读以下页面。它们从服务约定逐步进入孪生适配器与共享类型。

- [dsh-llm 服务](../llm/README.zh.md)——本适配器注册其上的提供方无关服务。
- [llm-deepseek 适配器](../llm-deepseek/README.zh.md)——`deepseek-official` 路由的 DeepSeek 直连孪生。
- [LLM 流式子系统](../../../docs/subsystems/llm-streaming.zh.md)——`StreamChunk` 协议与适配器约定。
- [llm-retry](../llm-retry/README.zh.md)——应用每个 profile `retryPolicy` 的重试执行器。
- [生成配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-llm-pi-ai)——每个受支持配置字段及其源声明。

-----

<a id="model-experience"></a>
## 模型体验

### 经 pi-ai 的提供方请求

#### 模型看到什么

所选目录模型会收到系统消息文本、对话历史、工具以及支持的采样字段。模型通过目录条目或路由的 `compat` 声明 `supportsMidConvoSystemMessages` 时，适配器按历史顺序保留后续系统消息。否则，适配器在传给 pi-ai 之前，将每条非空的后续系统消息转换为以 `<system-reminder>` 包裹的用户消息。包裹文本不会赋予系统角色优先级。单次调用的 `GenerateOptions.system` 放在初始历史提示词之前。重复的系统消息仍会重复发送；空系统消息会被跳过，不会丢弃之前的文本。工具更新能力选择共享的历史声明投影；pi-ai 接收初始可用工具，以及按开发者消息分组的新增和受支持的移除更新。当包含工具更新的 Anthropic 请求中所有投影后的声明均为延迟加载时，初始可用工具为一个占位工具 `DeferredToolPlaceholder`，其描述要求模型永不调用它；若被调用，会得到普通的未知工具结果。Anthropic 在更新消息中以内联方式接收后续工具定义。非严格的 Anthropic 工具定义携带其 schema 的 `properties`、`required`，以及根部的 `additionalProperties`、`$schema`、`$defs` 和 `definitions`；其他根部关键字不发送。回放会保留工具调用命名空间，以支持动态加载的 Responses 工具。每张保留图片前都会有文本，注明其完整附件 id 与实际请求尺寸。当前执行文件系统可以映射附件提供方的宿主对象时，该文本还会携带只读规范化对象路径，并警告规范化或请求投影可能缩放或重新编码上传内容。日志中的图片省略决策选中的每个出现位置都会在替换文本中保留自己的身份与当前已解析访问方式，其规范化附件不会读取或变换。当保留的出现位置数量仍超过路由的 `maxRequestImages`，或其精确 base64 载荷超过 `maxRequestImageBytes` 时，调用以 `IMAGE_OFFLOAD_REQUIRED` 失败，由 `dsh-compaction-image-offload` 用 `image/offload` 事件记录所选位置并重试步骤。默认每张编码图片最多为 0.75 MiB，20 张达到上限的图片可以放入 20 MiB base64 总预算。较小的图片可以保留更多，但仍受数量上限限制。提供方原生回放元数据只在适配器针对历史内容校验通过后恢复。在 Anthropic Messages 路由上，如果回放响应的请求前缀自生成后发生变化（例如经过压缩），该响应会丢失 thinking 块；其文本和工具调用保留。 在启用消息线程的 Anthropic Messages 路由上，带 Session id 的请求如果是在端点为该 Session 最近一次应答的对话后面追加内容，就只发送新增的消息，不带系统提示词和工具，并指明上一条回复；端点从它保存的对话继续。其他请求都发送整段对话并开启新线程：进程内的第一个请求，此前消息、系统提示词、工具、思考设置或模型有变化的请求，以及续接被拒绝后的请求。路由的 `baseURL` 位于 `api.anthropic.com` 或其 `compat.supportsMessageThreads` 为 `true` 时使用线程，`cacheRetention: none` 下从不使用。 `imageRequestTarget(provider, model, image)` 向截图调用方提供最大尺寸和字节上限；`readImageRequest` 返回执行字节限制后的实际编码尺寸。

#### Token 影响

提供方分词决定精确输入。压缩历史和保留工具结果时，每张保留图片按 pi-ai 固定的单图 token 估值计入，再加上包含目标尺寸的图片说明文字。已省略的图片和发往纯文本模型的图片只计入占位文字。回放元数据可能让原生 API 复用提供方侧状态。续接 Anthropic 消息线程会缩短请求体，模型的输入仍是同一段对话。

#### KV Cache 影响

传给适配器的后续系统消息不会进入初始提示词，从而保留此前的请求前缀。这不改变 Agent loop 的提示词纳入行为；它仍在不支持原生系统更新的路由上合并更新。转换保持逻辑请求顺序，图片句柄与卸载占位符则会添加模型可见文本。即使附件身份与请求字节保持稳定，执行世界路径变化也会改写历史句柄，并可能从该图片起阻止复用。更换适配器实例、提供方、模型或其他上游 token 具有相同的后缀影响，而 peak 窗口的替代提供方在这一点上就是一次提供方更换：每个窗口的首个请求都会开启新前缀。省略过期的 Anthropic thinking 发生在前缀变化之后，而该变化已在变化的消息处结束复用。第一个省略无摘要记录的 thinking 的请求会在第一条此类消息处结束复用，且仅发生一次。一次省略决策会把较早图片换成占位文本，因此复用在该消息处结束；省略永不回退，在下一次决策前前缀保持稳定。修改字节预算配置可能缩放历史请求图片并影响前缀复用；仅新增图片不会改变单图分配额度。数量超限时一次省略 `imageOffloadCountQuantum` 张图片，因此饱和路由每新增这么多张图片才让复用在最老的保留图片处结束一次。

### 提供方响应

#### 模型看到什么

pi-ai 事件变成 harness 的推理、文本、工具调用、用量与 finish 分片。适配器把解析后的工具参数以原始 JSON 字符串传给 harness。如果 pi-ai 报告已完成调用的参数无效，本次尝试会在分派工具前以 `INVALID_TOOL_ARGUMENTS` 失败，且不发布成功的回放状态。默认的普通重试策略会重试此错误码；显式的 `retryableCodes` 列表仍然控制恢复。

#### Token 影响

生成内容只在 loop 记录后才影响后续输入。提供方未单独报告推理 token 时，pi-ai 会把推理 token 并入输出用量，并原样保留其精确 `totalTokens` 值。

#### KV Cache 影响

已记录的响应内容会追加到下一个请求，不会使其更早可复用前缀失效。未记录的传输元数据与用量计量不影响缓存标识。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制说明适配器在哪里停止、由未来工作接续。它们是当前包约束，不是通用 pi-ai 对比或任务积压。

- **内置路由的事实是该服务的快照**——Ollama Cloud 与 Akamai Inference 的模型可能在本构建之外变化；内置目录未命名的模型会依据路由容量解析且不提供推理等级，直到它被加入此处，而被服务下线的模型在此之前仍会列出。
- **Fireworks Nexus 的模型列表是录制的快照**——更新需要新的 `nexus model list --json` 录制 fixture 并重新生成；生成时会省略 `auto`、选定的 DeepSeek 别名与 1017 快照，以及 `serverlessMode` 为 `spot` 或 `flex-spot` 的条目，Nexus 新增或下线的模型在此期间不会出现或消失，在已安装 Fireworks 目录中缺失的 Nexus 模型需要已安装的基础模型或自身的协议元数据才能生成。
- **Fireworks 目录带有 fork 的数据补丁**——pi-ai 1.12.0 的 Fireworks 目录早于 models.dev 列出的六个模型（Kimi K3.2 Flash、Kimi K3.2 Flash (US)、Nemotron 3.5 Super VL 120B A12B、Ultramarine 1.5 Flash、GLM-5.4 Spot、Muse Spark Open Ultra-fast）；`patches/@earendil-works__pi-ai@1.12.0.patch` 将它们加入，并从各自家族复制协议与推理元数据。较新的 pi-ai 发布若已包含这些条目，该 hunk 即不再需要；目录变化时从 models.dev 重新生成。
- **内置条目的输出上限取决于其来源**——Ollama Cloud 的供应商文档化模型（GLM 5.3、GLM 5.3 Flash、GLM 5.4 与 Ergo）为 131,072，其余条目携带 Ollama 端点接受的最大 `max_tokens`，那是上界而非模型自身的真实上限；Akamai Inference 条目使用其 chat-completions 端点逐模型报告的输出上限。
- **`maxRequestImageBytes` 只计算 base64 图片载荷**，文本、工具、描述符与 JSON 结构在该上限之外，因此它必须留有余量地低于网关请求体上限。
- **字节上限没有移除量子**：达到 `maxRequestImageBytes` 后，每张新图片都只省略最少的最老前缀，因此每个新增图片的请求都会让提示词缓存复用从该位置重新开始。
- **登录只存在于发起它的进程中**——授权尝试不持久，因此登录中途刷新页面会放弃它，用户需要重新开始。退出登录是对已存储记录执行 `deleteRecord`，只在本地忘记它，不会告知签发方。
- **后台刷新不超出进程生命周期**——OAuth grant 在适配器启动时及运行期间的每个间隔刷新，但安装停止期间不会刷新；若 refresh token 在停机期间过期或被吊销，需要重新登录。
- **ChatGPT 登录是需要显式开启的应用标识流程**——pi-ai 的 Sign in with ChatGPT 通过 harness 保存在 `$DSH_HOME/agent-host-id` 的主机 ID 告诉 OpenAI 是哪个应用安装实例在申请；该流程保持在 `chatGptSignIn: true` 之后，未开启的部署让 `openai` 路由继续使用 API key。
- **pi-ai 重新注册而不是重新授权**——每次登录都以 OpenAI 的动态注册客户端 ID 开始，发回的客户端 ID 仅用于刷新令牌，因此回访用户会注册新的客户端，而 OpenAI 指南要求复用已保存的客户端；pi-ai 也只检查 ID token 是否存在而不验证签名，并按提供方保存一份凭据而不是按 ChatGPT 账号或工作区分别保存。harness 依赖签发方的同意页面和存储中的单一记录。
- **提供方原生发现经本插件的 ambient context 回答**——不点名凭据的路由交由目录提供方自身解析，它会询问环境值（`AZURE_OPENAI_API_KEY`、`AWS_PROFILE` 及各提供方自有集合）与本地凭据文件。两个问题都在这里得到回答：凭据 seam 先于进程环境被查询，文件存在性则针对宿主进程的文件系统以 `~` 展开后检查。它做不到的是*读取*凭据文件内容——自行解析 `~/.aws/credentials` 的提供方会直接读取，不经该 seam。
- **重置恢复继承配置**——重置下层 profile 提供的路由会恢复该路由。
- **完整替换 Config 可以移除继承的字典条目**——字段重置则恢复其继承值。
- **`providers` 字典无法启动时，提供方条目也随之停止**——适配器条目提供各提供方条目注册所用的注册表，因此字典中某个条目解析失败时适配器条目失败，所有提供方条目等待它，字典修复前没有任何 pi-ai 路由可用。无法启动的提供方条目只让自身失败。
- **使用独立路由键的提供方条目不继承已安装目录**——只有与已安装 pi-ai 提供方同名的路由键才取得该提供方的端点、协议和模型。使用其他键的条目需要声明 `api`、`baseURL` 和 `models`，只按 id 列出的模型取得该路由的默认容量和文本输入。
- **一个路由键只服务一份 profile**——字典与提供方条目声明同一条路由时，位置最靠后的声明提供服务，另一处在其运行期间不提供任何服务；这种重叠不会被报告。
- **不重启而移动的条目只在 profile 重新组合后重新判定**——适配器在 `app-boot/config-reload` 时重新读取各提供方条目的位置。以其他方式调整运行中条目顺序的组合，在有提供方条目注册、变更或撤回之前，共享路由仍由此前选定的声明提供服务。
- **Models 页不区分部署方的提供方条目与用户自己的提供方**——除了没有删除控件之外，两种卡片外观相同；修改由 home patch 或 overlay 添加的条目的字段，要到保存时才被配置编辑器拒绝。输入的密钥可以保存，因为它是凭据，不是条目的字段。
- **`headers` 可以携带 redactor 永远看不到的凭据**——profile 解析会拒绝 Fetch 无法表示的名称与值，但该字典仍是纯字符串；以 `apiKeyEnv` 引用存储凭据。
- **发现操作不更改已配置模型**——需显式将发现结果采纳到路由配置中。
- **Anthropic 与 Gemini 模型发现最多读取 1,000 个模型**——请求使用 API 的最大页大小，但不会遍历 `has_more` 或 `nextPageToken`；第一页之外的条目需要手工添加。
- **目录外模型需要明确的协议**——目录路由保留每个模型的协议，包括 `azure` 下的两种 Azure API。混合协议目录中不存在的模型需要显式设置路由级 `api`；该设置覆盖路由上的所有模型，且必须属于受支持的自定义协议。Azure 部署名称应通过 `AZURE_OPENAI_DEPLOYMENT_NAME_MAP` 设置，模型 ID 保持为目录中的 ID。
- **内置路由不携带登录**——`ollama-cloud` 与 `akamai` 像手工声明路由一样通过 `apiKeyEnv` 或进程环境认证，因为这里不为它提供任何授权流程。
- **模态声明不受校验**——声明 `image` 而其网关不支持的模型会在提示词准入后被提供方拒绝。持久图片仍留在历史中，同一误声明模型可能再次失败；切换到纯文本模型仍然可行，因为共享 LLM 运行时会针对该请求把图片引用投影为稳定文本。
- **未认证路由取决于其协议**——不点名凭据的路由解析为已配置但无密钥，但 pi-ai 的 OpenAI 兼容实现仍要求 API 密钥或 `Authorization` 标头，因此无密钥本地服务器需要由 `apiKeyEnv` 引用或 `headers` 中的 `Authorization` 条目提供的占位凭据。pi-ai 的 Gemini 实现会拒绝没有 API 密钥的请求，因此 `google-generative-ai` 路由始终需要 `apiKeyEnv`，其值以 `x-goog-api-key` 发送。
- **Gemini 只接受五个推理等级**——在 `google-generative-ai` 上，pi-ai 的 Gemini 实现只发送 `minimal`、`low`、`medium`、`high` 或 `xhigh`（不区分大小写），`reasoningEfforts` 的值为其他名称时请求失败；[模型页](../../client/ui-settings-models/README.zh.md)只为 `api` 指定该协议的路由提供这些档位。按 token 预算而非等级控制思考的模型，`xhigh` 使用 `high` 的预算。不带等级的请求（包括 `off`）会发送 pi-ai 的关闭思考配置，无法关闭思考的模型（例如 Gemini 2.5 Pro）可能拒绝该请求。
- **peak 路由不记录它实际使用的后端**——窗口内处理的请求仍记录配置路由，因此具体提供方只能在该提供方自身的用量记录中看到。
- **另一适配器路由上的目的地不会复用 replay 状态**——执行适配器收到的是提供方中立历史，因此该窗口内的每次请求都开启新的前缀。
- **高峰时段是目录数据**——部署无法设置高峰窗口的小时与星期几，因为它们属于提供方公布的价格政策；本构建未随附其政策的模型不能被路由。
- **不支持 `GenerateOptions.stop`**——pi-ai 的通用流式选项无法跨提供方保证停止序列行为。
- **对话更新支持只来自已安装的 pi-ai 目录**——原生系统与工具更新需要目录模型的对话中 compat 标志，profile 不能设置这些标志。手工声明的路由与未标记的模型会以用户角色提醒接收后续系统文本，并在每次请求开头接收完整的当前工具列表。
- **图片只在 user 与工具结果消息中被接受**——system、developer 或 assistant 历史中的图片在两条转换路径上都会以 `UNSUPPORTED_CONTENT` 失败。
- **失败信息取自 pi-ai 报告的最后一次响应**——适配器按 pi-ai 经 `onResponse` 为本次调用报告的最后一次响应的 HTTP 状态码对失败分类，并把该响应的状态码、`retry-after-ms` 或 `retry-after` 给出的等待时间，以及 `request-id`、`x-request-id` 或 `x-amzn-requestid` 响应头写入失败。pi-ai 的 Gemini 实现报告错误状态码时不带响应头，也不报告成功的响应，因此其失败不带等待时间与请求标识。没有被报告错误响应的失败（如连接被拒绝、超时、成功响应之后流被切断）按 pi-ai 的错误文本分类，只保留成功响应的请求标识。错误文本是传输或超时措辞且未提及已报告的状态码时同样按文本分类，因为 pi-ai 在一次调用内收到错误响应后可能重新发送请求。按文本分类时，信息以 4xx 或 5xx 状态码开头则状态码规则只读取该状态码，否则匹配信息中任意位置引用的状态码。两种情况下，配额、限流与无效请求的措辞规则都读取整条信息，因此网关在 5xx 响应体中转述上游的 `insufficient_quota` 或 `invalid_request_error` 时，会分类为不重试的 `QUOTA` 或 `INVALID_REQUEST`。分类前先查询 pi-ai 的上下文溢出检测，它把以 413 为响应自身状态码的错误文本视为溢出，这类失败为 `CONTEXT_WINDOW_EXCEEDED`。没有被报告错误响应时，有五种失败各有规则，对应的码都由默认重试策略重试：Gemini 原生的 `MALFORMED_RESPONSE` 停止原因为 `SERVER`；`returned an empty response` 措辞为 `EMPTY_RESPONSE`，OpenRouter 转发同一停止原因时 pi-ai 使用这一措辞；Bedrock 的 `Throttling error:` 前缀为 `RATE_LIMIT`；Claude 的 `schema_enforcement_failed` 停止原因为 `SERVER`，它表示输出无法匹配 strict schema；网关的 `upstream SSE stream failed` 措辞为 `TRANSPORT`。Gemini 的 `MALFORMED_FUNCTION_CALL` 停止原因仍为 `PI_AI_ERROR`。
- **重试策略由提供方自有，而非 SDK 重试**——pi-ai SDK 重试保持禁用，因此持久 agent（智能体）步骤与 `llm/retry` 事件拥有每个可见尝试，直接 `ctx.llm.stream()` 调用仍是单次尝试。
- **消息线程状态随进程存在，不随 Session 结束**——pi-ai 在进程内存中为每个 Session id 保存最近一次得到应答的回复，最多 10,000 个 Session；Session 结束时适配器不释放对应条目。另一个进程，或重启后的同一进程，会用整段对话开启新线程。同一 Session 中携带不同对话的请求（例如两个步骤之间的摘要请求）各自开启新线程。
- **即使端点会接受，过期的 Anthropic thinking 也会被省略**——前缀检查取决于模型、账户和请求，而适配器无法观测这些因素，因此每次前缀变化以及每个不含 `prefixDigest` 的回放状态都会让模型失去这部分推理，Anthropic 会以输出 token 重新生成它。摘要覆盖 pi-ai 上下文对象，而不是线上请求体：对话中途切换认证或会改变线上请求的 compat 设置不会被检测到；改变 Anthropic 消息序列化的 pi-ai 升级需要在 [`src/prefix-binding.ts`](src/prefix-binding.ts) 中使用新的 `DIGEST_SEED`；本包构建这些对象的方式发生任何变化，都会使已记录的 thinking 被丢弃一次。
- **跨越前缀变化的手动思考工具轮次仍可能被拒绝**——其未结束的 assistant 消息必须保留过期的 thinking 以满足手动思考要求，因此执行前缀检查的端点会拒绝每个请求，直到一条用户消息结束该轮次。在已安装的目录中，执行此检查的模型使用自适应思考。在声明了工具变更能力的路由上，添加或移除工具不会触发这种情况，因为其 `tools` 列表保持不变。
- **Chat Completions 中的 Gemini 工具调用思考签名由补丁保留**——安装的 pi-ai 带有 [`patches/@earendil-works__pi-ai@1.12.0.patch`](../../../patches/@earendil-works__pi-ai@1.12.0.patch)，它把 OpenAI 兼容流式响应里的 `tool_calls[].extra_content.google.thought_signature` 读入工具调用的重放签名，并在同一模型继续时以 `extra_content` 发回（上游 [earendil-works/pi#10157](https://github.com/earendil-works/pi/issues/10157)）；未打补丁时，Gemini 会以 HTTP 400 拒绝工具调用轮次的下一步。OpenRouter 的加密推理详情仍通过 `reasoning_details` 重放。每次升级 pi-ai 时都要重新应用或撤销该补丁。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

本开发备注是不具权威性的工作上下文：尚未决定的探索方向与维护者备注。已交付的行为与既定理由以上文、包代码和相关 Agent Note 为准。

- 提供的协议集合刻意比 pi-ai 的完整 API 集合更窄：Bedrock、Vertex、Azure 与 Codex 通过 profile 无法以密钥、端点与标头完整描述的流程认证；目录路由仍可经自有提供方到达它们，只有显式覆盖会被拒绝。Codex 可经授权流程的 OAuth grant 登录。
- `compat` 开关集合由漂移门禁钉在 pi-ai 的 compat 类型上；上游升级若新增字段、为更多协议赋予 compat 类型或扩大值联合，会在有人分类前让构建失败。

</details>
