# TuPlatform · 邻课

邻课是一个面向深圳坪山区的老师与需求方撮合 Web 项目。需求方可以直接邀请老师，也可以发布需求、等待老师投递；双方互选后，在有效同意的范围内交换联系方式，再自行沟通。

项目由个人开发，目前处于本地 MVP 阶段，尚未部署为公开服务。仓库公开供阅读和交流，实际服务类别、运营账号与对外开放安排仍待落实。

## 核心功能

| 使用者 | 可以做什么 |
| --- | --- |
| 需求方 | 浏览老师并直接邀请；保存需求草稿、提交审核；处理老师投递与撮合进度 |
| 老师 | 维护并主动公开个人资料；浏览公开需求并投递；回应邀请 |
| 运营 | 在管理后台审核需求与老师认证、清理证件、重置头像、隐藏评价和冻结或解冻账号 |
| 匿名访客 | 浏览审核通过且仍有效的公开需求 |

两条联系路径独立存在：

- **直接邀请**：发现老师 → 发送邀请（留言选填）→ 老师接受 → 交换联系方式，无需先发布需求。
- **发布需求**：填写需求 → 审核公开 → 老师投递 → 需求方接受 → 交换联系方式。

发送和接受意向时会说明本轮联系方式交换。手机号、微信不随公开资料展示；只有互选且双方同意仍有效时，对方才能查看。支持停止分享，已分享字段变更后需要重新确认；旧记录不追溯授权，邮箱不分享。老师可以单独提交学籍或技能证书供运营核验，家长只看得到核验徽章。

试课或合作完结后，双方可在 14 天内双盲互评，并对收到的已公开评价回复一次。站内聊天、预约排课、支付和原生 App 仍在当前范围之外。完整规则见[首版规格](docs/mvp-spec.md)。

## 技术与目录

| 部分 | 技术 / 要求 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite；Node.js ≥ 24.11.0 |
| 后端 | Java ≥ 21、Spring Boot 3.5.16；Maven ≥ 3.6.3 或仓库提供的 Windows 包装脚本 |
| 数据库 | PostgreSQL；使用 Flyway 管理迁移 |
| 测试 | Node.js Test Runner、JUnit / Spring Boot Test、Playwright |

```text
frontend/    前端应用，当前入口为 src/AccountApp.vue
miniprogram/ 原生微信小程序（TypeScript），含发现、需求发布、撮合、互评、双角色资料中心与名片分享
backend/     API、权限校验、数据库迁移与后端测试
scripts/     本地启动脚本
tools/       本地验收辅助工具
docs/        业务规格、设计、验收和开发记录
```

## 本地开发

### 微信开发者工具

启动 API 后，在微信开发者工具中导入仓库的 `miniprogram/` 目录，使用测试号占位 `touristappid` 编译。在模拟器内用已验证的合成账号登录，首页会通过 `/me` 读取当前身份。默认 API 为 `http://127.0.0.1:8080/api/v1`，使用本地启动器时在 `utils/config.ts` 改为实际端口（通常是 8180）。本机模拟器允许联调 HTTP，真机需使用可访问的 HTTPS 合法域名。

在 `miniprogram/` 运行 `npm.cmd ci`、`npm.cmd run typecheck` 和 `npm.cmd test`。M0–M3 已覆盖注册登录、身份选择、双角色发现、需求发布、邀请与投递、联系方式交换、合作完结和双盲互评。账号验证及密码重置通过邮件链接完成。

双方可在「我的资料」维护头像、展示名和私密联系方式。老师还可编辑报价及案例、上传 PDF 简历、提交学籍或技能认证、预览草稿并主动公开。公开后可转发微信名片，访客登录后回到原名片继续邀请。

