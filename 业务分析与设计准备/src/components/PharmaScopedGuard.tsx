/**
 * 服务商「选择 / 切换服务药厂」组件套件（Figma 设计稿还原版 · 2026-12-01）
 *
 * 包含：
 *   1. PharmaScopedGuard：药厂业务页按需门禁（0 家几何插画空态 / 1 家自动进入 / ≥2 家页内选择面板 / 已选顶部上下文条）
 *   2. PharmaSelectModal：宽面板切换浮层（身份胶囊 + 双列首字徽标卡片 + 停止合作说明 + 进入按钮）
 *   3. SidebarPharmaSwitcher：左侧主导航左下角常驻「当前服务药厂 / 选择服务药厂」切换卡片
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeftRight, ArrowRight, Building2, Check, ChevronRight, Info, ShieldAlert, X } from "lucide-react";
import { usePermission } from "../context/PermissionContext";
import { enterablePharma, type AuthPrincipal, type ServingPharma, type TenantPrincipal } from "../auth/authTypes";
import {
  grantedPharmasForUser,
  latestRelationshipsOfProvider,
  visiblePharmasForUser,
} from "../data/cooperationModel";
import { getTenantRegistrySnapshot, subscribeTenantRegistry } from "../data/tenantRegistry";
import { useCooperationRevision, useMembershipRevision } from "../hooks/useServingBizScope";
import {
  isProviderSession,
  noPharmaStateOf,
  pharmaGuardPhaseOf,
  pharmaStateMeta,
  staleSelectionNotice,
  type PharmaEmptyState,
  type PharmaGuardPhase,
  type PharmaStateTone,
} from "./pharmaSelectModel";
import "./PharmaScopedGuard.css";

/**
 * 当前会话名下可处理的服务药厂（同步、实时）：合作数据 / 成员身份 / 租户注册表任一变化即重算。
 * 非服务商会话恒为 null。
 */
