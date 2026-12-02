/**
 * 服务商「合作关系变化」状态感知组件（Figma 设计稿还原版 · 2026-12-01）
 *
 * 覆盖四种服务商合作状态场景：
 *   ① 暂无合作药厂（如林晓芸 · 瑞行推广）
 *   ② 准入审核中（如唐悦 · 恒达推广）
 *   ③ 正常合作中（如黄峰 · 百益制药）
 *   ④ 已停止合作（如孙琪 · 康宁制药，或切换至已停止合作药厂）
 */
import { useState } from "react";
import { AlertTriangle, ArrowLeftRight, ArrowRight, Building2, Clock3, Info, X } from "lucide-react";
import { enterablePharma, type AuthPrincipal, type ServingPharma, type TenantPrincipal } from "../auth/authTypes";
import { allTenants, relationshipBetween } from "../data/cooperationModel";
import type { ProviderAdmissionState } from "../pages/vendor-access/providerAdmission";
import type { PageId } from "../types";
import { isProviderSession } from "./pharmaSelectModel";
import "./ProviderCoopNotice.css";

/**
 * 实时判定当前服务商与指定药厂（按租户 ID 或展示名匹配）的合作关系是否为「已停止合作」。
 */
export function isPharmaCoopStopped(
  providerTenantId: string | undefined,
  target: { pharmaId?: string; pharmaName?: string },
): boolean {
  if (!providerTenantId) return false;
  let pharmaId = target.pharmaId;
  if (!pharmaId && target.pharmaName) {
    const matched = allTenants().find(
      (t) => t.kind === "pharma" && t.name === target.pharmaName,
    );
    pharmaId = matched?.id;
  }
  if (!pharmaId) return false;
  const rel = relationshipBetween(pharmaId, providerTenantId);
  return rel?.status === "stopped";
}

// ─── 1. 药厂标识胶囊（FactoryLabel） ───────────────────────────────────────

export function FactoryLabel({
  name,
  state,
  compact = false,
}: {
  name: string;
  state?: "合作中" | "已停止合作";
  compact?: boolean;
}) {
  return (
    <span className={`pcn-factory-label${compact ? " pcn-factory-label--compact" : ""}`}>
      <span className="pcn-factory-logo" aria-hidden>
        {name.slice(0, 1)}
      </span>
      <span className="pcn-factory-name">{name}</span>
      {state && (
        <span
          className={`pcn-factory-state ${
            state === "合作中" ? "pcn-factory-state--live" : "pcn-factory-state--ended"
          }`}
        >
          {state}
        </span>
      )}
    </span>
  );
}

// ─── 2. 右上角可关闭悬浮状态提醒卡（ProviderStatusNotice） ─────────────────

interface ProviderStatusNoticeProps {
  principal: AuthPrincipal;
  pharmas: ServingPharma[] | null;
  admissionState: ProviderAdmissionState | null;
  currentPage: PageId;
  canOpenAccess: boolean;
  canOpenTasks: boolean;
  onNavigate: (page: PageId) => void;
}

interface DerivedNotice {
  key: string;
  tone: "default" | "ended";
  kicker: string;
  title: string;
  body: string;
  actionLabel?: string;
  actionTarget?: PageId;
}

function deriveProviderNotice(props: ProviderStatusNoticeProps): DerivedNotice | null {
  const { principal, pharmas, admissionState, currentPage, canOpenAccess, canOpenTasks } = props;
  if (!isProviderSession(principal)) return null;
  const tenant = principal as TenantPrincipal;
  const enterable = (pharmas ?? []).filter((p) => enterablePharma(p));
  const activePharma =
    (tenant.currentPharmaTenantId
      ? enterable.find((p) => p.id === tenant.currentPharmaTenantId)
      : undefined) ?? enterable[0];

  // ① 当前负责/选中药厂处于「已停止合作」
  if (activePharma && activePharma.status === "stopped") {
    const shortName = activePharma.name.replace(/(制药|药业|医药|生物).*$/, "") || activePharma.name;
    return {
      key: `${tenant.userId}:stopped:${activePharma.id}`,
      tone: "ended",
      kicker: "合作状态变更",
      title: `${activePharma.name}已停止合作`,
      body: "该药厂不再向贵司发新任务，已发任务仍可按原权限确认、执行、结算、查询和导出。",
      ...(canOpenTasks && currentPage !== "task-dispatch"
        ? { actionLabel: `查看${shortName}旧任务`, actionTarget: "task-dispatch" as PageId }
        : {}),
    };
  }

  // ② 尚无合作关系，但存在在途准入任务（如唐悦 · 准入审核中）
  if (admissionState?.phase === "pending" && admissionState.inflight.length > 0) {
    const first = admissionState.inflight[0];
    const isReview = first.status === "审核中";
    return {
      key: `${tenant.userId}:pending:${first.id}:${first.status}`,
      tone: "default",
      kicker: "准入进度更新",
      title: isReview ? `${first.pharmaName}正在审核材料` : `${first.pharmaName}准入待处理`,
      body: isReview
        ? `${first.pharmaName}正在审核贵司提交的准入材料，审核通过后将自动建立合作关系。`
        : `贵司在${first.pharmaName}有待提交或待修改的准入材料，完成后即可进入审核。`,
      ...(canOpenAccess && currentPage !== "vendor-access"
        ? { actionLabel: "查看进度", actionTarget: "vendor-access" as PageId }
        : {}),
    };
  }

  // ③ 暂无合作关系且无在途准入（如林晓芸 · 没准入）
  if (admissionState?.phase === "none") {
    return {
      key: `${tenant.userId}:none`,
      tone: "default",
      kicker: "合作概况",
      title: "暂无合作药厂",
      body: "可输入准入码发起线上准入，或联系药厂在「合作关系」中添加本企业码直接建立合作；企业组织与成员仍可正常管理。",
      ...(canOpenAccess && currentPage !== "vendor-access"
        ? { actionLabel: "前往服务提供方准入", actionTarget: "vendor-access" as PageId }
        : {}),
    };
  }

  return null;
}