正式上架时，将 `project.config.json` 的 `touristappid` 换为正式 AppID，将 API 地址改为 HTTPS，并在微信后台配置 request、uploadFile 和 downloadFile 合法域名。账号密码登录和原生转发使用现有会话服务。服务端微信扩展默认 `WECHAT_ENABLED=false`，未来接入微信登录、订阅消息或内容安全服务时，需先实现对应适配器，再在后端配置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET` 并启用开关。

以下命令以 Windows PowerShell 为例。其他平台可在 `frontend` 中使用 `npm`，在 `backend` 中使用已安装的 Maven 执行对应命令。

### 1. 获取源码与依赖

```powershell
git clone https://github.com/gaoyang2369/TuPlatform.git
cd TuPlatform
cd frontend
npm.cmd ci
cd ..
```

### 2. 准备数据库与后端配置

自行准备一个独立的 PostgreSQL 开发数据库及有建表权限的账号。仓库不提供数据库、邮件服务或预置业务账号。

首次配置时，将 [backend/.env.example](backend/.env.example) 复制为 `backend/.env`；已有配置请直接编辑，避免覆盖：

```powershell
Copy-Item backend/.env.example backend/.env
```

按自己的环境填写以下配置，完整字段见示例文件和 [application.yml](backend/src/main/resources/application.yml)：

| 配置 | 说明 |
| --- | --- |
| `DB_HOST` / `DB_PORT` / `DB_NAME` | 数据库地址、端口和实际库名，库名区分大小写 |
| `DB_USER` / `DB_PASSWORD` | 数据库账号与密码 |
| `DB_SSLMODE` | 按数据库 TLS 配置设置；仅本机无 TLS 的开发库可用 `disable` |
| `DB_URL` / `DB_USERNAME` | 可选，分别覆盖分项连接地址与用户名 |
| `PILOT_SCHOOL_NAME` | 老师资料的默认院校名，默认「深圳技术大学」，老师可在表单中修改。 |
| `AVATAR_DIRECTORY` | 头像持久化目录，默认是后端工作目录下的 `data/avatars`。打包运行时建议使用固定绝对路径，随数据库一同备份。 |
| `VERIFICATION_DIRECTORY` | 私有证件目录，默认位于后端运行账号主目录的 `.tuplatform/private_uploads/verifications`。自定义时使用仅服务账号可读写的持久化绝对路径，放在所有 Web 根目录、源码与静态发布目录之外，随数据库备份。 |
| `PUBLIC_BASE_URL` | 注册验证和找回密码的前端地址，本地开发可设为 `http://127.0.0.1:5173` |
| `APP_BASE_URL` | 撮合和审核通知按钮的前端地址，默认 `http://127.0.0.1:8180`。分开启动 Vite 时填写实际浏览器地址 |
| `SECURE_COOKIES` | 本地 HTTP 设为 `false`；HTTPS 部署设为 `true` |
| `MAIL_ENABLED` | 默认 `false`；完整注册、邮箱验证与找回密码需配置 SMTP 并开启邮件 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_AUTH` | 业务通知复用账号邮件的 SMTP 服务。端口默认 587，认证默认开启 |
| `SMTP_USERNAME` / `SMTP_PASSWORD` / `MAIL_FROM` | SMTP 登录凭据及发件地址。发件地址也可用已有的 `SMTP_FROM` |
| `SMTP_SECURE` / `SMTP_STARTTLS` | 587 使用 `false` / `true`，465 使用 `true` / `false` |
| `TEACHER_CATEGORIES` / `REQUEST_CATEGORIES` | 默认留空，表示未开放类别；隔离的合成开发环境可分别设为 `DRAWING` |

后端启动时会校验并应用尚未执行的 Flyway 迁移，不会自动创建数据库。请使用自己的开发库；在共享数据库上应用新迁移前，应先审核脚本并取得该环境的授权。

`backend/.env` 已被 Git 忽略。不要提交真实凭据，也不要把数据库或 SMTP 配置放进前端。后端从工作目录读取 `.env`，进程环境变量优先；下面的包装脚本会自动进入 `backend` 目录。

### 3. 启动后端和前端

在项目根目录启动后端：

```powershell
.\backend\mvnw.ps1 spring-boot:run
```

默认监听 `http://127.0.0.1:8080`。Windows 包装脚本使用项目内缓存或 PATH 中的 Maven；需要下载时会校验 Maven 3.9.11，工具及依赖缓存在 `.tools` 中。