export function useServingPharmas(principal: AuthPrincipal): ServingPharma[] | null {
  const provider = isProviderSession(principal);
  const coopRevision = useCooperationRevision();
  const memberRevision = useMembershipRevision();
  const registry = useSyncExternalStore(subscribeTenantRegistry, getTenantRegistrySnapshot);
  const userId = principal.userId;
  const tenantId = principal.realm === "TENANT" ? principal.tenantId : "";
  return useMemo<ServingPharma[] | null>(
    () => (provider ? visiblePharmasForUser(userId, tenantId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [provider, userId, tenantId, coopRevision, memberRevision, registry],
  );
}

// ─── 1. 药厂业务页按需门禁（PharmaScopedGuard） ─────────────────────────────

interface PharmaScopedGuardProps {
  /** 当前业务页 ID */
  page: string;
  /** 选择 / 切换服务药厂；返回是否成功 */
  onSelectPharma: (pharmaId: string) => Promise<boolean>;
  /** 打开「切换服务药厂」弹窗 */
  onOpenSwitch: () => void;
  onNavigate: (page: "vendor-access") => void;
  /** 是否有「服务提供方准入」页面权限 */
  canOpenAccess: boolean;
  children: ReactNode;
}

export function PharmaScopedGuard({
  onSelectPharma,
  onOpenSwitch,
  onNavigate,
  canOpenAccess,
  children,
}: PharmaScopedGuardProps) {
  const { principal } = usePermission();
  const provider = isProviderSession(principal);
  const pharmas = useServingPharmas(principal);
  const coopRevision = useCooperationRevision();
  const memberRevision = useMembershipRevision();

  const phase = useMemo<PharmaGuardPhase | null>(() => {
    if (!provider || !pharmas) return null;
    const tenantId = (principal as TenantPrincipal).tenantId;
    const current =
      principal.realm === "TENANT" && principal.currentPharmaTenantId
        ? { id: principal.currentPharmaTenantId, name: principal.currentPharmaName ?? principal.currentPharmaTenantId }
        : undefined;
    return pharmaGuardPhaseOf({
      current,
      pharmas,
      hasRelationship: latestRelationshipsOfProvider(tenantId).length > 0,
      grantedEmpty: (grantedPharmasForUser(principal.userId, tenantId)?.pharmaTenantIds.length ?? 0) === 0,
    });
  }, [provider, pharmas, principal, coopRevision, memberRevision]);

  // 单家可进入时静默自动选中（同一「药厂 × 修订号」只尝试一次，失败回退手动选择）
  const autoKey = phase?.kind === "auto" ? `${phase.target.id}@${coopRevision}:${memberRevision}` : null;
  const autoTriedRef = useRef<string | null>(null);
  const [autoFailedFor, setAutoFailedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!autoKey || phase?.kind !== "auto") return;
    if (autoTriedRef.current === autoKey) return;
    autoTriedRef.current = autoKey;
    void onSelectPharma(phase.target.id).then((ok) => {
      if (!ok && autoTriedRef.current === autoKey) setAutoFailedFor(autoKey);
    });
  }, [autoKey, phase, onSelectPharma]);
  const autoFailed = autoKey !== null && autoFailedFor === autoKey;

  if (!provider) return <>{children}</>;

  if (!phase || !pharmas) {
    return <PanelLoading text="正在加载合作药厂…" />;
  }
  const staleText = phase.kind === "active" ? null : staleSelectionNotice(phase.stale);

  if (phase.kind === "active") {
    return (
      <div className="psg-root" data-psg="active">
        <ContextBar target={phase.target} canSwitch={phase.canSwitch} onOpenSwitch={onOpenSwitch} />
        <div key={phase.target.id} className="psg-page">
          {children}
        </div>
      </div>
    );
  }

  if (phase.kind === "auto") {
    if (!autoFailed) {
      return (
        <div className="psg-root" data-psg="auto">
          <PanelLoading text={`正在进入 ${phase.target.name}…`} />
          <StaleNotice text={staleText} />
        </div>
      );
    }
    return (
      <div className="psg-root" data-psg="auto-failed">
        <PickPanel
          options={[phase.target]}
          staleText={staleText}
          errorText="自动进入未成功，请点击下方按钮重试。"
          onSelect={onSelectPharma}
        />
      </div>
    );
  }

  if (phase.kind === "pick") {
    return (
      <div className="psg-root" data-psg="pick">
        <PickPanel options={phase.options} staleText={staleText} onSelect={onSelectPharma} />
      </div>
    );
  }

  return (
    <div className="psg-root" data-psg="empty">
      <EmptyPanel
        state={phase.state}
        staleText={staleText}
        canOpenAccess={canOpenAccess}
        onNavigate={onNavigate}
      />
    </div>
  );
}

// ─── 2. 侧边栏左下角「服务药厂切换卡」（替代原静态「数据已同步」） ─────────────

interface SidebarPharmaSwitcherProps {
  principal: AuthPrincipal;
  pharmas: ServingPharma[] | null;
  collapsed: boolean;
  onOpenSwitch: () => void;
}

