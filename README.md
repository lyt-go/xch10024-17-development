# 野簿 · 现场记录

现场人员用手机离线记录点位观察和位置，回到网络后仍可核对本机留存的日志。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 观察点位 | `site` | 观察点位 | 点位名称、区域名称、路径编号 |
| 步行路线 | `route` | 步行路线 | 起始点位、终止点位、路段长度 |
| 到访记录 | `visit` | 到访记录 | 到访时刻、观察人员、点位名称 |
| 现场气象 | `weather` | 现场气象 | 云量记录、风力等级、观测时刻 |
| 地表记录 | `surface` | 地表记录 | 地表类型、覆盖程度、观测范围 |
| 采样标记 | `sample` | 采样标记 | 样点编号、采样深度、采样方法 |
| 随手笔记 | `note` | 随手笔记 | 记录地点、观察主题、记录人员 |
| 定位记录 | `location` | 定位记录 | 定位时刻、经纬坐标、定位精度 |
| 照片索引 | `photo` | 照片索引 | 拍摄对象、拍摄时刻、来源设备 |
| 手绘草图 | `sketch` | 手绘草图 | 草图名称、绘制范围、绘制时刻 |
| 物种观察 | `species` | 物种观察 | 物种名称、个体数量、活动迹象 |
| 路况异常 | `hazard` | 路况异常 | 道路名称、通行状况、发现时刻 |
| 随行器材 | `gear` | 随行器材 | 器材编号、校准时刻、电量记录 |
| 草稿整理 | `draft` | 草稿整理 | 草稿标题、修改时刻、对应点位 |
| 日志复核 | `review` | 日志复核 | 记录编号、复核人员、修订说明 |
| 行程汇编 | `bundle` | 行程汇编 | 行程名称、覆盖日期、汇编人员 |
| 交付记录 | `exportlog` | 交付记录 | 导出范围、接收人员、交付时刻 |
| 班次交接 | `shift` | 班次交接 | 出发人员、接替人员、交接地点 |
| 路线交付包 | `handover`（复合对象，见下） | 交付包/回签/器材凭据 | 路线清单、器材清单、处理结果 |

## 路线交付包与回签

「路线交付包」页（导航 `/handover`）把**步行路线与随行器材**打成一个交付包，导出离线 JSON 给接替人，
包内路线与器材在发出时固化快照。相关复合对象（交付包、回签、器材凭据）与普通记录一样持久化在
`localStorage`（集合键 `handover:packages` / `handover:receipts` / `handover:vouchers`），领域逻辑在
`frontend/src/api/handover-service.ts`，类型在 `frontend/src/domain/handover-types.ts`。

- **更正版只换路线**：同编号交付包升版本，旧包标记「已更正」永久留档；随行器材默认原样带出（同一件、不收回）。
- **回签逐条给出去向**：在班次交接页按包内快照登记回签。已撤回路线记「路线已撤回-不生效」，晚到回签不会让
  旧路线复活（步行路线模块也禁止把已撤回路线重新确认）；同一件器材再次出现记「重复接收-已合并」，沿用旧回签
  上接替人的实物签名，不需要重新签。
- **器材可先接收**：随行器材柜台凭回签先办器材接收时开具单独的**器材凭据**，接替人出发前凭凭据核对实物；
  同一件器材重复办理只返回原凭据，不会被接收两次。
- **办完班次交接**：核对当前有效交付包的每条新路线与每件器材都有接收依据（回签签名或器材凭据）后才允许确认，
  否则返回具体缺项。
- **两次交付过程都可追查**：每次发包/更正/回签都会自动在「交付记录」登记一条记录，旧包与更正版按各自当时的
  路线、接收人和处理结果分别留档；交付记录页下方的「交付过程追查」面板可反查关联包与快照路线。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `field-notebook:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