另开终端，在项目根目录启动前端：

```powershell
cd frontend
npm.cmd run dev
```

打开 `http://127.0.0.1:5173`。开发服务器将 `/api` 代理到后端；若要修改目标，参照 [frontend/.env.example](frontend/.env.example) 设置 `API_PROXY_TARGET`。当前应用调用真实 API，需要运行后端。

初次运行请留意：

- 关闭邮件时，注册请求不会发送验证邮件，未验证账号不能登录；请配置自己的 SMTP 后再走完整注册流程。
- 类别为空时，不能完成依赖类别的发布或老师公开流程；合成环境的测试类别不代表实际服务已开放。
- 普通账号不能自行获得运营权限。Windows 本地验收启动器可初始化专用运营账号并打包前后端，详见[本地启动与验收](docs/local-run.md)。该工具包含既有环境的数据库名和 SSH 隧道约定，使用前请核对配置。

生产构建分别运行 `npm.cmd run build`（在 `frontend` 中）和 `.\backend\mvnw.ps1 package`（在项目根目录）。前端输出为 `frontend/dist`；部署时前端与 `/api` 应同源。本地启动配置不等同于公网部署方案。

## 测试与验证

普通代码检查不需要数据库、Docker 或 SMTP：

```powershell
# 项目根目录
.\backend\mvnw.ps1 test

cd frontend
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

### 数据库集成测试

数据库测试默认跳过，只接受库名以 `_test` 结尾的专用测试库。测试会执行迁移并创建、清理合成数据，不要连接业务数据库。

在项目根目录设置自己的测试连接后运行：

```powershell
$env:RUN_DATABASE_TESTS = 'true'
$env:TEST_DB_URL = 'jdbc:postgresql://YOUR_TEST_HOST:5432/tuplatform_test?sslmode=verify-full'
$env:TEST_DB_USERNAME = 'YOUR_TEST_USER'
$env:TEST_DB_PASSWORD = 'YOUR_TEST_PASSWORD'
.\backend\mvnw.ps1 test
```

按测试环境配置 TLS 与证书；普通数据库测试替换邮件传输。真实 SMTP 测试另行显式开启，会实际发信，不属于默认检查。

### 浏览器测试

Playwright 配置包含桌面 `1366 × 900` 和手机宽度 `390 × 844`，默认使用本机 Chrome。运行完整浏览器套件前需准备：

1. 上述专用测试库及 `TEST_DB_*` 环境变量，供浏览器测试夹具使用。
2. 监听 `8081` 的测试后端：将该进程的 `DB_URL`、`DB_USERNAME`、`DB_PASSWORD` 设为同一测试库，设置 `SERVER_PORT=8081`、`SECURE_COOKIES=false`、`MAIL_ENABLED=false`，并将两个类别配置均设为 `DRAWING`。
3. 代理到测试后端的前端：在另一个终端的 `frontend` 目录，设置 `$env:API_PROXY_TARGET = 'http://127.0.0.1:8081'`，运行 `npm.cmd run dev -- --port 5174`。

随后在已设置 `TEST_DB_*` 的终端进入 `frontend`，运行 `npm.cmd run test:e2e`。手机宽度仿真不等于真机验证。历史检查结果与未验证边界见[核心验收清单](docs/acceptance/mvp-cases.md)及[产品体验评审](docs/design/product-experience-review.md)。

### 手机微信布局验收

在 DevTools 中分别选择 iPhone SE（375 × 667）和 iPhone 14 Pro（393 × 852），使用合成账号走一遍以下流程。

| 页面 | 操作及通过条件 |
| --- | --- |
| 顶栏与底部导航 | 用需求方和老师分别登录。顶栏单行显示 Logo、切换入口和头像。底栏按当前角色显示三个入口，每个按钮至少高 48px。滚到页尾仍能点到最后一张卡和分页。 |
| 发现老师、浏览需求 | 左右滑动类别和筛选栏，选择多个条件、重置，再翻页。只有胶囊或筛选栏横向滚动，列表保持单列。打开详情再返回时保留筛选、页码和阅读位置。 |
| 资料与需求详情 | 从列表和微信分享链接打开详情，上下滚动正文。「邀请这位老师」「发出意向」或访客登录按钮始终在可视范围内。进入确认页后仍可核对联系方式说明或取消。 |
| 发布需求、编辑资料 | 走过基本信息、时间预算、预览三步，再编辑老师报价、介绍和私密联系方式。输入时核对控件字号至少 16px，保存和下一步按钮在底部 Tab 上方。 |
| 头像和分享名片 | 选择一张长方形测试图，拖动、缩放、保存，核对方形头像。打开名片，滚动海报、保存 PNG、复制链接、关闭后回到原页面。 |
| 撮合与互评 | 双方依次发送、接受意向并确认合作完结。核对列表的分组筛选和单行摘要，再打开详情查看两行三列的六步进度。打开互评，完成选星、标签、文字评价与回复。 |

每页和弹窗均核对左右边缘，没有整页横向滚动或遮字。再切回桌面，确认顶部导航、发现网格和右侧详情抽屉。微信真机补查底部手势区、软键盘收放、工具栏伸缩和长按保存海报。

### 老师主页与简历验收

在专用测试库启动前后端后，用合成老师账号打开「我的资料」，在「基本资料」填写可授年级、科目和试课政策，在「案例与简历」填写一条完整案例。点击「预览」可核对未保存的编辑。保存后点击「预览并公开」并确认。

上传一份不含联系方式的 PDF（最大 5 MiB）。用另一浏览器会话登录需求方，从「发现老师」核对学院、年级和试课标签，打开资料抽屉核对案例并下载附件。老师删除、替换附件后原地址失效，停止公开后需求方无法再读取附件。PDF 数据保存在 PostgreSQL 中，随数据库备份。

| 操作 | 接口 | 输入与结果 |
| --- | --- | --- |
| 读取当前资料 | `GET /api/v1/me/profile` | 老师的完整资料在 `teacher` 内，包含附件名称与当前访问路径 |
| 保存老师资料 | `PUT /api/v1/me/teacher-profile` | 传 `expectedVersion`、基本资料及结构化字段。返回最新资料与版本 |
| 上传或替换 PDF | `POST /api/upload/resume` | multipart 的 `file`，可传 `expectedVersion`。返回 `resumePdfUrl`、`resumePdfName`、`version` |
| 删除自己的 PDF | `DELETE /api/upload/resume` | 可传查询参数 `expectedVersion`，返回空附件及当前版本 |
| 查看或下载 | `GET /api/v1/resumes/{id}.pdf` | 默认查看，`?download=true` 下载。仅本人或有权浏览当前公开资料的需求方可读 |

附件写入同样支持 `/api/v1/upload/resume`。沿用同源会话、CSRF 和 `X-Account-Id`。表单不接受自填附件地址。公开和停止公开沿用现有版本检查及幂等键。

### 生产部署上线 Checklist

- [ ] 设置 `SPRING_PROFILES_ACTIVE=prod`、`SECURE_COOKIES=true`，将 `PUBLIC_BASE_URL`、`APP_BASE_URL` 指向实际 HTTPS 来源。同源部署时 `CORS_ALLOWED_ORIGINS` 留空。核对数据库 TLS、SMTP 发件、开放类别、私有证件目录及备份恢复。
- [ ] 备份目标库，审核待执行 Flyway 迁移并取得共享库授权。V15 新建漏斗表和协议接受时间字段。先在专用测试库演练，再启动生产后端并核对 `flyway_schema_history`。
- [ ] 开放流量前清理已知模拟批次。脚本按种子清单中的固定账号名、确定性 UUID 和模拟邮箱匹配，在事务中清除这些账号的需求、双方均为模拟账号的撮合、评价和埋点。出现真实用户参与的撮合时整批回滚。合成演练前设置 `ANALYTICS_TEST_MODE=true`，脚本会一并删除服务端标记的测试埋点（含匿名会话）。生产保持 false。
- [ ] 注册并验证受控的运营邮箱，运行管理员命令。首次提升权限会撤销该账号现有会话。重新登录 `/admin`，核对普通账号访问后台返回 403。
- [ ] 反向代理强制 HTTPS，同源提供前端与 API，为 `/terms`、`/privacy`、`/admin` 提供 SPA 入口。代理请求体上限设为 6 MiB，应用限制单文件 5 MiB。隐藏 `X-Powered-By`，检查 `nosniff`、HTTPS 的 HSTS 和 Cookie 的 Secure / HttpOnly。后端仅允许代理连接，启用 `FORWARD_HEADERS_STRATEGY=native`，`TRUSTED_PROXY_REGEX` 仅匹配实际代理 IP，代理覆盖 Host、X-Forwarded-For 和 X-Forwarded-Proto。
- [ ] 用两种身份走一遍发现、发意向、互选、查看和撤回；打开后台切换近 7 / 30 天。用合成账号验证频繁请求返回中文 429 及 `Retry-After`。

以下维护命令从仓库根目录运行。脚本读取与后端相同的数据库环境变量或 `backend/.env`，需要 Java 21 和项目 Maven 缓存中的 PostgreSQL JDBC 驱动，也可用 `POSTGRES_JDBC_JAR` 指向该驱动。清理仅识别 `linke-demo-20261111-v1` 批次。

```powershell
.\scripts\reset-demo-data.ps1 --confirm
.\scripts\create-admin.ps1 -Email operator@example.org
```

### 本校学籍与技能证书验收

1. 按上文「浏览器测试」启动专用 `_test` 库、8081 测试后端及 5174 前端。V9 会在该测试库创建认证表。以下步骤均使用合成证件、已验证邮箱的老师和需求方、独立运营账号，三个角色分别登录独立浏览器会话。
2. 老师在「我的资料」补齐教学资料，保存并确认公开。在「本校学籍与资质认证」选择一份学生证测试图片或 PDF，点击「提交本校学籍认证」。状态变为「审核中」。技能证书可以单独提交。
3. 管理员进入 `/admin`，切换到「老师认证审核」，按申请人编号（老师的 `GET /api/v1/me` 返回的 `id`）核对申请。点击「查看证件」，确认材料能证明该老师在试点高校在读，然后点击「确认核验通过」。也可填写缺少的信息并驳回，老师重新进入「我的资料」后可查看原因并重新提交。
4. 老师重新进入「我的资料」，认证区应显示「已核验」。需求方重新打开「发现老师」，找到该老师并打开「老师资料」，卡片和抽屉均应显示「本校学籍已核验」。技能证书通过后会叠加第二枚徽章。
5. 复制老师的「下载本人已提交材料」链接。老师和运营账号可下载，需求方访问返回 404，未登录访问返回 401。在后端直接请求 `http://127.0.0.1:8081/private_uploads/verifications/<申请 UUID>.<实际扩展名>` 应返回 404。
6. 将这位合成老师的公开资料设为可授「初二」、教授「数学」、线下服务「坪山街道」且支持试课。需求方在「发现老师」选择这三个条件，再开启「支持试课」「仅看已核验」。刷新或在同一需求方会话的新标签页打开当前链接，确认条件保留且能找到这位老师。
7. 将科目改为测试库中无人教授的科目，确认出现「当前条件下暂未找到完全匹配的老师」。点击「清除筛选条件」应恢复全部老师。再次打开空结果链接，点击「发布我的需求，让本校老师主动联系你」应直接进入草稿第一步。直接返回「我的需求」核对草稿数量，发生编辑并自动或手动保存后才会新增记录。