export function SidebarPharmaSwitcher({
  principal,
  pharmas,
  collapsed,
  onOpenSwitch,
}: SidebarPharmaSwitcherProps) {
  if (!isProviderSession(principal)) return null;
  const tenant = principal as TenantPrincipal;
  const enterable = (pharmas ?? []).filter((p) => enterablePharma(p));
  const currentId = tenant.currentPharmaTenantId;
  const activePharma =
    (currentId ? enterable.find((p) => p.id === currentId) : undefined) ?? enterable[0];

  // 0 家可用合作药厂：弱化只读提示，不提供无效点击
  if (enterable.length === 0) {
    return (
      <div
        className={`psg-sidebar-card psg-sidebar-card--readonly psg-sidebar-card--empty${
          collapsed ? " psg-sidebar-card--collapsed" : ""
        }`}
        title="暂无合作药厂"
      >
        <span className="psg-sidebar-icon" aria-hidden>
          <Building2 size={15} />
        </span>
        {!collapsed && (
          <span className="psg-sidebar-meta">
            <span className="psg-sidebar-overline">业务数据视角</span>
            <strong className="psg-sidebar-name">暂无合作药厂</strong>
          </span>
        )}
      </div>
    );
  }

  // 仅 1 家可用合作药厂：纯展示该药厂及状态，不显示切换图标、不可点开弹窗
  if (enterable.length === 1 && activePharma) {
    const stopped = activePharma.status === "stopped";
    const statusText = stopped ? "已停止合作" : "合作中";
    return (
      <div
        className={`psg-sidebar-card psg-sidebar-card--readonly${
          stopped ? " psg-sidebar-card--stopped" : ""
        }${collapsed ? " psg-sidebar-card--collapsed" : ""}`}
        title={`当前服务药厂：${activePharma.name}（${statusText}）`}
      >
        <span className="psg-sidebar-icon" aria-hidden>
          {activePharma.name.slice(0, 1)}
        </span>
        {!collapsed && (
          <span className="psg-sidebar-meta">
            <span className="psg-sidebar-overline">
              <span className={`psg-sidebar-dot${stopped ? " psg-sidebar-dot--stopped" : ""}`} />
              当前服务药厂 · {statusText}
            </span>
            <strong className="psg-sidebar-name">{activePharma.name}</strong>
          </span>
        )}
      </div>
    );
  }

  // 多家可用药厂（≥ 2 家）：可点击弹出宽面板切换浮层
  const hasSelected = Boolean(activePharma);
  const stopped = activePharma?.status === "stopped";
  const statusText = stopped ? "已停止合作" : "合作中";
  const tooltip = activePharma
    ? `当前服务药厂：${activePharma.name}（点击切换）`
    : "点击选择服务药厂";

  return (
    <button
      type="button"
      className={`psg-sidebar-card${!hasSelected ? " psg-sidebar-card--prompt" : ""}${
        stopped ? " psg-sidebar-card--stopped" : ""
      }${collapsed ? " psg-sidebar-card--collapsed" : ""}`}
      onClick={onOpenSwitch}
      title={tooltip}
      aria-label={tooltip}
    >
      <span className="psg-sidebar-icon" aria-hidden>
        {activePharma ? activePharma.name.slice(0, 1) : <Building2 size={15} />}
      </span>
      {!collapsed && (
        <>
          <span className="psg-sidebar-meta">
            <span className="psg-sidebar-overline">
              {activePharma ? (
                <>
                  <span className={`psg-sidebar-dot${stopped ? " psg-sidebar-dot--stopped" : ""}`} />
                  当前服务药厂 · {statusText}
                </>
              ) : (
                `业务数据视角 · ${enterable.length} 家可选`
              )}
            </span>
            <strong className="psg-sidebar-name">
              {activePharma ? activePharma.name : "选择服务药厂"}
            </strong>
          </span>
          <span className="psg-sidebar-action" aria-hidden>
            {activePharma ? <ArrowLeftRight size={14} /> : <ChevronRight size={15} />}
          </span>
        </>
      )}
    </button>
  );
}

// ─── 3. 宽面板切换浮层（PharmaSelectModal · Figma 画板 01） ──────────────────

interface PharmaSelectModalProps {
  open: boolean;
  principal: AuthPrincipal;
  pharmas: ServingPharma[];
  canOpenAccess: boolean;
  onSelect: (pharmaId: string) => Promise<boolean>;
  onNavigateAccess: () => void;
  onClose: () => void;
}