export function ProviderStatusNotice(props: ProviderStatusNoticeProps) {
  const [dismissedKeys, setDismissedKeys] = useState<Record<string, boolean>>({});
  const notice = deriveProviderNotice(props);
  if (!notice || dismissedKeys[notice.key]) return null;

  const isEnded = notice.tone === "ended";
  const isReview = notice.kicker === "准入进度更新";

  return (
    <aside
      className={`pcn-status-notice${isEnded ? " pcn-status-notice--ended" : ""}`}
      aria-live="polite"
    >
      <div className="pcn-notice-accent" aria-hidden />
      <div className="pcn-notice-icon" aria-hidden>
        {isEnded ? (
          <AlertTriangle size={19} />
        ) : isReview ? (
          <Clock3 size={19} />
        ) : (
          <Building2 size={19} />
        )}
      </div>
      <div className="pcn-notice-copy">
        <span className="pcn-notice-kicker">{notice.kicker}</span>
        <strong>{notice.title}</strong>
        <p>{notice.body}</p>
        {notice.actionLabel && notice.actionTarget && (
          <button
            type="button"
            className="pcn-notice-action"
            onClick={() => props.onNavigate(notice.actionTarget!)}
          >
            {notice.actionLabel}
            <ArrowRight size={14} aria-hidden />
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="关闭提醒"
        className="pcn-notice-close"
        onClick={() => setDismissedKeys((prev) => ({ ...prev, [notice.key]: true }))}
      >
        <X size={16} />
      </button>
    </aside>
  );
}

// ─── 3. 工作台顶部「当前负责药厂」焦点卡（ProviderFactoryFocusCard） ────────

export function ProviderFactoryFocusCard({
  activePharma,
  enterableCount,
  canOpenTasks,
  onOpenSwitch,
  onNavigateTasks,
}: {
  activePharma?: ServingPharma;
  enterableCount: number;
  canOpenTasks: boolean;
  onOpenSwitch?: () => void;
  onNavigateTasks: () => void;
}) {
  if (enterableCount === 0) return null;

  // 多家药厂但尚未选择：引导一键打开选药厂浮层
  if (!activePharma) {
    return (
      <section className="pcn-factory-focus">
        <div className="pcn-focus-head">
          <span className="pcn-focus-overline">业务数据视角</span>
          <FactoryLabel name={`共 ${enterableCount} 家合作药厂`} />
        </div>
        <p className="pcn-focus-desc">
          选择当前要处理的服务药厂后，即可直接查看对应药厂的任务与业务进展
        </p>
        <div className="pcn-focus-actions">
          {onOpenSwitch && (
            <button type="button" className="pcn-focus-btn" onClick={onOpenSwitch}>
              选择服务药厂
              <ArrowRight size={14} aria-hidden />
            </button>
          )}
        </div>
      </section>
    );
  }

  const ended = activePharma.status === "stopped";
  return (
    <section className={`pcn-factory-focus${ended ? " pcn-factory-focus--ended" : ""}`}>
      <div className="pcn-focus-head">
        <span className="pcn-focus-overline">当前负责药厂</span>
        <FactoryLabel
          name={activePharma.name}
          state={ended ? "已停止合作" : "合作中"}
        />
      </div>
      <p className="pcn-focus-desc">
        {ended
          ? "合作已停止，该药厂不会再下发新任务 · 已发任务原有操作权限保持不变"
          : "合作正常 · 任务和待办已按您的负责范围更新"}
      </p>
      <div className="pcn-focus-actions">
        {enterableCount >= 2 && onOpenSwitch && (
          <button type="button" className="pcn-focus-btn pcn-focus-btn--ghost" onClick={onOpenSwitch}>
            <ArrowLeftRight size={13} aria-hidden />
            切换药厂
          </button>
        )}
        {canOpenTasks && (
          <button type="button" className="pcn-focus-btn" onClick={onNavigateTasks}>
            进入任务执行
            <ArrowRight size={14} aria-hidden />
          </button>
        )}
      </div>
    </section>
  );
}

// ─── 4. 任务列表页 & 任务详情抽屉「已停止合作」温和提示条 ──────────────────

export function StoppedCoopInlineAlert({ pharmaName }: { pharmaName: string }) {
  return (
    <div className="pcn-inline-alert" role="status">
      <Info size={17} aria-hidden />
      <div className="pcn-inline-alert-body">
        <strong>{pharmaName}已停止合作，不会再有新任务</strong>
        <span>下列均为合作停止前已下发的任务，原有确认、执行、结算与导出权限保持不变。</span>
      </div>
    </div>
  );
}

export function StoppedCoopDetailBanner({ pharmaName }: { pharmaName: string }) {
  return (
    <div className="pcn-detail-banner" role="status">
      <Info size={17} aria-hidden />
      <div className="pcn-detail-banner-body">
        <strong>合作已停止，但此任务仍可继续处理</strong>
        <span>与{pharmaName}的合作已停止，您仍可按原权限确认、执行、结算、查询和导出。</span>
      </div>
    </div>
  );
}