自动复现无需手工创建账号。在已配置上述测试服务和 `TEST_DB_*` 的终端进入 `frontend`，运行 `npm.cmd run test:e2e -- verifications.spec.ts`。夹具创建三类合成账号，在桌面和手机宽度分别验证提交、驳回、重提、审核、下载权限和徽章。测试后端可使用独立的临时证件目录，便于清理合成材料。

### 管理后台本地联调

1. 按「浏览器测试」启动专用 `_test` 库、测试后端和前端。V14 新增风控字段和操作日志。已有本地启动器的环境也可使用 `.\local.cmd -DatabaseName tuplatform_test`，在 8180 端口用启动器创建的运营账号登录。管理员权限使用服务端字段 `accounts.operator_granted`。
2. 用独立浏览器会话登录合成家长、老师和管理员。家长提交带有合成地址的需求。管理员从右上角账号菜单进入「管理后台」，在「家长需求」核对提交、驳回理由和重提后的通过结果。在老师端核对公开详情只显示街道和片区。
3. 老师上传合成学籍或技能证件。管理员在「老师认证审核」查看原件并通过，在「已核验」里点击「删除已核验证件原图」。老师刷新后核对徽章仍有效、原件入口消失，旧下载地址返回 404。设置 `MAIL_ENABLED=false` 时，在本地通知日志核对两个审核队列的邮件和跳转地址。
4. 在「用户与风控」按姓名、邮箱或角色查找账号。重置测试头像，核对公开卡片回到首字。通过「查看已发评价」隐藏一条公开互评，核对老师评价数、标签及均分。冻结账号后，在该账号的旧会话执行操作，再尝试登录；在另一会话核对名片或需求已下架。解冻后重新登录，仍符合公开条件的内容恢复展示。
5. 用普通账号和未登录窗口打开 `/admin`，应回到首页并看到无权限提示。查询 `SELECT admin_id,action_type,target_type,target_id,reason,created_at FROM admin_logs ORDER BY created_at DESC` 核对成功操作。进入 `frontend` 执行 `npm.cmd run test:e2e -- admin.spec.ts review-queue.spec.ts publication.spec.ts verifications.spec.ts` 可复验桌面和手机流程。

