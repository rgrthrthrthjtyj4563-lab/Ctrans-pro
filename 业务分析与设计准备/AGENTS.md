# 演示原型开发规则

> 本文件与仓库根目录 `../AGENTS.md` 保持一致，确保直接打开 8443 子工程目录时 AI 同样加载完整范围约束。

- 本项目用于业务演示和开发交接。每次修改以用户本次提出的场景为范围，做到演示者能从入口走到结果，开发能看懂涉及的业务规则。
- 只改本次需求直接涉及的页面、数据和交互。确实影响演示结果的联动要一起改，例如弹窗确认后，列表应显示刚才确认的金额。演示所需的数据可以模拟。
- 操作日志、审计记录、埋点、通知等配套功能，仅在用户明确要求，或本次演示必须展示其结果时才新增或修改。例如调整发包预算时，默认只处理预算试算与确认后的展示；用户明确要演示“谁改了预算”时，再处理对应记录。
- 验收时走通本次受影响的流程即可收工。发现无关问题可以简短指出，留待单独安排，不顺手修复、重构或扩展功能。

## 冻结区清单（只读，严禁修改）

以下模块已定稿冻结，除非用户明确点名要修改其中某页，否则任何业务迭代严禁修改、严禁顺手联动或补日志/权限：

- **贝医管理员（平台后台）**：`src/pages/TenantManagement.tsx`、`src/pages/TenantPackageManagement.tsx`、`src/pages/MenuManage.tsx`、`src/pages/AuditLog.tsx`（系统审计日志）
- **企业管理（药厂/服务商共用）**：`src/pages/OrgStructure.tsx`、`src/pages/UserManage.tsx`、`src/pages/RoleManage.tsx`、`src/pages/RolePreview.tsx`、`src/pages/AuditLog.tsx`（企业审计日志）
- **登录认证与权限租户底座**：`src/auth/*`、`src/context/PermissionContext.tsx`、`src/data/permissions.ts`、`src/data/tenantRegistry.ts`、`src/data/tenantPackages.ts`、`src/context/MessageCenterContext.tsx`、`src/context/NotifyChannelContext.tsx`

## 改动范围与共享层护栏

- **按业务影响确认，而非死卡文件数**：同一演示场景内的目标页面组件与必要联动直接完成（例如改预算弹窗并同步列表回显）。只有需求未明确授权、却必须修改共享业务规则（如 `src/types.ts`、`src/data/mockData.ts`、`src/data/cooperationModel.ts`、`src/context/TaskDataContext.tsx`、`src/hooks/useServingBizScope.ts`、`src/App.tsx`）、触及冻结模块或扩大演示范围时，才先列出拟改动清单及原因，确认后再实施。
- **开工记基线，交付前自检差异**：动手前先记录工作区已有未提交改动；交付前核对本次新增差异，确保每处改动都能对应本次验收步骤。若发现顺手改了格式、无关文案或无关逻辑，主动移除自己引入的无关部分，同时保留原有未提交工作。
- **优先页面内自闭环**：仅服务于当前页面或本次演示场景的字段、交互状态与模拟数据，优先放在目标页面或同目录局部文件中处理，不往全局 `types.ts`、`mockData.ts` 或全局 Context 里强塞字段。
- **不把关联当成必改项**：看到权限、消息中心、审计日志、新手引导、跨页统计或其他页面引用了同一概念时，除非用户明确要求联动演示，否则一律不动。
- **不顺手扩编测试与巨石文件**：不为了局部 UI 或演示调整去顺手改造无关的历史单测、其他页面文案或全局样式；新增复杂弹窗/区块优先拆成独立小文件，不再继续膨胀已有数千行单文件。

## 组织架构与企业管理资料入口

- 先看 [重构文档索引](</Users/lee/本地/Obsidian Vault/重构/_文档分类索引.md#当前入口>) 的「当前入口」。核对组织架构现状和日常验收时，以用户指定的 [8443 原型](http://192.168.1.30:8443/) 和 [组织架构需求文档](</Users/lee/本地/Obsidian Vault/重构/对接文档/组织架构需求文档.md>) 为准。
- 8443 的运行工程位于 `/Users/lee/Developer/CompanyProjects/贝医项目/重构/业务分析与设计准备/`。外盘同名工程、旧分支和旧预览仅供对应任务参考。
- 先验证角色、入口和实际操作。源码字段和演示数据可解释现有实现；旧任务提示词、未采纳方案及工作组旧链路供追溯。只有本次任务明确包含某条改造时，才把它列入实施范围。

## 自动化边界守卫（强制执行）

- 本工程已启用机器级边界守卫（`boundary.config.json` + `scripts/boundary-guard.mjs`）：
  - **冻结区文件已加系统级只读锁**，严禁自行解锁或绕过；
  - **禁止修改 `boundary.config.json`、`boundary.snapshot.json`、`scripts/boundary-guard.mjs`**，禁止 AI 自行执行 `guard:unlock` 或 `guard:baseline`；
  - **每次完成开发后，必须运行 `pnpm build`（会自动执行 `prebuild` 边界校验）通过后方可交付**；
  - 仅在用户明确授权修改某个共享层文件时，才可在本次校验中使用 `GUARD_ALLOW=<文件路径> pnpm build` 临时放行，并在交付说明中如实列明改动原因。