export function PharmaSelectModal({
  open,
  principal,
  pharmas,
  canOpenAccess,
  onSelect,
  onNavigateAccess,
  onClose,
}: PharmaSelectModalProps) {
  const [selectedId, setSelectedId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  const provider = isProviderSession(principal);
  const tenant = provider ? (principal as TenantPrincipal) : null;
  const currentId = tenant?.currentPharmaTenantId;
  const enterable = useMemo(() => pharmas.filter((p) => enterablePharma(p)), [pharmas]);

  // 打开浮层时默认高亮：若已选药厂且有其它家可切，默认指向下一家方便一键切换；否则指向第一家
  useEffect(() => {
    if (!open || enterable.length === 0) return;
    const alt = currentId ? enterable.find((p) => p.id !== currentId) : undefined;
    setSelectedId((alt ?? enterable[0]).id);
  }, [open, currentId, enterable]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  if (!open || !tenant) return null;

  const emptyState = enterable.length === 0 ? noPharmaStateOf(tenant.userId, tenant.tenantId) : null;
  const title = currentId ? "切换服务药厂" : "选择服务药厂";
  const subtitle = currentId
    ? "切换后当前页面将展示所选药厂的业务数据"
    : "选择后当前页面将展示所选药厂的业务数据";
  const selectedPharma = enterable.find((p) => p.id === selectedId) ?? enterable[0];
  const roleText = tenant.roleNames[0] ?? "企业成员";
  const hasStoppedOption = enterable.some((p) => p.status === "stopped");

  const commitSelection = async (target: ServingPharma | undefined) => {
    if (!target || submitting) return;
    if (target.id === currentId) {
      onClose();
      return;
    }
    setSubmitting(true);
    try {
      await onSelect(target.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="psg-modal-backdrop"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`psg-modal-shell${emptyState ? " psg-modal-shell--narrow" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="psg-modal-ambient" aria-hidden />

        <div className="psg-modal-head">
          <div>
            <span className="psg-eyebrow">SERVICE CONTEXT</span>
            <h3>{title}</h3>
            <p>{subtitle}</p>
          </div>
          <div className="psg-head-actions">
            {!emptyState && (
              <span className="psg-identity-pill" title={`${tenant.tenantName} · ${tenant.name}（${roleText}）`}>
                <span className="psg-identity-icon" aria-hidden>
                  {tenant.tenantName.slice(0, 1)}
                </span>
                <span className="psg-identity-org">{tenant.tenantName}</span>
                <i className="psg-identity-sep" aria-hidden />
                <span className="psg-identity-user">
                  {tenant.name}（{roleText}）
                </span>
              </span>
            )}
            <button
              type="button"
              className="psg-close-button"
              aria-label="关闭"
              disabled={submitting}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="psg-modal-body">
          {emptyState ? (
            <div className="psg-empty-card psg-empty-card--modal">
              <EmptyIllustration />
              <h4>{emptyState.title}</h4>
              <p>{emptyState.description}</p>
              <div className="psg-empty-actions">
                {emptyState.kind === "no_relationship" && canOpenAccess && (
                  <button
                    type="button"
                    className="psg-btn psg-btn--primary"
                    onClick={() => {
                      onClose();
                      onNavigateAccess();
                    }}
                  >
                    前往服务提供方准入
                    <ArrowRight size={15} />
                  </button>
                )}
                <button type="button" className="psg-btn psg-btn--secondary" onClick={onClose}>
                  关闭
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="psg-section-caption">
                <span>选择要进入的药厂</span>
                <span>{enterable.length} 家合作药厂</span>
              </div>
              <div className="psg-factory-grid" role="listbox" aria-label={title}>
                {enterable.map((pharma) => (
                  <FactoryCard
                    key={pharma.id}
                    pharma={pharma}
                    selected={selectedPharma?.id === pharma.id}
                    current={pharma.id === currentId}
                    disabled={submitting}
                    onSelect={() => setSelectedId(pharma.id)}
                    onDoubleClick={() => void commitSelection(pharma)}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {!emptyState && (
          <div className="psg-modal-footer">
            <p className="psg-modal-footer-note">
              <Info size={14} aria-hidden />
              {hasStoppedOption
                ? "已停止合作的药厂不再发新任务，已发任务仍可正常处理"
                : "切换药厂仅改变业务数据视角，所属企业与人员身份保持不变"}
            </p>
            <div className="psg-modal-footer-actions">
              <button
                type="button"
                className="psg-btn psg-btn--secondary"
                disabled={submitting}
                onClick={onClose}
              >
                取消
              </button>
              <button
                type="button"
                className="psg-btn psg-btn--primary"
                disabled={!selectedPharma || submitting}
                onClick={() => void commitSelection(selectedPharma)}
              >
                {submitting ? (
                  <>
                    <span className="psg-spin psg-spin--light" aria-hidden />
                    正在进入…
                  </>
                ) : (
                  <>
                    进入{selectedPharma?.name ?? ""}
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 内部复刻视图组件（FactoryCard / ContextBar / PickPanel / EmptyPanel） ────

const statusPillClass = (tone: PharmaStateTone) => `psg-status-pill psg-status-pill--${tone}`;

function BuildingWatermark() {
  return (
    <svg
      aria-hidden="true"
      className="psg-factory-mark-watermark"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M4 21h16M6.5 21V5.8c0-.7.4-1.3 1.1-1.6l7-2.6c1-.4 2 .4 2 1.4v18M9.5 7.5h.01M13.5 6h.01M9.5 11.5h.01M13.5 10h.01M9.5 15.5h.01M13.5 14h.01"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

function FactoryCard({
  pharma,
  selected,
  current = false,
  compact = false,
  disabled = false,
  onSelect,
  onDoubleClick,
}: {
  pharma: ServingPharma;
  selected: boolean;
  current?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onDoubleClick?: () => void;
}) {
  const meta = pharmaStateMeta(pharma);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      disabled={disabled}
      className={`psg-factory-card${selected ? " is-selected" : ""}${
        compact ? " psg-factory-card--compact" : ""
      }`}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
    >
      <span className="psg-factory-mark" aria-hidden>
        <span className="psg-factory-mark-char">{pharma.name.slice(0, 1)}</span>
        <BuildingWatermark />
      </span>
      <span className="psg-factory-info">
        <span className="psg-factory-name-row">
          <strong>{pharma.name}</strong>
          {current && <span className="psg-current-pill">当前</span>}
        </span>
        <span className={statusPillClass(meta.tone)}>
          <span className="psg-status-dot" aria-hidden />
          {meta.tag}
        </span>
      </span>
      <span className="psg-radio-mark" aria-hidden>
        {selected && <Check size={13} strokeWidth={2.6} />}
      </span>
    </button>
  );
}

function ContextBar({
  target,
  canSwitch,
  onOpenSwitch,
}: {
  target: ServingPharma;
  canSwitch: boolean;
  onOpenSwitch: () => void;
}) {
  const meta = pharmaStateMeta(target);
  return (
    <div className="psg-contextbar" role="status" aria-live="polite">
      <span className="psg-contextbar-main">
        <span className="psg-contextbar-badge" aria-hidden>
          {target.name.slice(0, 1)}
        </span>
        <span className="psg-contextbar-label">当前服务药厂</span>
        <strong className="psg-contextbar-name">{target.name}</strong>
        <span className={statusPillClass(meta.tone)}>
          <span className="psg-status-dot" aria-hidden />
          {meta.tag}
        </span>
      </span>
      {canSwitch && (
        <button type="button" className="psg-contextbar-switch" onClick={onOpenSwitch}>
          <ArrowLeftRight size={13} aria-hidden />
          切换服务药厂
        </button>
      )}
    </div>
  );
}

function StaleNotice({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="psg-notice" role="alert">
      <ShieldAlert size={15} aria-hidden />
      <span>{text}</span>
    </div>
  );
}

function PanelLoading({ text }: { text: string }) {
  return (
    <div className="psg-loading" role="status" aria-live="polite">
      <span className="psg-spin" aria-hidden />
      <span>{text}</span>
    </div>
  );
}

function PickPanel({
  options,
  staleText,
  errorText,
  onSelect,
}: {
  options: ServingPharma[];
  staleText: string | null;
  errorText?: string;
  onSelect: (pharmaId: string) => Promise<boolean>;
}) {
  const [selectedId, setSelectedId] = useState<string>(() => options[0]?.id ?? "");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!options.some((o) => o.id === selectedId) && options[0]) {
      setSelectedId(options[0].id);
    }
  }, [options, selectedId]);

  const selectedPharma = options.find((o) => o.id === selectedId) ?? options[0];

  const handleConfirm = async (target: ServingPharma | undefined) => {
    if (!target || submitting) return;
    setSubmitting(true);
    try {
      await onSelect(target.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="psg-inline-stage">
      <div className="psg-inline-panel">
        <div className="psg-inline-title">
          <span className="psg-mini-building" aria-hidden>
            <Building2 size={20} />
          </span>
          <div>
            <h2>选择服务药厂</h2>
            <p>选择后，当前页面将展示对应药厂的业务数据</p>
          </div>
        </div>

        <StaleNotice text={staleText} />
        {errorText && <StaleNotice text={errorText} />}

        <div className="psg-factory-grid" role="listbox" aria-label="合作药厂列表">
          {options.map((pharma) => (
            <FactoryCard
              key={pharma.id}
              compact
              pharma={pharma}
              selected={selectedPharma?.id === pharma.id}
              disabled={submitting}
              onSelect={() => setSelectedId(pharma.id)}
              onDoubleClick={() => void handleConfirm(pharma)}
            />
          ))}
        </div>

        <div className="psg-inline-footer">
          <span>可随时在左下角或页面顶部切换服务药厂</span>
          <button
            type="button"
            className="psg-btn psg-btn--primary"
            disabled={!selectedPharma || submitting}
            onClick={() => void handleConfirm(selectedPharma)}
          >
            {submitting ? (
              <>
                <span className="psg-spin psg-spin--light" aria-hidden />
                正在进入…
              </>
            ) : (
              <>
                进入{selectedPharma?.name ?? ""}
                <ArrowRight size={15} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptyIllustration() {
  return (
    <div className="psg-empty-illustration" aria-hidden="true">
      <span className="psg-orbit psg-orbit--one" />
      <span className="psg-orbit psg-orbit--two" />
      <span className="psg-illus-back" />
      <span className="psg-illus-card">
        <svg fill="none" height="34" viewBox="0 0 24 24" width="34">
          <path
            d="M5 20h14M7 20V8l5-3 5 3v12M10 11h.01M14 11h.01M10 15h.01M14 15h.01"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </svg>
      </span>
      <span className="psg-illus-badge">
        <Check size={13} strokeWidth={2.6} />
      </span>
    </div>
  );
}

function EmptyPanel({
  state,
  staleText,
  canOpenAccess,
  onNavigate,
}: {
  state: PharmaEmptyState;
  staleText: string | null;
  canOpenAccess: boolean;
  onNavigate: (page: "vendor-access") => void;
}) {
  const variantLabel =
    state.kind === "no_relationship"
      ? "企业维度"
      : state.kind === "no_scope"
        ? "成员范围"
        : "业务授权";

  return (
    <div className="psg-empty-stage">
      <div className="psg-empty-ambient" aria-hidden />
      <div className="psg-empty-card">
        <span className="psg-variant-label">{variantLabel}</span>
        <EmptyIllustration />
        <h2>{state.title}</h2>
        <p>{state.description}</p>
        <StaleNotice text={staleText} />

        {state.kind === "no_relationship" && canOpenAccess && (
          <div className="psg-empty-actions">
            <button
              type="button"
              className="psg-btn psg-btn--primary"
              onClick={() => onNavigate("vendor-access")}
            >
              前往服务提供方准入
              <ArrowRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