需求队列 `GET /api/admin/demands?status=pending` 返回当前提交快照，`id` 为提交编号、`requestId` 为需求编号。向 `POST /api/admin/demands/{id}/review` 提交 `expectedVersion`、`decision`（`APPROVE` 或 `REJECT`）和驳回理由 `reason`，沿用同源会话、CSRF、账号前置条件和幂等键。认证接口沿用 `status` 和 `reject_reason`。

### 需求隐私、草稿与待审推荐验收

1. 在上述专用测试库登录合成需求方。新建需求，填写标题并停顿约 1.5 秒，看到「已自动保存」及时间后返回列表。重开同一草稿，核对标题和草稿数量。
2. 选择街道及模糊片区，另填一个容易识别的合成楼栋地址。补齐后提交审核，在进度页和「我的需求」待审卡片核对推荐原因，点击老师打开资料并发送直接邀请。
3. 审核通过后用老师会话检查公开列表和详情 JSON，只能看到街道、片区等公开信息。对这条公开需求投递，双方确认并交换联系方式后，老师可在本次撮合详情查看具体地址。任一方停止分享后刷新，地址应随联系方式隐藏。

### 用两个测试账号验收合作与完结

1. 按「浏览器测试」启动专用 `_test` 库和前后端，Flyway 会应用 V11。使用两个独立浏览器会话，分别登录已验证的合成需求方和老师。需求方填写展示名，老师保存并公开资料，双方各填写一项合成联系方式。
2. 需求方从「发现老师」发送邀请，老师在「撮合进度」接受。双方打开同一条进度并刷新，核对第 4 步及对方分享的联系方式。
3. 需求方点击「已约试课 / 开始合作」并确认。老师刷新后点击「确认对方发起的合作」并确认。双方在「合作中」筛选下应能找到该单。
4. 老师点击「标记阶段完结」并确认。需求方刷新，点击「确认阶段完结」并确认。双方在「已完成」筛选下打开该单，核对第 6 步、互评资格与截止时间。详情 JSON 的 `reviewDeadlineAt` 应比 `completedAt` 晚 14 天。
5. 在 `MAIL_ENABLED=false` 的后端日志中核对合作请求、完结请求及双方的完结通知。默认每分钟检查 3 天自动确认和 5 天单次提醒。可在测试环境用 `APP_MATCH_FOLLOWUP_CRON` 调整频率。

### 用两个测试账号验收双盲互评

1. 在专用 `_test` 库应用 V12，沿用上面的两个账号与已完结撮合。家长在卡片或详情点击「去评价」，为全部四个维度选星，任选标签并写入容易辨认的合成评语。
2. 家长提交后可查看自己的评价和「待对方提交或到期后公开」。老师先刷新，用老师会话访问 `GET /api/matches/{关系 ID}/reviews`，首次合作的 `reviews` 应为空。老师的通知只提示对方已评价。
3. 老师为全部三个维度选星并提交。老师立即可见两条评价；家长刷新后点击「查看互评」也能看到两条。双方各对收到的评价发布一次回复，然后在对方会话重新打开弹窗核对回复。
4. 到期场景可在已设置 `RUN_DATABASE_TESTS=true` 和 `TEST_DB_*` 的终端运行 `.\backend\mvnw.ps1 test "-Dtest=MatchDatabaseTest#expiredSingleReviewIsRevealedAndSurvivesANewRound"`。用例仅调整自己创建的合成轮次时间，并检查到期公开、拒绝补评和下一轮仍可回复历史评价。

在已配置浏览器测试的 `frontend` 目录执行 `npm.cmd run test:e2e -- contacts.spec.ts -g "解锁互评"`，可在桌面和手机宽度复现从交换联系方式至双方互评、回复的完整操作。

### 验收发现页的公开评价和家长信用

1. 按「浏览器测试」启动专用 `_test` 数据库和前后端，使用资料已公开的合成老师及三个合成家长。用家长账号打开「发现老师」，零条时卡片没有评分，资料抽屉显示首次合作后的评价说明。
2. 让三位家长先后与同一位老师完成合作，其中一位使用已审核公开的需求。每次先由家长提交评价，再刷新老师资料，条数应保持原值。老师提交评价后再次刷新。第一、二条公开时卡片仅显示条数，第三条公开后卡片与抽屉均显示一位小数的综合星级。
3. 核对抽屉的四项维度均分、高频标签次数、倒序评价及老师回复。家长显示为首字加「家长」。用老师打开上述家长的需求详情，核对完成次数与高频标签，再用游客打开同一链接核对展示差异。

在 `frontend` 执行 `npm.cmd run test:e2e -- contacts.spec.ts -g "公开评价冷启动"` 可用合成账号在桌面和手机宽度复现。要单独验证后端分页、门槛和访问权限，请在仓库根目录设置上述数据库测试环境变量，执行 `.\backend\mvnw.ps1 test "-Dtest=MatchDatabaseTest#discoveryReviewsRespectPublicationThresholdPaginationAndViewerRole"`。

### 离线邮件通知验收

在专用 `_test` 数据库使用合成账号。启动后端以应用 V10 迁移，设置 `MAIL_ENABLED=false`、`APP_BASE_URL` 为本地前端地址。可复用上文浏览器测试的已验证账号夹具，无须真实邮箱。每次操作后，等待后端输出「本地通知邮件」及一行 JSON，核对收件人、主题、正文和按钮链接。在收件人会话中打开链接，退出登录后打开也应在登录后返回目标。

1. 家长在「发现老师」发出直接邀请，或老师向一条已公开需求投递。对方应收到发起方称呼、科目或需求标题，以及本次撮合的链接。
2. 收件人在「撮合进度」接受意向，最初的发起方应收到互选通知。进入链接按当前分享授权查看联系方式。重复提交同一操作，核对通知记录数。
3. 家长提交需求，运营填写原因后驳回。家长通过通知链接打开该需求，核对原因，修改并重提。运营通过新版本后，家长应收到通过通知。
4. 老师提交合成学籍或技能证件，运营驳回并填写原因。重提并通过后，老师应收到对应徽章的通知。链接直接定位到本人资料的认证区。

在测试库核对记录：

```sql
SELECT user_id, event_type, event_id, title, content, target_url, channel, is_read, sent_status, attempts
FROM notifications ORDER BY created_at DESC;
```

控制台预览成功记为 `logged`，SMTP 接受邮件记为 `sent`。后台发送失败后分别等待约 1 分钟、2 分钟重试，第 3 次仍失败记为 `failed`。普通账号验证与密码重置保留原有流程，凭据不会写入通知表或控制台。

自动复验时，在上述测试服务运行期间进入 `frontend` 执行 `npm.cmd run test:e2e -- contacts.spec.ts publication.spec.ts verifications.spec.ts`。用例会创建所需的合成家长、老师与运营账号。若 SMTP 接受邮件后连接中断，重试沿用同一 Message-ID，实际收件次数取决于邮件服务。

### 老师微信名片验收

1. 用合成老师账号打开「我的资料」，填写姓名、学院年级、时薪、年级科目、教学亮点及可约时段并公开。点击「分享名片」，下载 PNG，核对宽度为 1500 像素、无头像时显示首字。上传测试头像，再次生成并核对头像。未保存的编辑应在保存后才进入新名片。
2. 用家长账号打开该老师抽屉，从顶部生成名片。点击「复制链接」，或用微信识别导出的 PNG。另开未登录窗口访问，应直接看到同一老师的公开资料和可约时段。登录需求方后可继续邀请。手机还可长按预览图片保存。
3. 老师停止公开后刷新原链接，应看到资料不可查看；已下载的图片保留原样。真机扫码时，生成名片的站点地址必须能从手机访问。

在上文的专用测试服务运行期间，进入 `frontend` 执行 `npm.cmd run test:e2e -- teacher-sharing.spec.ts`。测试会下载 PNG、独立解码二维码，并检查两个分享入口、头像与首字、匿名直达和停止公开。

## 文档导航

- [首版规格](docs/mvp-spec.md)：当前业务规则与字段约束。
- [本地启动与验收](docs/local-run.md)：Windows 打包运行、运营账号、状态与停止命令。
- [核心验收清单](docs/acceptance/mvp-cases.md)：需求方与老师的完整流程及边界检查。
- [产品体验评审](docs/design/product-experience-review.md)：界面截图、改进记录与对应验证结果。
- [交付计划](docs/tasks/mvp-delivery-plan-2026-11-07.md)：开发进度与后续事项。
- [文档索引](docs/README.md)：设计、接口和历史材料入口。

参与修改前请阅读 [AGENTS.md](AGENTS.md)，遵循现有代码模式，使用合成数据，并验证受影响的双方流程。旧原型、演示包和归档接口仅供历史参考；当前实现以 `AccountApp.vue`、后端源码和首版规格为准。
