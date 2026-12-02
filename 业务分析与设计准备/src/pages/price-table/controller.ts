// 统一价目表维护（强兜底方案A版）—— 视图渲染、弹窗管理与交互控制器
import {
  STORAGE_KEY,
  bizFieldProfile,
  cityNames,
  currentTenantId,
  domains,
  fieldCatalog,
  formulaFunctionByName,
  formulaFunctionCategories,
  formulaFunctions,
  genId,
  hasConfiguredPrice,
  initialCities,
  initialRegions,
  initialServices,
  isFallbackRule,
  isMultiOp,
  legacyStorageKey,
  makeBands,
  makeDefaultClient,
  makeFallbackRule,
  makeInitialPriceLists,
  normalizeServiceRules,
  nowStr,
  operators,
  schemes,
  splitRules,
  type ConditionItem,
  type GeoBand,
  type PayConfig,
  type PriceListProfile,
  type PriceRule,
  type PriceTableDB,
  type PricingMode,
  type SchemeMode,
  type ServiceDef,
} from './data';
import {
  aiGenerateFormula,
  checkFormulaZeroBoundary,
  checkSingleEnumFullCoverage,
  esc,
  evalFormula,
  evalFormulaValue,
  fieldOptionsFor,
  formulaStructure,
  groupPossible,
  linearTerms,
  matchesRule,
  money,
  operatorKeysFor,
  referencedFields,
  renderConditionPlain,
  renderConditionsHTML,
  renderFormulaBackdrop,
  renderFormulaVisual,
  rulesOverlap,
} from './engine';
import {
  coveredProductIds,
  matchPriceProduct,
  migrateProductRefs,
  occupiedProductIds,
  specNoteOf,
  type PriceProduct,
} from './productBinding';
import { openPriceListCreateModal } from './priceListModal';

type RouteState =
  | { view: 'lists' }
  | { view: 'catalog'; plId?: string; group?: string }
  | { view: 'rules'; plId?: string; serviceId: string }
  | { view: 'bands'; plId?: string; group?: string };

export interface MountOptions {
  onConfigMutated?: () => void;
  /** 可配置的品种（品种档案 + 确认归属，稳定 ID；由页面从 useProductNames 传入） */
  products: PriceProduct[];
  /** 旧名称 → 品种稳定 ID；歧义 / 未知返回 null（唯一命中口径） */
  stableIdOfName: (name: string) => string | null;
}

export function mountPriceTableV2(root: HTMLElement, options: MountOptions): { destroy: () => void } {
  const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
    root.querySelector<T>(`[id="${id}"]`);

  const mainEl = byId<HTMLElement>('pt-v2-main')!;
  const dialog = byId<HTMLDialogElement>('pt-v2-dialog')!;
  const form = byId<HTMLFormElement>('pt-v2-form')!;
  const fxDialog = byId<HTMLDialogElement>('pt-v2-fxDialog')!;
  const noticeEl = byId<HTMLElement>('pt-v2-notice')!;

  const PRODUCTS = options.products;
  const productById = new Map(PRODUCTS.map((p) => [p.id, p]));
  const productOf = (id: string): PriceProduct | undefined => productById.get(id);
  /** 品种显示名；档案里已不存在的 ID 保留绑定并如实标注，不自动解绑 */
  const productLabel = (id: string): string => productOf(id)?.displayName ?? `（档案中未找到的品种 ${id}）`;

  /* ==================== 本地持久化与状态 ==================== */
  /**
   * 旧版按名称保存的适用品种 → 稳定 ID。无法唯一对应的名称原值进 legacyProducts（待核对），
   * 每次加载重试一次：档案补齐后能唯一对应的历史名称按确认结果回到绑定。
   */
  function migratePriceList(pl: PriceListProfile): PriceListProfile {
    if (pl.scope !== 'products') return pl;
    const before = pl.products ?? [];
    const beforeLegacy = pl.legacyProducts ?? [];
    const kept = migrateProductRefs(before, PRODUCTS, options.stableIdOfName);
    const retried = migrateProductRefs(beforeLegacy, PRODUCTS, options.stableIdOfName);
    const productIds = [...kept.productIds, ...retried.productIds];
    const legacy = [...kept.legacy, ...retried.legacy];
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (same(productIds, before) && same(legacy, beforeLegacy)) return pl;
    const next: PriceListProfile = { ...pl, products: productIds };
    if (legacy.length) next.legacyProducts = legacy;
    else delete next.legacyProducts;
    return next;
  }

  function loadDB(): PriceTableDB {
    try {
      const rawStr = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(legacyStorageKey);
      if (rawStr) {
        const raw = JSON.parse(rawStr);
        if (Array.isArray(raw?.priceLists)) {
          const rawLists = (raw.priceLists as PriceListProfile[]).filter((pl) => pl.clientId === currentTenantId);
          const priceLists = rawLists.map(migratePriceList);
          const activeListId = priceLists.some((pl) => pl.id === raw.activeListId)
            ? raw.activeListId
            : (priceLists[0]?.id ?? null);
          const next = { activeListId, priceLists };
          // 发生过名称 → ID 迁移时立即落盘，刷新后绑定保持
          if (priceLists.some((pl, i) => pl !== rawLists[i])) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        }
      }
    } catch {
      // 忽略损坏的本地缓存，回退至初始演示数据
    }
    const list = makeInitialPriceLists();
    return { activeListId: list[0].id, priceLists: list };
  }

  let db: PriceTableDB = loadDB();
  let route: RouteState = { view: 'lists' };
  let currentGroup = '医院拜访';
  let searchQuery = '';
  const collapsedDomains = new Set<string>();
  let activeService: ServiceDef | null = null;
  let modalSubmit: (() => void) | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let listFilter = { scope: '', keyword: '', dateFrom: '', dateTo: '' };
  let suspendedDialog: { submit: (() => void) | null; afterRestore?: () => void } | null = null;

  const allPriceLists = () => db.priceLists ?? [];
  const findPriceList = (id?: string | null) => allPriceLists().find((pl) => pl.id === id) ?? null;
  const activePriceList = () => findPriceList(db.activeListId) || allPriceLists()[0] || null;
  const profile = () => activePriceList()!;
  const clientServices = () => initialServices.concat(profile().customServices ?? []);
  const currentBands = (): GeoBand[] => profile().bands[profile().mode];
  const findBand = (id: string) => currentBands().find((b) => b.id === id);
  const rulesOf = (serviceId: string) => normalizeServiceRules(profile().rules[serviceId]);

  function pricingModeOf(serviceId: string): PricingMode {
    const saved = profile().serviceModes?.[serviceId];
    if (saved === 'uniform' || saved === 'conditional') return saved;
    const { specific } = splitRules(rulesOf(serviceId));
    return specific.length > 0 ? 'conditional' : 'uniform';
  }

  function showNotice(msg: string, type: 'ok' | 'warn' = 'ok') {
    noticeEl.className = 'notice' + (type === 'warn' ? ' warn' : '');
    noticeEl.textContent = msg;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      noticeEl.textContent = '';
    }, 2800);
  }

  function saveDB(next: PriceTableDB, mutated = true): boolean {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      db = next;
      if (mutated) options.onConfigMutated?.();
      return true;
    } catch {
      showNotice('保存失败：浏览器本地存储受限', 'warn');
      return false;
    }
  }

  function updateProfile(delta: Partial<PriceListProfile>): boolean {
    const cur = activePriceList();
    if (!cur) return false;
    const nextLists = allPriceLists().map((pl) =>
      pl.id === cur.id ? { ...pl, ...delta, updatedAt: nowStr() } : pl,
    );
    return saveDB({ ...db, priceLists: nextLists });
  }

  function setServiceRules(serviceId: string, nextRules: PriceRule[]): boolean {
    return updateProfile({ rules: { ...profile().rules, [serviceId]: nextRules } });
  }

  function setPricingMode(serviceId: string, mode: PricingMode, nextRules: PriceRule[] | null = null): boolean {
    const nextModes: Record<string, PricingMode> = { ...(profile().serviceModes ?? {}), [serviceId]: mode };
    const delta: Partial<PriceListProfile> = { serviceModes: nextModes };
    if (nextRules) delta.rules = { ...profile().rules, [serviceId]: nextRules };
    return updateProfile(delta);
  }

  function setActivePriceList(id?: string | null) {
    if (id && findPriceList(id) && db.activeListId !== id) {
      saveDB({ ...db, activeListId: id }, false);
    }
  }

  function navigate(next: RouteState) {
    suspendedDialog = null;
    hideProductsPopover();
    if (dialog.open) dialog.close();
    if (fxDialog.open) fxDialog.close();
    route = next;
    render();
  }

  /** 品种 ID → 已占用它的专用价目表名（同商品名的不同品种 ID 不同，互不占用） */
  function occupiedProductNames(): Map<string, string> {
    return occupiedProductIds(allPriceLists());
  }

  /** 某价目表当前适用的品种（专用 = 显式绑定的稳定 ID；通用 = 未被占用的全部品种） */
  function coveredProductsOf(pl: PriceListProfile | null): PriceProduct[] {
    if (!pl) return [];
    return coveredProductIds(pl, PRODUCTS, allPriceLists())
      .map(productOf)
      .filter((p): p is PriceProduct => !!p);
  }

  /** 专属价目表绑定、但品种档案里已找不到的 ID：保留绑定并如实标注 */
  function missingProductIdsOf(pl: PriceListProfile | null): string[] {
    return pl?.scope === 'products' ? (pl.products ?? []).filter((id) => !productOf(id)) : [];
  }

  /** 待核对的旧名称绑定（按名称保存且无法唯一对应） */
  const legacyProductsOf = (pl: PriceListProfile | null): string[] => pl?.legacyProducts ?? [];

  /** 适用品种的文字清单：品种显示名 +（如有）档案缺失 / 待核对说明 */
  function productNamesOf(pl: PriceListProfile | null): string[] {
    return [
      ...coveredProductsOf(pl).map((p) => p.displayName),
      ...missingProductIdsOf(pl).map(productLabel),
      ...legacyProductsOf(pl).map((name) => `${name}（待核对）`),
    ];
  }

  /** 适用品种悬浮浮层的完整明细：通用名 规格（批准文号），与品种授权 VarietyNames 同口径 */
  function productHoverLinesOf(pl: PriceListProfile | null): string[] {
    return [
      ...coveredProductsOf(pl).map((p) => p.hoverName),
      ...missingProductIdsOf(pl).map(productLabel),
      ...legacyProductsOf(pl).map((name) => `${name}（待核对）`),
    ];
  }

  /** 详情里的规格说明：已确认归属同一品种的多个规格 / 包装共用本价目表 */
  function specNoteHTML(pl: PriceListProfile): string {
    if (pl.scope !== 'products') return '';
    const notes = coveredProductsOf(pl).map((p) => `${esc(p.displayName)}：${esc(specNoteOf(p))}`);
    return notes.length ? `<p class="pl-copy-source">适用品种不分规格，以下规格均按本价目表执行 —— ${notes.join('；')}</p>` : '';
  }

  function totalRuleCountOf(pl: PriceListProfile): number {
    return Object.values(pl.rules ?? {}).reduce((sum, arr) => sum + (arr?.length ?? 0), 0);
  }

  /* ==================== 弹窗框架 ==================== */
  function openDialog(
    title: string,
    bodyHTML: string,
    submitText: string,
    onSubmit: () => void,
    sizeClass = '',
  ) {
    suspendedDialog = null;
    modalSubmit = onSubmit;
    const body = byId('pt-v2-dialog-body')!;
    body.oninput = null;
    dialog.className = sizeClass;
    byId('pt-v2-dialog-title')!.textContent = title;
    body.innerHTML = bodyHTML;
    byId('pt-v2-submit-btn')!.textContent = submitText;
    if (!dialog.open) dialog.showModal();
  }

  function showFormError(msg: string) {
    const body = byId('pt-v2-dialog-body')!;
    let el = byId('pt-v2-form-error');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pt-v2-form-error';
      el.className = 'form-error';
      body.append(el);
    }
    el.textContent = msg;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function clearFormError() {
    byId('pt-v2-form-error')?.remove();
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    if (modalSubmit) modalSubmit();
  };

  dialog.addEventListener('close', () => {
    if (!suspendedDialog) modalSubmit = null;
  });

  dialog.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
    btn.onclick = () => {
      suspendedDialog = null;
      dialog.close();
    };
  });

  fxDialog.addEventListener('close', () => {
    if (suspendedDialog) {
      const prev = suspendedDialog;
      suspendedDialog = null;
      modalSubmit = prev.submit;
      if (!dialog.open) dialog.showModal();
      if (prev.afterRestore) prev.afterRestore();
    }
  });

  /* ==================== 视图渲染 ==================== */
  function scopeTagHTML(pl: PriceListProfile) {
    return pl.scope === 'general'
      ? '<span class="tag green">通用价目表</span>'
      : '<span class="tag blue">品种价目表</span>';
  }

  /** 品种标签：「通用名 规格」；悬停可见批准文号；超出 maxShow 的 +N 悬停弹出完整品种清单浮层 */
  function productChipsHTML(pl: PriceListProfile, maxShow: number, auto: boolean): string {
    const products = coveredProductsOf(pl);
    const names = productNamesOf(pl);
    const hoverNames = productHoverLinesOf(pl);
    const chips = names
      .slice(0, maxShow)
      .map(
        (name, i) =>
          `<span class="prod-tag${auto ? ' auto' : ''}${i >= products.length ? ' legacy' : ''}" title="${esc(hoverNames[i] ?? name)}">${esc(name)}</span>`,
      )
      .join('');
    const more =
      names.length > maxShow
        ? `<span class="tag gray prod-tag-more" tabindex="0" data-pl-products-hover="${esc(pl.id)}" aria-label="查看全部 ${names.length} 个适用品种">+${names.length - maxShow}</span>`
        : '';
    return `<div class="prod-tags">${chips}${more}</div>`;
  }

  function renderProductsTags(pl: PriceListProfile, maxShow = 3) {
    if (pl.scope === 'general') {
      return `<div class="prod-tags">
        <span class="secondary">未单独配置品种：</span>
        ${productNamesOf(pl).length ? productChipsHTML(pl, maxShow, true) : '<span class="muted-dash">当前均已由品种价目表覆盖</span>'}
      </div>`;
    }
    return productNamesOf(pl).length ? productChipsHTML(pl, maxShow, false) : '<span class="muted-dash">尚未绑定品种</span>';
  }

  function renderPriceLists() {
    activeService = null;
    const kw = listFilter.keyword.trim();
    const filtered = allPriceLists().filter((pl) => {
      if (listFilter.scope && pl.scope !== listFilter.scope) return false;
      if (kw) {
        // 关键词同时匹配通用名、商品名、显示名、规格与批准文号
        const hitName = pl.name.includes(kw);
        const hitProd =
          coveredProductsOf(pl).some((p) => matchPriceProduct(p, kw)) ||
          legacyProductsOf(pl).some((name) => name.includes(kw));
        if (!hitName && !hitProd) return false;
      }
      const day = (pl.updatedAt || '').slice(0, 10);
      if (listFilter.dateFrom && day && day < listFilter.dateFrom) return false;
      if (listFilter.dateTo && day && day > listFilter.dateTo) return false;
      return true;
    });

    const rowsHTML = filtered
      .map((pl) => {
        const products = productNamesOf(pl);
        const general = pl.scope === 'general';
        const used = pl.inUseTasks > 0;
        return `<tr>
        <th scope="row">${esc(pl.name)}</th>
        <td data-label="类型"><span class="pl-kind ${general ? 'general' : ''}">${general ? '通用' : '品种专用'}</span></td>
        <td data-label="适用品种" class="pl-products">${
          products.length
            ? `<div class="pl-products-trigger" tabindex="0" data-pl-products-hover="${esc(pl.id)}"><span class="pl-products-text">${esc(
                products.length > 2 ? products.slice(0, 2).join('、') : products.join('、'),
              )}</span>${products.length > 2 ? `<span class="pl-products-more">等 ${products.length} 个</span>` : ''}</div>`
            : '<span class="secondary">暂无适用品种</span>'
        }</td>
        <td data-label="已配置任务项">${Object.values(pl.rules ?? {}).filter((rules) => rules?.length).length}</td>
        <td data-label="引用数">${Number(pl.inUseTasks) || 0}</td>
        <td><time>${esc(pl.updatedAt || '—')}</time></td>
        <td class="col-op"><div class="pl-row-actions">
          <button type="button" class="link" data-open-pl="${esc(pl.id)}">维护价目</button>
          <details class="pl-more" name="pl-disclosures">
            <summary aria-label="${esc(pl.name)}的更多操作" title="更多操作">···</summary>
            <div class="pl-popup pl-row-menu">
              <button type="button" data-copy-pl="${esc(pl.id)}">复制价目表</button>
              <button type="button" class="danger" data-del-pl="${esc(pl.id)}" ${used ? 'disabled title="引用解除后可删除"' : ''}>删除价目表</button>
            </div>
          </details>
        </div></td>
      </tr>`;
      })
      .join('');

    const scopes: Array<[string, string]> = [
      ['', '全部价目表'],
      ['general', '通用'],
      ['products', '品种专用'],
    ];

    mainEl.innerHTML = `
      <div class="pl-page">
        <header class="pl-heading">
          <h1>价目表配置</h1>
          <button type="button" class="primary" id="newPriceListBtn"><span aria-hidden="true">＋</span>新建价目表</button>
        </header>
        <section class="pl-workspace" aria-label="价目表列表">
          <div class="pl-section-head">
            <div class="pl-tabs" role="group" aria-label="价目表类型">
              ${scopes.map(([key, label]) => `<button type="button" data-list-scope="${key}" aria-pressed="${listFilter.scope === key}">${label}</button>`).join('')}
            </div>
            <details class="pl-help" name="pl-disclosures"><summary>品种匹配说明</summary>
              <p class="pl-popup">品种优先使用专用价目表。其余品种自动使用通用价目表。列表展示每套价目表当前适用的品种。</p>
            </details>
          </div>
          <form id="plFilterForm" class="pl-filters" aria-label="筛选价目表">
            <input type="search" id="fKeyword" aria-label="价目表或品种名称" placeholder="搜索价目表或品种名称" value="${esc(listFilter.keyword)}">
            <div class="pl-period"><span>更新时间</span>
              <input type="date" id="fDateFrom" aria-label="更新时间起" value="${esc(listFilter.dateFrom)}">
              <span aria-hidden="true">–</span>
              <input type="date" id="fDateTo" aria-label="更新时间止" value="${esc(listFilter.dateTo)}">
            </div>
            <button type="submit" class="soft">查询</button>
            <button type="button" class="ghost" id="fReset">重置</button>
          </form>
          <table class="pl-grid" aria-label="价目表">
            <thead><tr><th scope="col">价目表名称</th><th scope="col">类型</th><th scope="col">适用品种</th><th scope="col" title="已配置至少一条计价规则的任务项数">已配置任务项</th><th scope="col" title="引用本表的未结算任务或进行中发包计划数">引用数</th><th scope="col">更新时间</th><th scope="col" class="col-op">操作</th></tr></thead>
            <tbody>${
              rowsHTML ||
              `<tr><td colspan="7" class="pl-empty"><div class="empty-state"><strong>${allPriceLists().length ? '未找到符合条件的价目表' : '尚无价目表'}</strong>
              ${allPriceLists().length ? '<button type="button" id="emptyReset">清除筛选</button>' : '<button type="button" class="primary" id="emptyNewPlBtn">新建价目表</button>'}
            </div></td></tr>`
            }</tbody>
          </table>
          <footer class="pl-footer"><span>共 ${filtered.length} 套价目表</span><button type="button" class="ghost" id="resetDemo">重置演示数据</button></footer>
        </section>
      </div>`;

    mainEl.querySelectorAll<HTMLButtonElement>('[data-list-scope]').forEach((button) => {
      button.onclick = () => {
        listFilter.scope = button.dataset.listScope ?? '';
        byId<HTMLFormElement>('plFilterForm')?.requestSubmit();
        mainEl.querySelector<HTMLButtonElement>('[data-list-scope][aria-pressed="true"]')?.focus();
      };
    });
    const emptyReset = byId<HTMLButtonElement>('emptyReset');
    if (emptyReset) emptyReset.onclick = () => byId<HTMLButtonElement>('fReset')?.click();
    const filterForm = byId<HTMLFormElement>('plFilterForm');
    if (filterForm) {
      filterForm.onsubmit = (e) => {
        e.preventDefault();
        listFilter = {
          scope: listFilter.scope,
          keyword: byId<HTMLInputElement>('fKeyword')?.value ?? '',
          dateFrom: byId<HTMLInputElement>('fDateFrom')?.value ?? '',
          dateTo: byId<HTMLInputElement>('fDateTo')?.value ?? '',
        };
        renderPriceLists();
      };
    }
    const fReset = byId<HTMLButtonElement>('fReset');
    if (fReset) {
      fReset.onclick = () => {
        listFilter = { scope: '', keyword: '', dateFrom: '', dateTo: '' };
        renderPriceLists();
      };
    }
  }

  function openPriceListModal(targetId: string | null = null) {
    openPriceListCreateModal(
      {
        dialog,
        byId,
        esc,
        products: PRODUCTS,
        allPriceLists,
        findPriceList,
        occupiedProductNames,
        productOf,
        productLabel,
        openDialog,
        showFormError,
        clearFormError,
        onCancelClose: () => {
          suspendedDialog = null;
        },
        buildBaseData: (initFrom, source) => {
          if (initFrom === '__blank__') {
            const defMode: SchemeMode = 'tier';
            const emptyBands: Record<SchemeMode, GeoBand[]> = {
              tier: makeBands(initialCities),
              region: makeBands(initialRegions),
              city: makeBands(Object.fromEntries(cityNames.map((c) => [c, c]))),
            };
            return { mode: defMode, bands: emptyBands, rules: {}, customServices: [], standards: {} };
          }
          if (initFrom === '__std__') {
            const def = makeDefaultClient('tier');
            return { ...def, customServices: [], standards: {} };
          }
          const tpl = (findPriceList(initFrom) || source)!;
          return {
            mode: tpl.mode,
            bands: structuredClone(tpl.bands),
            rules: structuredClone(tpl.rules),
            customServices: structuredClone(tpl.customServices ?? []),
            standards: structuredClone(tpl.standards ?? {}),
          };
        },
        createAndSave: ({ name, scope, products, baseData }, { isCopy, goEditAfterSave }) => {
          const created: PriceListProfile = {
            id: 'pl_' + genId().slice(0, 8),
            clientId: currentTenantId,
            name,
            scope,
            // 保存品种稳定 ID，不存显示名
            products,
            updatedAt: nowStr(),
            inUseTasks: 0,
            ...baseData,
          };
          const nextLists = [created, ...allPriceLists()];
          if (!saveDB({ ...db, activeListId: created.id, priceLists: nextLists })) return false;
          if (goEditAfterSave) {
            navigate({ view: 'catalog', plId: created.id, group: '医院拜访' });
            showNotice((isCopy ? '已复制并打开' : '已创建并打开') + '「' + name + '」');
          } else {
            render();
            showNotice((isCopy ? '已复制价目表' : '已创建价目表') + '「' + name + '」');
          }
          return true;
        },
      },
      targetId,
    );
  }

  function openDeletePriceList(id: string) {
    const pl = findPriceList(id);
    if (!pl) return;

    if (pl.inUseTasks > 0) {
      openDialog(
        '无法删除价目表',
        `
        <div class="warn-box">
          <strong>「${esc(pl.name)}」当前正在使用中，禁止直接删除</strong>
          <div>该价目表正被 <strong>${pl.inUseTasks} 笔未结算任务 / 进行中的发包计划</strong> 引用。直接删除会导致在途任务无法结算或对账失真。</div>
          <div class="secondary" style="margin-top:4px">处理建议：请等待相关任务完成结算，或将进行中的发包计划切换至其他价目表后，再执行删除操作。</div>
        </div>`,
        '我知道了',
        () => dialog.close(),
        'narrow',
      );
      const cancelBtn = dialog.querySelector<HTMLElement>('.dlg-foot [data-close]');
      if (cancelBtn) cancelBtn.hidden = true;
      const restoreCancel = () => {
        if (cancelBtn) cancelBtn.hidden = false;
        dialog.removeEventListener('close', restoreCancel);
      };
      dialog.addEventListener('close', restoreCancel);
      return;
    }

    const ruleTotal = totalRuleCountOf(pl);
    const prodLabel = pl.scope === 'general' ? '失去兜底覆盖的品种' : '将失去绑定的品种';

    openDialog(
      '确认删除价目表',
      `
      <div class="danger-box">
        <div class="danger-title">删除后不可恢复，请核对以下影响范围</div>
        <dl class="danger-kv">
          <dt>价目表名称</dt><dd>${esc(pl.name)}</dd>
          <dt>价目表类型</dt><dd>${pl.scope === 'general' ? '通用价目表' : '品种价目表'}</dd>
          <dt>${prodLabel}</dt>
          <dd>${
            productNamesOf(pl).length
              ? productChipsHTML(pl, Number.MAX_SAFE_INTEGER, false)
              : '<span class="secondary">无受影响品种</span>'
          }</dd>
          <dt>将清除的规则</dt><dd><strong class="mono">${ruleTotal}</strong> 条计价规则及对应地域档位配置</dd>
        </dl>
      </div>`,
      '确认删除',
      () => {
        const nextLists = allPriceLists().filter((item) => item.id !== pl.id);
        const nextActive = db.activeListId === pl.id ? (nextLists[0]?.id ?? null) : db.activeListId;
        if (saveDB({ ...db, activeListId: nextActive, priceLists: nextLists })) {
          dialog.close();
          render();
          showNotice('已删除价目表「' + pl.name + '」');
        }
      },
      'narrow',
    );
    const submitBtn = byId<HTMLButtonElement>('pt-v2-submit-btn')!;
    submitBtn.className = 'danger-btn';
    const restoreBtn = () => {
      submitBtn.className = 'primary';
      dialog.removeEventListener('close', restoreBtn);
    };
    dialog.addEventListener('close', restoreBtn);
  }

  function renderTree() {
    let matchedCount = 0;
    const q = searchQuery.trim();
    const totalCount = domains.reduce((sum, d) => sum + d.categories.length, 0);
    const treeEl = byId('tree');
    if (!treeEl) return;

    treeEl.innerHTML =
      domains
        .map((d) => {
          const list = d.categories.filter((cat) => cat.includes(q) || d.name.includes(q));
          matchedCount += list.length;
          if (!list.length) return '';
          const open = !!q || !collapsedDomains.has(d.name);
          return (
            `<button type="button" class="group-btn" data-domain="${esc(d.name)}" aria-expanded="${open}">
              <span class="caret">${open ? '▾' : '▸'}</span>${esc(d.name)}<small>${list.length}</small>
            </button>` +
            (open
              ? list
                  .map((cat) => {
                    const svcs = clientServices().filter((s) => s.group === cat);
                    const hasFx = svcs.some((s) =>
                      rulesOf(s.id).some((r) => r.pub?.mode === 'formula' || r.priv?.mode === 'formula'),
                    );
                    return `<button type="button" class="category-btn" data-group="${esc(cat)}" aria-current="${cat === currentGroup}">
                      <span>${esc(cat)}</span>
                      ${hasFx ? '<span class="cat-dot fx">ƒx</span>' : `<span class="cat-dot">${svcs.length}</span>`}
                    </button>`;
                  })
                  .join('')
              : '')
          );
        })
        .join('') || '<p class="empty">没有匹配的业务大类</p>';

    const matchesEl = byId('matches');
    if (matchesEl) matchesEl.textContent = `匹配 ${matchedCount} / ${totalCount} 类`;
  }

  function standardFor(group: string): { service: ServiceDef; rule: PriceRule } | null {
    const ref = profile().standards?.[group];
    if (!ref) return null;
    const service = clientServices().find((s) => s.id === ref.serviceId && s.group === group);
    const rule = service && rulesOf(service.id).find((r) => r.id === ref.ruleId);
    return service && rule ? { service, rule } : null;
  }

  function setStandard(service: ServiceDef, rule: PriceRule | null) {
    const standards = { ...(profile().standards ?? {}) };
    if (rule) standards[service.group] = { serviceId: service.id, ruleId: rule.id };
    else delete standards[service.group];
    if (updateProfile({ standards })) {
      render();
      showNotice(rule ? profile().name + ' · ' + service.group + '发包标准价已更新' : '已取消该大类的发包标准价');
    }
  }

  function amountHTML(v: number | string) {
    return (
      '<span class="amount"><span class="cur">¥</span>' +
      Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) +
      '</span>'
    );
  }

  function renderAmountCell(cfg: PayConfig | undefined, serviceId: string, ruleIdx: number, side: 'pub' | 'priv') {
    if (!cfg || cfg.mode === 'none') return '<span class="na">不涉及</span>';
    if (cfg.mode === 'fixed') return amountHTML(cfg.value);
    return (
      '<button type="button" class="fx-trigger" data-quick-fx="' +
      ruleIdx +
      '" data-for="' +
      serviceId +
      '" data-side="' +
      side +
      '" aria-label="查看' +
      (side === 'pub' ? '对公' : '对私') +
      '公式"><span class="fx-badge">ƒx</span>按公式计算</button>'
    );
  }

  function renderCatalog() {
    activeService = null;
    const pl = activePriceList();
    if (!pl) {
      renderPriceLists();
      return;
    }
    const items = clientServices().filter((s) => s.group === currentGroup);
    const reference = standardFor(currentGroup);
    const bands = currentBands();

    const rowsHTML = items
      .map((s) => {
        const list = rulesOf(s.id);
        const { specific, fallback } = splitRules(list);
        const pMode = pricingModeOf(s.id);
        const isStd = reference?.service.id === s.id;
        const first = isStd ? reference!.rule : pMode === 'conditional' && specific[0] ? specific[0] : fallback;
        const firstIdx = list.findIndex((r) => r.id === first.id);
        const fbConfigured = hasConfiguredPrice(fallback);
        const metaDesc =
          pMode === 'uniform'
            ? fbConfigured
              ? '统一计价'
              : '统一计价 · 待配置'
            : `按条件计价（${specific.length} 条 + 默认兜底${fbConfigured ? '' : '待配'}）`;

        return `<tr class="${isStd ? 'standard' : ''}">
          <th scope="row" style="font-weight:400">
            <div class="svc-name">${esc(s.name)}${isStd ? '<span class="tag solid" title="本价目表发任务时采用此价格">发包标准价</span>' : ''}</div>
            <div class="svc-meta"><span>按${esc(s.unit)}计价</span><span>${esc(metaDesc)}</span></div>
          </th>
          <td>${
            isFallbackRule(first)
              ? pMode === 'conditional'
                ? '<span class="tag gray">未命中条件 · 默认兜底</span>'
                : '<span class="tag gray">统一计价（全部适用）</span>'
              : renderConditionsHTML(first.filters, bands)
          }</td>
          <td class="number">${isFallbackRule(first) && !fbConfigured ? '<span class="fb-unconfigured">待配置</span>' : renderAmountCell(first.pub, s.id, firstIdx, 'pub')}</td>
          <td class="number">${isFallbackRule(first) && !fbConfigured ? '<span class="na">—</span>' : renderAmountCell(first.priv, s.id, firstIdx, 'priv')}</td>
          <td class="col-op"><button type="button" class="sm" data-service="${s.id}">维护价格<span aria-hidden="true">›</span></button></td>
        </tr>`;
      })
      .join('');

    mainEl.innerHTML = `
      <header class="card topbar">
        <div>
          <nav class="crumb">
            <a href="javascript:void(0)" data-nav-lists>价目表配置</a><span>/</span>
            <span>编辑价目</span>
          </nav>
          <div class="inline" style="gap:8px">
            <h1>${esc(pl.name)}</h1>
            ${scopeTagHTML(pl)}
            ${renderProductsTags(pl, 4)}
          </div>
          ${specNoteHTML(pl)}
        </div>
        <div class="context-bar">
          <button type="button" id="goBands">地域档位模板</button>
          <button type="button" data-back-lists>返回价目表配置</button>
        </div>
      </header>
      <div class="catalog">
        <aside class="side card">
          <div class="searchBox">
            <input type="search" id="groupSearch" aria-label="搜索业务大类" placeholder="搜索业务大类" value="${esc(searchQuery)}">
            <small id="matches"></small>
          </div>
          <nav id="tree" data-role="tree" aria-label="业务大类"></nav>
        </aside>
        <section class="card" style="overflow:hidden">
          <div class="toolbar">
            <div>
              <div class="secondary" style="font-size:var(--fs-xs)">业务大类 · ${esc(pl.name)}</div>
              <div class="inline" style="gap:8px">
                <h2>${esc(currentGroup)}</h2>
                <span class="tag gray">${items.length} 个业务项目</span>
              </div>
            </div>
            <div class="actions">
              <button type="button" class="primary" id="newServiceBtn">＋ 新建业务项目</button>
            </div>
          </div>
          <div class="demo-strip">
            <span>触发场景直达：</span>
            <button type="button" class="demo-pill" data-jump="freeClinic">义诊（统一计价 · 双公式）</button>
            <button type="button" class="demo-pill" data-jump="meeting">科室会议（按条件 · 兜底超员公式）</button>
            <button type="button" class="demo-pill" data-jump="academyMeeting">院内学术会（按条件 · 兜底公式）</button>
            <button type="button" class="demo-pill" data-jump="academic">学术拜访（按条件 · 8级全覆盖+异常兜底）</button>
            <button type="button" class="demo-pill" data-jump="hospitalSurvey">医院信息调研（多选「属于」）</button>
            <button type="button" class="demo-pill" data-jump="commerce">商业拜访（拜访类别条件）</button>
            <button type="button" class="demo-pill" data-jump="pharmacy">药房拜访（职务条件）</button>
            <button type="button" class="demo-pill" data-jump="productAccess">品种准入（机构+等级组合）</button>
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th style="width:30%">业务项目</th>
                  <th>代表适用条件</th>
                  <th class="number" style="width:14%">对公价格</th>
                  <th class="number" style="width:14%">对私价格</th>
                  <th class="col-op">操作</th>
                </tr>
              </thead>
              <tbody>${rowsHTML}</tbody>
            </table>
          </div>
        </section>
      </div>`;

    renderTree();
    const gs = byId<HTMLInputElement>('groupSearch');
    if (gs) {
      gs.oninput = (e) => {
        searchQuery = (e.target as HTMLInputElement).value;
        renderTree();
      };
    }
  }

  function openNewService() {
    const group = currentGroup;
    const pl = activePriceList()!;
    const template = initialServices.find((service) => service.group === group)!;
    openDialog(
      '新建业务项目',
      `
      <div class="target-banner">
        <span class="kv">价目表：<strong>${esc(pl.name)}</strong></span>
        <span class="kv">所属大类：<strong>${esc(group)}</strong></span>
      </div>
      <div class="fields-grid">
        <label class="field" for="serviceName">
          <span>项目名称<span class="req">*</span></span>
          <input id="serviceName" name="serviceName" autofocus placeholder="请输入自定义项目名称" aria-describedby="serviceNameErr">
          <span class="field-msg error" id="serviceNameErr" hidden></span>
        </label>
        <label class="field" for="serviceUnit">
          <span>计量单位</span>
          <select id="serviceUnit" name="serviceUnit">
            ${[...new Set(initialServices.map((service) => service.unit))]
              .map((unit) => `<option ${unit === template.unit ? 'selected' : ''}>${esc(unit)}</option>`)
              .join('')}
          </select>
        </label>
      </div>`,
      '创建项目',
      () => {
        const input = byId<HTMLInputElement>('serviceName')!;
        const errEl = byId<HTMLElement>('serviceNameErr')!;
        const name = input.value.trim();
        const showNameErr = (msg: string) => {
          input.setAttribute('aria-invalid', 'true');
          errEl.textContent = msg;
          errEl.hidden = false;
          input.focus();
        };
        if (!name) return showNameErr('请输入项目名称后再提交。');
        if (clientServices().some((service) => service.group === group && service.name === name)) {
          return showNameErr('当前大类下已有同名项目，请修改为其他名称。');
        }
        const service: ServiceDef = {
          id: genId(),
          group,
          name,
          unit: byId<HTMLSelectElement>('serviceUnit')!.value,
          bizType: template.bizType,
        };
        const initFallback = makeFallbackRule();
        if (
          !updateProfile({
            customServices: [...(profile().customServices ?? []), service],
            rules: { ...profile().rules, [service.id]: [initFallback] },
          })
        ) {
          showFormError('保存失败，请检查浏览器本地存储后重试。');
          return;
        }
        dialog.close();
        renderCatalog();
        root.querySelector<HTMLElement>(`[data-service="${service.id}"]`)?.focus();
        showNotice('已创建业务项目「' + name + '」');
      },
      'narrow',
    );
    const sn = byId<HTMLInputElement>('serviceName');
    if (sn) {
      sn.oninput = (e) => {
        (e.target as HTMLInputElement).removeAttribute('aria-invalid');
        const errEl = byId('serviceNameErr');
        if (errEl) {
          errEl.hidden = true;
          errEl.textContent = '';
        }
      };
    }
  }

  function renderDetail() {
    const s = activeService!;
    const pl = activePriceList()!;
    const list = rulesOf(s.id);
    const { specific, fallback } = splitRules(list);
    const fallbackIdx = list.length - 1;
    const pMode = pricingModeOf(s.id);
    const isUniform = pMode === 'uniform';
    const prof = bizFieldProfile[s.bizType];
    const filterNames = prof.filters.map((fid) => fieldCatalog[fid].name).join('、');
    const bands = currentBands();
    const fullCoverage = checkSingleEnumFullCoverage(specific, bands);
    const fbConfigured = hasConfiguredPrice(fallback);

    const reference = standardFor(s.group);
    const fbIsStd = reference?.rule.id === fallback.id;

    const rowsHTML = specific
      .map((r, idx) => {
        const isStd = reference?.rule.id === r.id;
        return `
      <tr class="${isStd ? 'standard' : ''}">
        <th scope="row" style="font-weight:400">
          ${renderConditionsHTML(r.filters, bands)}
          <div class="standard-action" style="margin-top:6px;display:flex;align-items:center;gap:8px">
            ${
              isStd
                ? '<span class="tag solid">✓ 发包标准价</span><button type="button" class="link" data-unset-standard>取消选用</button>'
                : '<button type="button" class="link" data-standard="' + r.id + '">设为发包标准价</button>'
            }
          </div>
        </th>
        <td class="number">${renderAmountCell(r.pub, s.id, idx, 'pub')}</td>
        <td class="number">${renderAmountCell(r.priv, s.id, idx, 'priv')}</td>
        <td class="col-op">
          <div class="actions" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
            <button type="button" class="link" data-rule-act="edit" data-idx="${idx}">编辑</button>
            <button type="button" class="link" data-rule-act="copy" data-idx="${idx}">复制</button>
            <button type="button" class="link danger" data-rule-act="del" data-idx="${idx}">删除</button>
          </div>
        </td>
      </tr>`;
      })
      .join('');

    const uniformViewHTML = `
      <div class="uniform-panel">
        <div class="uniform-head">
          <div class="inline" style="gap:8px">
            <strong>统一计价标准</strong>
            <span class="tag green">全部适用 · 100% 全集覆盖</span>
          </div>
          <div class="actions">
            <button type="button" class="primary sm" id="editFallbackBtn">${fbConfigured ? '编辑统一价格' : '配置统一价格'}</button>
          </div>
        </div>
        ${
          !fbConfigured
            ? `
          <div class="specific-empty" style="padding:24px 16px">
            <span>当前尚未设置统一价格，点击右上角「配置统一价格」填入固定金额或 ƒx 公式即可生效。</span>
          </div>
        `
            : `
          <div class="uniform-body">
            <div class="uniform-card">
              <span class="uniform-card-lbl">对公金额（按${esc(s.unit)}）</span>
              <div class="uniform-card-val">${renderAmountCell(fallback.pub, s.id, fallbackIdx, 'pub')}</div>
            </div>
            <div class="uniform-card">
              <span class="uniform-card-lbl">对私金额（按${esc(s.unit)}）</span>
              <div class="uniform-card-val">${renderAmountCell(fallback.priv, s.id, fallbackIdx, 'priv')}</div>
            </div>
          </div>
        `
        }
        <div class="uniform-foot">
          <span>不区分任何条件，所有「${esc(s.name)}」业务单均按此标准直接计价。</span>
          <div class="inline" style="gap:8px">
            ${
              fbIsStd
                ? '<span class="tag solid">✓ 发包标准价</span><button type="button" class="link" data-unset-standard>取消选用</button>'
                : !fbConfigured
                  ? '<button type="button" class="link" disabled>配置价格后可设为发包标准价</button>'
                  : '<button type="button" class="link" data-standard="' + fallback.id + '">设为发包标准价</button>'
            }
          </div>
        </div>
      </div>`;

    const conditionalViewHTML = `
      <div class="rule-hint-bar">
        <span>匹配逻辑：优先命中上方特定条件规则（自动防重叠）；未命中时自动按底部<strong>「默认兜底价」</strong>结算，保障 100% 覆盖全集。</span>
        <span class="field-list">可用条件字段：<strong>${esc(filterNames)}</strong></span>
      </div>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>适用条件（生效范围）</th>
              <th class="number" style="width:18%">对公金额</th>
              <th class="number" style="width:18%">对私金额</th>
              <th class="col-op">操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              rowsHTML ||
              `<tr><td colspan="4"><div class="specific-empty">
              <span>尚未添加特定条件规则；点击右上角「＋ 新增条件规则」按医院等级、地域或人数细分定价。</span>
              <button type="button" class="soft sm" data-empty-add>＋ 新增条件规则</button>
            </div></td></tr>`
            }
          </tbody>
          <tfoot>
            <tr class="fallback-row ${fbIsStd ? 'standard' : ''}">
              <th scope="row" style="font-weight:400">
                <div class="fb-cell">
                  <div class="fb-head">
                    <span class="tag green">默认兜底价</span>
                    <span class="fb-title">未命中以上条件时生效</span>
                  </div>
                  ${
                    fullCoverage
                      ? `<div class="coverage-note">✓ 已覆盖全部 ${fullCoverage.count} 项「${esc(fullCoverage.fieldName)}」，此兜底仅在新增选项或字段缺失时生效</div>`
                      : '<div class="fb-sub">系统必留兜底项（不可删除），保障任意业务单均可正常计价。</div>'
                  }
                  <div class="standard-action" style="margin-top:2px;display:flex;align-items:center;gap:8px">
                    ${
                      fbIsStd
                        ? '<span class="tag solid">✓ 发包标准价</span><button type="button" class="link" data-unset-standard>取消选用</button>'
                        : !fbConfigured
                          ? '<button type="button" class="link" disabled>配置兜底价后可设为发包标准价</button>'
                          : '<button type="button" class="link" data-standard="' + fallback.id + '">设为发包标准价</button>'
                    }
                  </div>
                </div>
              </th>
              <td class="number">${fbConfigured ? renderAmountCell(fallback.pub, s.id, fallbackIdx, 'pub') : '<span class="fb-unconfigured">待配置</span>'}</td>
              <td class="number">${fbConfigured ? renderAmountCell(fallback.priv, s.id, fallbackIdx, 'priv') : '<span class="na">—</span>'}</td>
              <td class="col-op">
                <div class="actions" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
                  <button type="button" class="link" id="editFallbackBtn">${fbConfigured ? '编辑' : '去配置'}</button>
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>`;

    mainEl.innerHTML = `
      <header class="card topbar">
        <div>
          <nav class="crumb">
            <a href="javascript:void(0)" data-nav-lists>价目表配置</a><span>/</span>
            <a href="javascript:void(0)" data-nav-group="${esc(currentGroup)}">${esc(pl.name)}</a><span>/</span>
            <a href="javascript:void(0)" data-nav-group="${esc(currentGroup)}">${esc(currentGroup)}</a><span>/</span>
            <span>维护价格</span>
          </nav>
          <div class="inline" style="gap:8px">
            <h1>${esc(s.name)}</h1>
            <span class="tag gray">按${esc(s.unit)}计价</span>
            <span class="tag info">前置定模式 · 全集闭环</span>
            <span class="secondary">${esc(pl.name)}</span>
          </div>
        </div>
        <div class="context-bar">
          <button type="button" id="goBands">地域档位模板</button>
          <button type="button" data-back>返回价目表</button>
        </div>
      </header>
      <section class="detail card" style="overflow:hidden">
        <div class="toolbar">
          <div class="inline" style="gap:8px">
            <h2>价格配置</h2>
            <span class="tag gray">${isUniform ? '统一计价' : `按条件计价 · ${specific.length} 条 + 默认兜底`}</span>
          </div>
          <div class="actions">
            <button type="button" class="soft" id="openTrial">计价试算（含触发场景）</button>
            ${isUniform ? '' : '<button type="button" class="primary" id="addRuleBtn">＋ 新增条件规则</button>'}
          </div>
        </div>

        <div class="mode-setup-bar">
          <div class="mode-setup-group">
            <span class="mode-setup-label">计价方式</span>
            <div class="seg" role="group" aria-label="计价方式">
              <button type="button" class="${isUniform ? 'active' : ''}" aria-pressed="${isUniform}" id="modeUniformBtn">统一计价（一口价 / 单公式）</button>
              <button type="button" class="${!isUniform ? 'active' : ''}" aria-pressed="${!isUniform}" id="modeConditionalBtn">按条件差异化计价</button>
            </div>
          </div>
          <span class="mode-setup-tip">${isUniform ? '全量业务单共用同一套价格/公式' : '特定条件优先命中，其余情况统一按底部「默认兜底价」结算'}</span>
        </div>

        ${isUniform ? uniformViewHTML : conditionalViewHTML}
      </section>`;
  }

  function renderBandsPage() {
    activeService = null;
    const pl = activePriceList()!;
    const mode = pl.mode;
    const rowsHTML = currentBands()
      .map(
        (b) => `
      <tr>
        <th scope="row" style="font-weight:600">${esc(b.name)}</th>
        <td>${esc(b.cities.join('、') || '尚未分配城市')}</td>
        <td class="number"><span class="amount">${b.factor}</span></td>
        <td class="col-op"><button type="button" class="link" data-edit-band="${b.id}">编辑</button></td>
      </tr>`,
      )
      .join('');

    mainEl.innerHTML = `
      <header class="card topbar">
        <div>
          <nav class="crumb">
            <a href="javascript:void(0)" data-nav-lists>价目表配置</a><span>/</span>
            <a href="javascript:void(0)" data-nav-group="${esc(currentGroup)}">${esc(pl.name)}</a><span>/</span>
            <span>地域档位模板</span>
          </nav>
          <div class="inline" style="gap:8px">
            <h1>地域档位标准模板</h1>
            <span class="secondary">${esc(pl.name)}</span>
          </div>
        </div>
        <div class="context-bar">
          <button type="button" data-back>返回价目表</button>
        </div>
      </header>
      <section class="detail card" style="overflow:hidden">
        <div class="toolbar">
          <label class="ctx-field">
            地域划分方案
            <select id="schemeSelect">
              ${Object.entries(schemes)
                .map(([k, v]) => `<option value="${k}" ${k === mode ? 'selected' : ''}>${esc(v)}</option>`)
                .join('')}
            </select>
          </label>
          <div class="actions">
            ${mode !== 'city' ? '<button type="button" class="primary" id="newBandBtn">＋ 新增地域档位</button>' : ''}
          </div>
        </div>
        <div class="rule-hint-bar">
          <span>计费时系统自动读取<strong>对象主体所在城市</strong>，并按本模板映射到对应「地域档位」与「档位系数」。</span>
        </div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th style="width:20%">地域档位名称</th>
                <th>包含城市（对象主体所在城市）</th>
                <th class="number" style="width:14%">档位系数</th>
                <th class="col-op">操作</th>
              </tr>
            </thead>
            <tbody>${rowsHTML}</tbody>
          </table>
        </div>
      </section>`;
  }

  /* ==================== 特定条件规则编辑器 ==================== */
  function openRuleEditor(index: number | null = null, isCopy = false) {
    const s = activeService!;
    const { specific, fallback } = splitRules(rulesOf(s.id));
    const old = index == null ? null : specific[index];
    const prof = bizFieldProfile[s.bizType];
    const bands = currentBands();

    const makeBlankCond = (): ConditionItem => ({ field: '', op: '', value: '' });
    const makeDefaultGroup = (): ConditionItem[] => {
      if (!prof.defaultFilter) {
        const firstField = prof.filters[0] ?? '';
        return [{ field: firstField, op: operatorKeysFor(firstField)[0] ?? '', value: '' }];
      }
      const def = structuredClone(prof.defaultFilter);
      if (def.field === 'geo.band' && !def.value) def.value = bands[0]?.id ?? '';
      return [def];
    };
    const groups: ConditionItem[][] = old?.filters?.length ? structuredClone(old.filters) : [makeDefaultGroup()];

    const pubState: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string } = old
      ? structuredClone(old.pub)
      : { mode: 'fixed', value: '' };
    const privState: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string } = old
      ? structuredClone(old.priv)
      : s.bizType === 'flat' || s.bizType === 'surveyReport' || s.bizType === 'monthlyPlan'
        ? { mode: 'none' }
        : { mode: 'fixed', value: '' };

    const errors = { cond: '', condRows: new Set<string>(), pub: '', priv: '', bothPay: '' };
    const resetErrors = (part: 'all' | 'cond' | 'pub' | 'priv' = 'all') => {
      clearFormError();
      if (part === 'all' || part === 'cond') {
        errors.cond = '';
        errors.condRows = new Set();
      }
      if (part === 'all' || part === 'pub') {
        errors.pub = '';
        errors.bothPay = '';
      }
      if (part === 'all' || part === 'priv') {
        errors.priv = '';
        errors.bothPay = '';
      }
    };

    const modeLabel = isCopy ? '复制特定条件规则' : old ? '编辑特定条件规则' : '新增特定条件规则';
    const title = modeLabel + ' · ' + s.name;

    const launchFormulaFor = (side: 'pub' | 'priv') => {
      const target = side === 'pub' ? pubState : privState;
      const prevSubmit = modalSubmit;
      suspendedDialog = {
        submit: prevSubmit,
        afterRestore: () => {
          form.noValidate = true;
          dialog.addEventListener('close', restoreNoValidate);
          resetErrors(side);
          renderEditor();
        },
      };
      dialog.close();
      openFormulaModal(
        s,
        side,
        target.expr ?? '',
        (newExpr) => {
          target.expr = newExpr;
        },
        { fromRuleDialog: true, ruleTitle: title },
      );
    };

    openDialog(title, '<div id="ruleEditorRoot"></div>', '保存规则', () => {
      resetErrors('all');
      let hasErr = false;
      const normalizedFilters: ConditionItem[][] = [];

      if (!groups.length) {
        errors.cond = '特定条件规则至少需要配置一条适用条件；如需配置通用兜底价，请直接编辑底部的「默认兜底规则」。';
        hasErr = true;
      } else {
        groups.forEach((g, gIdx) => {
          const cleanGroup: ConditionItem[] = [];
          g.forEach((c, cIdx) => {
            const emptyVal = isMultiOp(c.op)
              ? !Array.isArray(c.value) || c.value.length === 0
              : String(c.value ?? '').trim() === '';
            if (!c.field || !c.op || emptyVal) {
              errors.condRows.add(`${gIdx}-${cIdx}`);
              if (!errors.cond) errors.cond = '请补全标红行的「字段、判断符、取值」，或点击右侧 × 删除空白行。';
              hasErr = true;
              return;
            }
            const spec = fieldCatalog[c.field];
            let val: string | number | string[];
            if (isMultiOp(c.op)) {
              val = [...new Set(c.value as string[])];
            } else if (spec.type === 'number') {
              val = Number(c.value);
              if (!Number.isFinite(val) || val < 0) {
                errors.condRows.add(`${gIdx}-${cIdx}`);
                if (!errors.cond) errors.cond = `字段「${spec.name}」的比较值须为非负数字，请修改后重试。`;
                hasErr = true;
                return;
              }
            } else {
              val = String(c.value).trim();
            }
            cleanGroup.push({ field: c.field, op: c.op, value: val });
          });
          if (cleanGroup.length === g.length && !groupPossible(cleanGroup, bands)) {
            if (!errors.cond) errors.cond = '同一组「且条件」中存在互相矛盾的取值，请调整或拆分为「或条件」。';
            hasErr = true;
          }
          normalizedFilters.push(cleanGroup);
        });
      }

      const allowedNumNames = prof.numbers.map((id) => fieldCatalog[id].name);
      const sampleMap = Object.fromEntries(prof.numbers.map((id) => [fieldCatalog[id].name, fieldCatalog[id].sample ?? 1]));

      const validatePay = (
        state: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string },
        label: string,
        key: 'pub' | 'priv',
      ): PayConfig | null => {
        if (state.mode === 'none') return { mode: 'none' };
        if (state.mode === 'fixed') {
          const rawVal = String(state.value ?? '').trim();
          const numVal = Number(rawVal);
          if (!rawVal || !/^\d+$/.test(rawVal) || !Number.isSafeInteger(numVal) || numVal < 0) {
            errors[key] = `请输入有效的${label}固定金额（仅支持 ≥ 0 的整数，不支持小数或负数）。`;
            hasErr = true;
            return null;
          }
          return { mode: 'fixed', value: numVal };
        }
        if (!state.expr?.trim()) {
          errors[key] = `尚未配置${label}公式，请点击上方「编辑公式」完成配置。`;
          hasErr = true;
          return null;
        }
        try {
          evalFormula(state.expr, allowedNumNames, sampleMap);
        } catch (err) {
          errors[key] = `公式有误：${err instanceof Error ? err.message : String(err)}，请点击「编辑公式」修正。`;
          hasErr = true;
          return null;
        }
        const zeroErr = checkFormulaZeroBoundary(state.expr, allowedNumNames);
        if (zeroErr) {
          errors[key] = `边界校验未通过（${zeroErr}），请点击「编辑公式」用 MAX(0, ...) 保护。`;
          hasErr = true;
          return null;
        }
        return { mode: 'formula', expr: state.expr.trim() };
      };

      const finalPub = validatePay(pubState, '对公', 'pub');
      const finalPriv = validatePay(privState, '对私', 'priv');

      if (finalPub?.mode === 'none' && finalPriv?.mode === 'none') {
        errors.bothPay = '对公金额与对私金额不能同时为「不涉及」，请至少配置其中一项。';
        hasErr = true;
      }

      if (hasErr || !finalPub || !finalPriv) {
        renderEditor();
        const firstInvalid = byId('ruleEditorRoot')?.querySelector('.is-invalid, .row-invalid, [aria-invalid="true"]');
        firstInvalid?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }

      const candidate: PriceRule = {
        id: old && !isCopy ? old.id : genId(),
        isFallback: false,
        filters: normalizedFilters,
        pub: finalPub,
        priv: finalPriv,
      };

      const conflict = specific.find((r, i) => (isCopy || i !== index) && rulesOverlap(r, candidate, bands));
      if (conflict) {
        errors.cond =
          '当前适用条件与已有规则「' + renderConditionPlain(conflict.filters, bands) + '」重叠，请调整条件后再保存。';
        renderEditor();
        byId('ruleEditorRoot')?.querySelector('.cond-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }

      const nextSpecific = [...specific];
      if (old && !isCopy && index !== null) nextSpecific[index] = candidate;
      else nextSpecific.push(candidate);

      if (setServiceRules(s.id, [...nextSpecific, fallback])) {
        dialog.close();
        render();
        showNotice('特定条件规则已保存');
      }
    });

    function renderEditor() {
      const allowedFilters = prof.filters;
      const condHTML = `<div class="cond-panel ${errors.cond ? 'is-invalid' : ''}">
        <div class="cond-cols" aria-hidden="true"><span>关联业务字段</span><span>判断符</span><span>取值</span><span></span></div>
        ${groups
          .map(
            (g, gIdx) => `
          ${gIdx > 0 ? '<div class="or-divider">或满足以下任意一组</div>' : ''}
          <div class="cond-group-box" data-g="${gIdx}">
            ${g
              .map((c, cIdx) => {
                const spec = fieldCatalog[c.field];
                const opts = fieldOptionsFor(c.field, bands);
                const opKeys = c.field ? operatorKeysFor(c.field) : [];
                const isRowBad = errors.condRows.has(`${gIdx}-${cIdx}`);
                let valControl: string;
                if (opts && isMultiOp(c.op)) {
                  const picked = Array.isArray(c.value) ? c.value : [];
                  valControl = `<div class="multi-box" data-multi-wrap>
                    ${opts
                      .map(
                        ([v, label]) => `
                      <button type="button" class="multi-chip ${picked.includes(v) ? 'picked' : ''}" data-multi-val="${esc(v)}">${esc(label)}</button>
                    `,
                      )
                      .join('')}
                  </div>`;
                } else if (opts) {
                  valControl = `<select data-part="value" aria-label="条件取值"><option value="">请选择取值</option>${opts
                    .map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(c.value) ? 'selected' : ''}>${esc(label)}</option>`)
                    .join('')}</select>`;
                } else {
                  valControl = `<input data-part="value" aria-label="条件取值" ${!spec ? 'disabled' : ''} ${
                    spec?.type === 'number' ? 'type="number" min="0" step="any"' : 'type="text"'
                  } placeholder="${spec?.unit ? '请输入（' + spec.unit + '）' : '请输入比较值'}" value="${esc(c.value)}">`;
                }
                const disableDel = groups.length === 1 && g.length === 1;
                return `<div class="cond-row ${isRowBad ? 'row-invalid' : ''}" data-c="${cIdx}">
                  <select data-part="field" aria-label="关联业务字段">
                    <option value="">选择关联业务字段</option>
                    ${allowedFilters
                      .map((fid) => `<option value="${fid}" ${fid === c.field ? 'selected' : ''}>${esc(fieldCatalog[fid].app)} · ${esc(fieldCatalog[fid].name)}</option>`)
                      .join('')}
                  </select>
                  <select data-part="op" aria-label="判断符" ${!spec ? 'disabled' : ''}>
                    <option value="">判断符</option>
                    ${opKeys.map((op) => `<option value="${op}" ${op === c.op ? 'selected' : ''}>${esc(operators[op])}</option>`).join('')}
                  </select>
                  ${valControl}
                  <button type="button" class="cond-del" data-act="del" ${disableDel ? 'disabled title="至少保留一条条件"' : 'title="删除此条件"'} aria-label="删除此条件">×</button>
                </div>`;
              })
              .join('')}
            <button type="button" class="add-dash" data-act="and">＋ 且条件</button>
          </div>
        `,
          )
          .join('')}
        <button type="button" class="add-dash" data-act="or">＋ 或条件</button>
      </div>`;

      const renderPayCard = (
        side: 'pub' | 'priv',
        titleText: string,
        state: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string },
        errMsg: string,
      ) => {
        const sampleMap = Object.fromEntries(prof.numbers.map((id) => [fieldCatalog[id].name, fieldCatalog[id].sample ?? 1]));
        const allowedNumNames = prof.numbers.map((id) => fieldCatalog[id].name);
        let sampleResult = '';
        let sampleOk = false;
        if (state.mode === 'formula' && state.expr) {
          try {
            sampleResult = '示例试算：' + money(evalFormula(state.expr, allowedNumNames, sampleMap));
            sampleOk = true;
          } catch {
            sampleResult = '公式待完善';
          }
        }
        return `
          <div class="pay-card ${state.mode === 'none' ? 'disabled-card' : ''} ${errMsg ? 'is-invalid' : ''}" data-side="${side}">
            <div class="pay-card-head">
              <span class="pay-card-title">${titleText}</span>
              <div class="seg" role="group" aria-label="${titleText}计价方式">
                <button type="button" class="${state.mode === 'fixed' ? 'active' : ''}" aria-pressed="${state.mode === 'fixed'}" data-pay-mode="fixed">固定金额</button>
                <button type="button" class="${state.mode === 'formula' ? 'active' : ''}" aria-pressed="${state.mode === 'formula'}" data-pay-mode="formula">ƒx 公式</button>
                <button type="button" class="${state.mode === 'none' ? 'active' : ''}" aria-pressed="${state.mode === 'none'}" data-pay-mode="none">不涉及</button>
              </div>
            </div>
            ${
              state.mode === 'fixed'
                ? `
              <div class="money-input-wrap">
                <span class="money-prefix">¥</span>
                <input class="money-input" type="number" min="0" step="1" inputmode="numeric" placeholder="输入整数金额" aria-label="${titleText}" ${errMsg ? 'aria-invalid="true"' : ''} data-pay-input="${side}" value="${esc(state.value ?? '')}">
                <span class="money-suffix">元/${esc(s.unit)}</span>
              </div>
              ${errMsg ? `<div class="field-msg error">${esc(errMsg)}</div>` : '<div class="mode-note">命中本规则条件时，直接按此固定金额结算。</div>'}
            `
                : state.mode === 'formula'
                  ? `
              <div class="fx-preview-box">
                <div class="fx-preview-expr">${renderFormulaVisual(state.expr)}</div>
                <div class="fx-preview-foot">
                  <span class="${sampleOk ? 'ok' : ''}">${esc(sampleResult || '尚未编写公式，点击右侧进入编辑')}</span>
                  <button type="button" class="soft sm" data-open-fx="${side}">编辑公式</button>
                </div>
              </div>
              ${errMsg ? `<div class="field-msg error">${esc(errMsg)}</div>` : ''}
            `
                  : `
              <div class="none-box"><span class="na">不涉及</span><span>本规则不产生${titleText}</span></div>
              <div class="mode-note">无需填值，结算时该项留空。</div>
            `
            }
          </div>`;
      };

      const editorRoot = byId('ruleEditorRoot')!;
      editorRoot.innerHTML = `
        <div class="target-banner">
          <b>${esc(s.name)}</b>
          <span class="tag gray">按${esc(s.unit)}计价</span>
          <span class="kv">价目表：<strong>${esc(profile().name)}</strong></span>
        </div>
        <div class="step-section">
          <div class="step-head">
            <div class="step-title"><span class="step-num">1</span>适用条件<small>特定条件必填；未命中任何特定条件将自动走底部默认兜底</small></div>
          </div>
          ${condHTML}
          ${errors.cond ? `<div class="field-msg error inline-error" role="alert">${esc(errors.cond)}</div>` : ''}
        </div>
        <div class="step-section">
          <div class="step-head">
            <div class="step-title"><span class="step-num">2</span>计价金额<small>对公、对私各自独立配置</small></div>
          </div>
          <div class="pay-grid">
            ${renderPayCard('pub', '对公金额', pubState, errors.pub)}
            ${renderPayCard('priv', '对私金额', privState, errors.priv)}
          </div>
          ${errors.bothPay ? `<div class="field-msg error inline-error" role="alert">${esc(errors.bothPay)}</div>` : ''}
        </div>`;

      editorRoot.querySelectorAll<HTMLSelectElement | HTMLInputElement>('.cond-row [data-part]').forEach((el) => {
        const syncCond = () => {
          const gIdx = Number(el.closest<HTMLElement>('[data-g]')!.dataset.g);
          const cIdx = Number(el.closest<HTMLElement>('[data-c]')!.dataset.c);
          const item = groups[gIdx][cIdx];
          if (el.dataset.part === 'field') {
            item.field = el.value;
            const ops = operatorKeysFor(el.value);
            item.op = ops[0] ?? '';
            item.value = '';
            resetErrors('cond');
            renderEditor();
          } else if (el.dataset.part === 'op') {
            const prevMulti = isMultiOp(item.op);
            const nextMulti = isMultiOp(el.value);
            item.op = el.value;
            if (!prevMulti && nextMulti) item.value = item.value ? [String(item.value)] : [];
            else if (prevMulti && !nextMulti) item.value = Array.isArray(item.value) ? (item.value[0] ?? '') : '';
            resetErrors('cond');
            renderEditor();
          } else {
            item.value = el.value;
            if (errors.cond) {
              resetErrors('cond');
              renderEditor();
            }
          }
        };
        if (el.tagName === 'SELECT') el.onchange = syncCond;
        else el.oninput = syncCond;
      });

      editorRoot.querySelectorAll<HTMLButtonElement>('[data-multi-val]').forEach((btn) => {
        btn.onclick = () => {
          const gIdx = Number(btn.closest<HTMLElement>('[data-g]')!.dataset.g);
          const cIdx = Number(btn.closest<HTMLElement>('[data-c]')!.dataset.c);
          const item = groups[gIdx][cIdx];
          const v = btn.dataset.multiVal!;
          const arr = Array.isArray(item.value) ? [...item.value] : [];
          const i = arr.indexOf(v);
          if (i >= 0) arr.splice(i, 1);
          else arr.push(v);
          item.value = arr;
          resetErrors('cond');
          renderEditor();
        };
      });

      editorRoot.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
        btn.onclick = () => {
          const act = btn.dataset.act;
          if (act === 'or') groups.push([makeBlankCond()]);
          else {
            const gIdx = Number(btn.closest<HTMLElement>('[data-g]')!.dataset.g);
            if (act === 'and') groups[gIdx].push(makeBlankCond());
            if (act === 'del') {
              if (groups.length === 1 && groups[0].length === 1) return;
              const cIdx = Number(btn.closest<HTMLElement>('[data-c]')!.dataset.c);
              groups[gIdx].splice(cIdx, 1);
              if (!groups[gIdx].length) groups.splice(gIdx, 1);
            }
          }
          resetErrors('cond');
          renderEditor();
        };
      });

      editorRoot.querySelectorAll<HTMLButtonElement>('[data-pay-mode]').forEach((btn) => {
        btn.onclick = () => {
          const side = btn.closest<HTMLElement>('[data-side]')!.dataset.side as 'pub' | 'priv';
          const target = side === 'pub' ? pubState : privState;
          const nextMode = btn.dataset.payMode as 'fixed' | 'formula' | 'none';
          const prevMode = target.mode;
          target.mode = nextMode;
          resetErrors(side);
          if (nextMode === 'fixed' && target.value === undefined) target.value = '';
          if (nextMode === 'formula') {
            if (target.expr === undefined) target.expr = '';
            renderEditor();
            if (prevMode !== 'formula' && !target.expr) launchFormulaFor(side);
            return;
          }
          renderEditor();
        };
      });

      editorRoot.querySelectorAll<HTMLInputElement>('[data-pay-input]').forEach((inp) => {
        inp.oninput = () => {
          const side = inp.dataset.payInput as 'pub' | 'priv';
          if (side === 'pub') pubState.value = inp.value;
          else privState.value = inp.value;
          if (errors[side] || errors.bothPay) {
            errors[side] = '';
            errors.bothPay = '';
            inp.removeAttribute('aria-invalid');
            inp.closest('.pay-card')?.classList.remove('is-invalid');
            inp.closest('.pay-card')?.querySelector('.field-msg.error')?.remove();
          }
        };
      });

      editorRoot.querySelectorAll<HTMLButtonElement>('[data-open-fx]').forEach((btn) => {
        btn.onclick = () => launchFormulaFor(btn.dataset.openFx as 'pub' | 'priv');
      });
    }

    const restoreNoValidate = () => {
      form.noValidate = false;
      dialog.removeEventListener('close', restoreNoValidate);
    };
    form.noValidate = true;
    dialog.addEventListener('close', restoreNoValidate);
    renderEditor();
  }

  /* ==================== 统一计价 / 默认兜底价编辑器 ==================== */
  function openFallbackEditor() {
    const s = activeService!;
    const { specific, fallback } = splitRules(rulesOf(s.id));
    const isUniform = pricingModeOf(s.id) === 'uniform';
    const prof = bizFieldProfile[s.bizType];

    let pubState: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string } = structuredClone(
      fallback.pub ?? { mode: 'fixed', value: '' },
    );
    const privState: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string } = structuredClone(
      fallback.priv ?? { mode: 'none' },
    );
    if (pubState.mode === 'none' && privState.mode === 'none') {
      pubState = { mode: 'fixed', value: '' };
    }

    const errors = { pub: '', priv: '', bothPay: '' };
    const resetErrors = (part: 'all' | 'pub' | 'priv' = 'all') => {
      clearFormError();
      if (part === 'all' || part === 'pub') {
        errors.pub = '';
        errors.bothPay = '';
      }
      if (part === 'all' || part === 'priv') {
        errors.priv = '';
        errors.bothPay = '';
      }
    };

    const title = (isUniform ? '编辑统一价格' : '编辑默认兜底价') + ' · ' + s.name;
    const launchFormulaFor = (side: 'pub' | 'priv') => {
      const target = side === 'pub' ? pubState : privState;
      const prevSubmit = modalSubmit;
      suspendedDialog = {
        submit: prevSubmit,
        afterRestore: () => {
          form.noValidate = true;
          dialog.addEventListener('close', restoreNoValidate);
          resetErrors(side);
          renderFbEditor();
        },
      };
      dialog.close();
      openFormulaModal(
        s,
        side,
        target.expr ?? '',
        (newExpr) => {
          target.expr = newExpr;
        },
        { fromRuleDialog: true, ruleTitle: title },
      );
    };

    openDialog(title, '<div id="fbEditorRoot"></div>', isUniform ? '保存统一价格' : '保存默认兜底价', () => {
      resetErrors('all');
      let hasErr = false;

      const allowedNumNames = prof.numbers.map((id) => fieldCatalog[id].name);
      const sampleMap = Object.fromEntries(prof.numbers.map((id) => [fieldCatalog[id].name, fieldCatalog[id].sample ?? 1]));

      const validatePay = (
        state: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string },
        label: string,
        key: 'pub' | 'priv',
      ): PayConfig | null => {
        if (state.mode === 'none') return { mode: 'none' };
        if (state.mode === 'fixed') {
          const rawVal = String(state.value ?? '').trim();
          const numVal = Number(rawVal);
          if (!rawVal || !/^\d+$/.test(rawVal) || !Number.isSafeInteger(numVal) || numVal < 0) {
            errors[key] = `请输入有效的${label}固定金额（仅支持 ≥ 0 的整数，不支持小数或负数）。`;
            hasErr = true;
            return null;
          }
          return { mode: 'fixed', value: numVal };
        }
        if (!state.expr?.trim()) {
          errors[key] = `尚未配置${label}公式，请点击上方「编辑公式」完成配置。`;
          hasErr = true;
          return null;
        }
        try {
          evalFormula(state.expr, allowedNumNames, sampleMap);
        } catch (err) {
          errors[key] = `公式有误：${err instanceof Error ? err.message : String(err)}，请点击「编辑公式」修正。`;
          hasErr = true;
          return null;
        }
        const zeroErr = checkFormulaZeroBoundary(state.expr, allowedNumNames);
        if (zeroErr) {
          errors[key] = `边界校验未通过（${zeroErr}），请用 MAX(0, ...) 保护。`;
          hasErr = true;
          return null;
        }
        return { mode: 'formula', expr: state.expr.trim() };
      };

      const finalPub = validatePay(pubState, '对公', 'pub');
      const finalPriv = validatePay(privState, '对私', 'priv');
      if (finalPub?.mode === 'none' && finalPriv?.mode === 'none') {
        errors.bothPay = '对公金额与对私金额不能同时为「不涉及」，请至少配置其中一项。';
        hasErr = true;
      }

      if (hasErr || !finalPub || !finalPriv) {
        renderFbEditor();
        return;
      }

      const nextFallback = makeFallbackRule({ id: fallback.id, pub: finalPub, priv: finalPriv });
      if (setServiceRules(s.id, [...specific, nextFallback])) {
        dialog.close();
        render();
        showNotice(isUniform ? '统一价格已保存' : '默认兜底价已保存');
      }
    });

    function renderFbEditor() {
      const renderPayCard = (
        side: 'pub' | 'priv',
        titleText: string,
        state: { mode: 'none' | 'fixed' | 'formula'; value?: string | number; expr?: string },
        errMsg: string,
      ) => {
        const sampleMap = Object.fromEntries(prof.numbers.map((id) => [fieldCatalog[id].name, fieldCatalog[id].sample ?? 1]));
        const allowedNumNames = prof.numbers.map((id) => fieldCatalog[id].name);
        let sampleResult = '';
        let sampleOk = false;
        if (state.mode === 'formula' && state.expr) {
          try {
            sampleResult = '示例试算：' + money(evalFormula(state.expr, allowedNumNames, sampleMap));
            sampleOk = true;
          } catch {
            sampleResult = '公式待完善';
          }
        }
        return `
          <div class="pay-card ${state.mode === 'none' ? 'disabled-card' : ''} ${errMsg ? 'is-invalid' : ''}" data-side="${side}">
            <div class="pay-card-head">
              <span class="pay-card-title">${titleText}</span>
              <div class="seg" role="group">
                <button type="button" class="${state.mode === 'fixed' ? 'active' : ''}" aria-pressed="${state.mode === 'fixed'}" data-pay-mode="fixed">固定金额</button>
                <button type="button" class="${state.mode === 'formula' ? 'active' : ''}" aria-pressed="${state.mode === 'formula'}" data-pay-mode="formula">ƒx 公式</button>
                <button type="button" class="${state.mode === 'none' ? 'active' : ''}" aria-pressed="${state.mode === 'none'}" data-pay-mode="none">不涉及</button>
              </div>
            </div>
            ${
              state.mode === 'fixed'
                ? `
              <div class="money-input-wrap">
                <span class="money-prefix">¥</span>
                <input class="money-input" type="number" min="0" step="1" inputmode="numeric" placeholder="输入整数金额" ${errMsg ? 'aria-invalid="true"' : ''} data-pay-input="${side}" value="${esc(state.value ?? '')}">
                <span class="money-suffix">元/${esc(s.unit)}</span>
              </div>
              ${errMsg ? `<div class="field-msg error">${esc(errMsg)}</div>` : `<div class="mode-note">${isUniform ? '所有业务单直接按此固定金额结算。' : '未命中特定条件时，按此固定金额兜底结算。'}</div>`}
            `
                : state.mode === 'formula'
                  ? `
              <div class="fx-preview-box">
                <div class="fx-preview-expr">${renderFormulaVisual(state.expr)}</div>
                <div class="fx-preview-foot">
                  <span class="${sampleOk ? 'ok' : ''}">${esc(sampleResult || '尚未编写公式，点击右侧进入编辑')}</span>
                  <button type="button" class="soft sm" data-open-fx="${side}">编辑公式</button>
                </div>
              </div>
              ${errMsg ? `<div class="field-msg error">${esc(errMsg)}</div>` : ''}
            `
                  : `
              <div class="none-box"><span class="na">不涉及</span><span>不产生${titleText}</span></div>
            `
            }
          </div>`;
      };

      const fbRoot = byId('fbEditorRoot')!;
      fbRoot.innerHTML = `
        <div class="target-banner">
          <b>${esc(s.name)}</b>
          <span class="tag info">${isUniform ? '统一计价（全部适用）' : '默认兜底价 · 必配项'}</span>
          <span class="kv">生效范围：<strong>${isUniform ? '全量业务单（不区分条件）' : '未命中上方特定条件时生效'}</strong></span>
        </div>
        <div class="step-section">
          <div class="step-head">
            <div class="step-title"><span class="step-num">1</span>计价金额<small>对公、对私各自独立配置固定金额或 ƒx 公式</small></div>
          </div>
          <div class="pay-grid">
            ${renderPayCard('pub', '对公金额', pubState, errors.pub)}
            ${renderPayCard('priv', '对私金额', privState, errors.priv)}
          </div>
          ${errors.bothPay ? `<div class="field-msg error inline-error" role="alert">${esc(errors.bothPay)}</div>` : ''}
        </div>`;

      fbRoot.querySelectorAll<HTMLButtonElement>('[data-pay-mode]').forEach((btn) => {
        btn.onclick = () => {
          const side = btn.closest<HTMLElement>('[data-side]')!.dataset.side as 'pub' | 'priv';
          const target = side === 'pub' ? pubState : privState;
          const nextMode = btn.dataset.payMode as 'fixed' | 'formula' | 'none';
          const prevMode = target.mode;
          target.mode = nextMode;
          resetErrors(side);
          if (nextMode === 'fixed' && target.value === undefined) target.value = '';
          if (nextMode === 'formula') {
            if (target.expr === undefined) target.expr = '';
            renderFbEditor();
            if (prevMode !== 'formula' && !target.expr) launchFormulaFor(side);
            return;
          }
          renderFbEditor();
        };
      });

      fbRoot.querySelectorAll<HTMLInputElement>('[data-pay-input]').forEach((inp) => {
        inp.oninput = () => {
          const side = inp.dataset.payInput as 'pub' | 'priv';
          if (side === 'pub') pubState.value = inp.value;
          else privState.value = inp.value;
          resetErrors(side);
        };
      });

      fbRoot.querySelectorAll<HTMLButtonElement>('[data-open-fx]').forEach((btn) => {
        btn.onclick = () => launchFormulaFor(btn.dataset.openFx as 'pub' | 'priv');
      });
    }

    const restoreNoValidate = () => {
      form.noValidate = false;
      dialog.removeEventListener('close', restoreNoValidate);
    };
    form.noValidate = true;
    dialog.addEventListener('close', restoreNoValidate);
    renderFbEditor();
  }

  /* ==================== 公式编辑器弹窗 ==================== */
  function openFormulaModal(
    service: ServiceDef,
    side: 'pub' | 'priv',
    initialExpr: string,
    onConfirm: (expr: string) => void,
    ctx: { fromRuleDialog?: boolean; ruleTitle?: string } = {},
  ) {
    const prof = bizFieldProfile[service.bizType];
    const sideLabel = side === 'pub' ? '对公金额' : '对私金额';
    const numFields = prof.numbers.map((id) => ({ id, ...fieldCatalog[id] }));
    const allowedNames = numFields.map((f) => f.name);

    let exprText = initialExpr || '';
    let fnQuery = '';
    let fieldQuery = '';
    let selectedFn: (typeof formulaFunctions)[number] | null = null;
    const openCategories = new Set(formulaFunctionCategories.filter((group) => group.defaultOpen).map((group) => group.id));
    const sampleValues: Record<string, number | null> = Object.fromEntries(
      numFields.map((f) => [f.name, f.sample ?? 1]),
    );

    byId('pt-v2-fx-title')!.textContent = `编辑公式 · ${service.name}`;
    byId('pt-v2-fx-target-tag')!.textContent = sideLabel;
    byId('pt-v2-fx-sub')!.innerHTML = ctx.fromRuleDialog
      ? `<span>来自：${esc(ctx.ruleTitle || '规则配置')}</span><span>·</span><span>确认后返回规则表单继续保存</span>`
      : `<span>${esc(profile().name)}</span><span>·</span><span>确认后立即更新当前规则的${sideLabel}</span>`;
    byId('pt-v2-fxCancel')!.textContent = ctx.fromRuleDialog ? '返回规则' : '取消';
    byId('pt-v2-fxConfirm')!.textContent = ctx.fromRuleDialog ? '确定采用并返回' : '确定采用此公式';

    const fxBody = byId('pt-v2-fx-body')!;
    fxBody.innerHTML = `
      <div class="ai-bar">
        <div class="ai-row">
          <span class="ai-badge">AI 辅助</span>
          <input class="ai-input" id="aiPromptInput" aria-label="用自然语言描述计价规则" placeholder="${esc(prof.aiPlaceholder)}">
          <button type="button" class="ai-btn" id="aiGenBtn">生成公式</button>
        </div>
        <div class="ai-prompts">
          <span>示例描述：</span>
          ${prof.aiSamples.map((sp) => `<button type="button" class="ai-chip" data-ai-sample="${esc(sp)}">${esc(sp)}</button>`).join('')}
        </div>
        <div class="ai-feedback" id="aiFeedback" hidden></div>
      </div>

      <div class="fx-ide">
        <div class="fx-col">
          <div class="fx-col-head">
            <input type="search" id="fnSearch" aria-label="搜索函数" placeholder="搜索函数名或用途">
            <div class="fx-fn-toolbar">
              <span id="fnCountHint" aria-live="polite">共 ${formulaFunctions.length} 个函数</span>
              <button type="button" class="ghost sm" id="fnToggleAll" aria-controls="fnList" aria-expanded="false">展开全部</button>
            </div>
          </div>
          <div class="fx-list" id="fnList" data-role="fnList" role="group" aria-label="函数分类列表"></div>
        </div>
        <div class="fx-col">
          <div class="fx-col-head"><input type="search" id="fieldSearch" aria-label="搜索业务字段" placeholder="搜索业务字段"></div>
          <div class="fx-list" id="fieldList"></div>
        </div>
        <div class="fx-col fx-editor-pane">
          <div class="fx-editor-bar">
            <div class="fx-editor-bar-left">
              <span class="fx-target-label">${sideLabel} =</span>
              <span class="fx-legend" aria-hidden="true">
                <span class="fx-legend-chip fn">函数</span>
                <span class="fx-legend-chip field">字段</span>
              </span>
            </div>
            <div class="actions" style="gap:6px">
              <button type="button" class="ghost sm" id="fxClear">清空</button>
              <button type="button" class="ghost sm" id="fxCopy">复制</button>
            </div>
          </div>
          <div class="fx-edit-wrap">
            <div class="fx-editor-surface" id="fxEditorSurface">
              <div class="fx-backdrop" id="fxBackdrop" aria-hidden="true"></div>
              <textarea class="fx-textarea" id="fxTextarea" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${sideLabel}公式" placeholder="单击左侧函数或字段在光标处插入，或直接输入数字与运算符"></textarea>
            </div>
          </div>
          <div class="fx-ops">
            <span class="secondary">运算符</span>
            ${['+', '-', '×', '÷', '(', ')', '>', '>=', '<', '<=', ','].map((op) => `<button type="button" data-ins-op="${op}">${op}</button>`).join('')}
          </div>
          <div class="fx-doc" id="fxDoc" hidden></div>
          <div class="fx-live-box" id="fxLiveBox"></div>
        </div>
      </div>`;

    const textarea = byId<HTMLTextAreaElement>('fxTextarea')!;
    const backdrop = byId<HTMLElement>('fxBackdrop')!;
    const editorSurface = byId<HTMLElement>('fxEditorSurface')!;
    textarea.value = exprText;

    function syncBackdrop() {
      const caret = document.activeElement === textarea ? (textarea.selectionStart ?? -1) : -1;
      backdrop.innerHTML = renderFormulaBackdrop(textarea.value, caret);
      backdrop.scrollTop = textarea.scrollTop;
      backdrop.scrollLeft = textarea.scrollLeft;
    }

    function insertAtCursor(snippet: string, back = 0) {
      const start = textarea.selectionStart ?? textarea.value.length;
      const end = textarea.selectionEnd ?? textarea.value.length;
      textarea.value = textarea.value.slice(0, start) + snippet + textarea.value.slice(end);
      const pos = start + snippet.length - back;
      textarea.focus();
      textarea.setSelectionRange(pos, pos);
      refreshPreview();
    }

    function renderFnList() {
      const query = fnQuery.trim();
      const nameQuery = query.toUpperCase();
      const matches = new Set<string>();
      const groups = formulaFunctionCategories.map((group) => {
        const items = group.names.flatMap((name) => {
          const fn = formulaFunctionByName.get(name);
          if (!fn || !(fn.name.includes(nameQuery) || fn.label.includes(query) || fn.desc.includes(query) || group.title.includes(query))) return [];
          matches.add(name);
          return [`<button type="button" class="fx-item ${selectedFn?.name === name ? 'selected' : ''}" data-fn="${name}" title="${esc(fn.syntax)}"><b>${name}</b><small>${esc(fn.label)}</small></button>`];
        });
        if (!items.length) return '';
        const open = query || openCategories.has(group.id) ? ' open' : '';
        return `<details data-fn-category="${group.id}"${open}>
          <summary class="fx-list-title">${esc(group.title)}</summary>
          ${items.join('')}
        </details>`;
      });

      const fnListEl = byId('fnList')!;
      fnListEl.innerHTML = matches.size
        ? groups.join('')
        : '<div class="secondary" style="padding:10px 8px">无匹配函数</div>';
      byId('fnCountHint')!.textContent = query ? `找到 ${matches.size} 个函数` : `共 ${formulaFunctions.length} 个函数`;

      const categories = Array.from(fnListEl.querySelectorAll<HTMLDetailsElement>('details[data-fn-category]'));
      const toggleAll = byId<HTMLButtonElement>('fnToggleAll')!;
      const allOpen = () => categories.every((category) => category.open);
      const syncToggle = () => {
        const expanded = allOpen();
        toggleAll.setAttribute('aria-expanded', String(expanded));
        toggleAll.textContent = expanded ? '收起全部' : '展开全部';
      };
      toggleAll.hidden = categories.length === 0;
      toggleAll.onclick = () => {
        const open = !allOpen();
        categories.forEach((category) => { category.open = open; });
        syncToggle();
      };
      categories.forEach((category) => {
        category.ontoggle = () => {
          if (category.parentElement !== fnListEl) return;
          if (!query) {
            const id = category.dataset.fnCategory!;
            if (category.open) openCategories.add(id);
            else openCategories.delete(id);
          }
          syncToggle();
        };
      });
      syncToggle();

      const buttons = fnListEl.querySelectorAll<HTMLButtonElement>('[data-fn]');
      buttons.forEach((btn) => {
        btn.onclick = () => {
          const fn = formulaFunctionByName.get(btn.dataset.fn!);
          if (!fn) return;
          selectedFn = fn;
          buttons.forEach((item) => item.classList.toggle('selected', item.dataset.fn === fn.name));
          renderDoc();
          insertAtCursor(fn.name + '()', fn.zeroArgs ? 0 : 1);
        };
      });
    }

    function renderFieldList() {
      const q = fieldQuery.trim();
      const list = numFields.filter((f) => f.name.includes(q) || f.app.includes(q));
      const grouped = new Map<string, typeof list>();
      list.forEach((f) => grouped.set(f.app, [...(grouped.get(f.app) ?? []), f]));
      let html = '';
      grouped.forEach((items, appName) => {
        html += `<div class="fx-list-title">${esc(appName)}</div>`;
        html += items
          .map(
            (f) =>
              `<button type="button" class="fx-item fx-field-item" data-field-name="${esc(f.name)}"><span class="fx-field-main"><span class="fx-field-icon" aria-hidden="true">#</span><span class="fx-field-name">${esc(f.name)}</span></span><small>${esc(f.unit || '数值')}</small></button>`,
          )
          .join('');
      });
      const fieldListEl = byId('fieldList')!;
      fieldListEl.innerHTML = html || '<div class="secondary" style="padding:10px 8px">无匹配字段</div>';
      fieldListEl.querySelectorAll<HTMLButtonElement>('[data-field-name]').forEach((btn) => {
        btn.onclick = () => insertAtCursor(`[${btn.dataset.fieldName}]`);
      });
    }

    function renderDoc() {
      const doc = byId('fxDoc')!;
      doc.hidden = !selectedFn;
      if (!selectedFn) {
        doc.replaceChildren();
        return;
      }
      doc.innerHTML =
        `<div class="doc-head"><code>${esc(selectedFn.syntax)}</code><span class="doc-label">${esc(selectedFn.label)}</span></div>` +
        `<details><summary>查看业务示例</summary><p>${esc(selectedFn.desc)}</p><code>${esc(selectedFn.example)}</code></details>`;
    }

    function detectTypingHint(raw: string): string | null {
      const trimmed = raw.trim();
      if (!trimmed) return '请单击左侧函数或字段插入，或直接使用上方 AI 生成公式。';
      const structure = formulaStructure(trimmed);
      for (const [, name] of structure.matchAll(/\b([a-z][a-z0-9_]*)\s*[（(]\s*[）)]/gi)) {
        const fn = formulaFunctionByName.get(name.toUpperCase());
        if (fn && !fn.zeroArgs && !fn.optionalArgs) return `正在填写 ${fn.name}（${fn.label}）：请参考 ${fn.syntax} 填入参数。`;
      }
      if (/[+\-×÷*/,(<>≤≥=]$/.test(structure)) return '正在继续输入：请补充下一个字段、数值或函数。';
      const openCount = (structure.match(/[（(]/g) ?? []).length;
      const closeCount = (structure.match(/[）)]/g) ?? []).length;
      if (openCount > closeCount) return '括号尚未闭合：请继续填写内容并补全右括号 )。';
      return null;
    }

    function refreshPreview() {
      exprText = textarea.value;
      syncBackdrop();
      const live = byId('fxLiveBox')!;
      const footNote = byId('pt-v2-fxFootNote')!;
      const confirmBtn = byId<HTMLButtonElement>('pt-v2-fxConfirm')!;
      const typingHint = detectTypingHint(exprText);

      if (typingHint) {
        textarea.classList.remove('invalid');
        editorSurface.classList.remove('invalid');
        live.hidden = false;
        live.className = 'fx-live-box hint';
        live.innerHTML = `<div class="field-msg" style="color:var(--info)">${esc(typingHint)}</div>`;
        confirmBtn.disabled = true;
        footNote.textContent = '补全公式并试算通过后可确认采用';
        return;
      }

      live.hidden = false;
      const fields = referencedFields(exprText, numFields);
      const terms = linearTerms(exprText, fields);
      const inputHTML = (f: (typeof numFields)[number], i: number) =>
        '<label class="calc-quantity"><input aria-label="示例' +
        esc(f.name) +
        '" type="number" min="0" step="any" data-sample-index="' +
        i +
        '" value="' +
        esc(sampleValues[f.name] ?? '') +
        '"><span>' +
        esc(f.unit ?? '') +
        '</span></label>';

      live.innerHTML =
        '<div class="live-title">示例数据试算</div>' +
        (fields.length
          ? '<div class="calc-scroll"><table class="calc-ledger"><thead><tr><th>业务字段</th><th>示例取值</th>' +
            (terms ? '<th>单价</th><th>小计</th>' : '') +
            '</tr></thead><tbody>' +
            fields
              .map(
                (f, i) =>
                  '<tr><th scope="row">' +
                  esc(f.name) +
                  '</th><td>' +
                  inputHTML(f, i) +
                  '</td>' +
                  (terms ? '<td>' + money(terms.get(f.name)!) + '</td><td data-subtotal="' + i + '">—</td>' : '') +
                  '</tr>',
              )
              .join('') +
            '</tbody></table></div>'
          : '') +
        '<div class="fx-live-top" aria-live="polite"><span>' +
        sideLabel +
        '试算结果</span><strong class="fx-live-val">—</strong></div><div class="field-msg error calc-error" role="alert"></div>';

      function updateResult() {
        const total = live.querySelector<HTMLElement>('.fx-live-val')!;
        const err = live.querySelector<HTMLElement>('.calc-error')!;
        for (const [i, f] of fields.entries()) {
          const cell = live.querySelector<HTMLElement>('[data-subtotal="' + i + '"]');
          const sv = sampleValues[f.name];
          if (cell && terms) cell.textContent = typeof sv === 'number' && Number.isFinite(sv) ? money(sv * terms.get(f.name)!) : '—';
        }
        try {
          for (const f of fields) {
            const sv = sampleValues[f.name];
            if (typeof sv !== 'number' || !Number.isFinite(sv)) {
              throw new Error('请输入有效的示例「' + f.name + '」（非负数字）。');
            }
          }
          const result = evalFormulaValue(exprText, allowedNames, sampleValues);
          const isText = typeof result === 'string';
          if (!isText && !Number.isInteger(result)) {
            throw new Error(
              '计算结果为小数（' +
                result +
                '），对公/对私金额仅支持整数，请使用 ROUND(..., 0)、CEIL(...) 或 FLOOR(...) 取整',
            );
          }
          live.querySelector<HTMLElement>('.fx-live-top > span')!.textContent = isText ? '文本试算结果' : sideLabel + '试算结果';
          total.textContent = isText ? result || '（空文本）' : money(result);
          total.parentElement!.hidden = false;
          err.textContent = '';
          err.hidden = true;
          live.className = 'fx-live-box ok';
          textarea.classList.remove('invalid');
          editorSurface.classList.remove('invalid');
          confirmBtn.disabled = isText;
          footNote.textContent = isText
            ? '价目表金额需返回非负整数，可配合 NUM 或 IF 使用'
            : '公式校验通过，点击右侧按钮确认采用';
        } catch (e) {
          total.parentElement!.hidden = true;
          err.textContent = e instanceof Error ? e.message : String(e);
          err.hidden = false;
          live.className = 'fx-live-box err';
          textarea.classList.add('invalid');
          editorSurface.classList.add('invalid');
          confirmBtn.disabled = true;
          footNote.textContent = '请先根据上方提示修正公式错误';
        }
      }

      live.oninput = (e) => {
        const target = e.target as HTMLInputElement;
        const i = target.dataset.sampleIndex;
        if (i === undefined) return;
        const n = target.valueAsNumber;
        sampleValues[fields[Number(i)].name] = Number.isFinite(n) && n >= 0 ? n : null;
        updateResult();
      };
      updateResult();
    }

    function triggerAI() {
      const promptInput = byId<HTMLInputElement>('aiPromptInput')!;
      const promptVal = promptInput.value.trim();
      if (!promptVal) {
        promptInput.focus();
        return;
      }
      const btn = byId<HTMLButtonElement>('aiGenBtn')!;
      const fb = byId<HTMLElement>('aiFeedback')!;
      btn.disabled = true;
      btn.textContent = '生成中...';
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = '生成公式';
        const res = aiGenerateFormula(promptVal, service);
        fb.hidden = false;
        if (res) {
          selectedFn = null;
          renderFnList();
          renderDoc();
          textarea.value = res.expr;
          fb.className = 'ai-feedback';
          fb.textContent = '已生成：' + res.explain;
          refreshPreview();
        } else {
          fb.className = 'ai-feedback warn';
          fb.textContent = '未识别到具体金额数字，请点击上方示例或补充数字描述后再试。';
        }
      }, 240);
    }

    byId<HTMLButtonElement>('aiGenBtn')!.onclick = triggerAI;
    byId<HTMLInputElement>('aiPromptInput')!.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerAI();
      }
    };
    fxBody.querySelectorAll<HTMLButtonElement>('[data-ai-sample]').forEach((chip) => {
      chip.onclick = () => {
        byId<HTMLInputElement>('aiPromptInput')!.value = chip.dataset.aiSample ?? '';
        triggerAI();
      };
    });
    byId<HTMLInputElement>('fnSearch')!.oninput = (e) => {
      fnQuery = (e.target as HTMLInputElement).value;
      renderFnList();
    };
    byId<HTMLInputElement>('fieldSearch')!.oninput = (e) => {
      fieldQuery = (e.target as HTMLInputElement).value;
      renderFieldList();
    };
    textarea.oninput = refreshPreview;
    textarea.onscroll = () => {
      backdrop.scrollTop = textarea.scrollTop;
      backdrop.scrollLeft = textarea.scrollLeft;
    };
    textarea.onkeyup = syncBackdrop;
    textarea.onclick = syncBackdrop;
    textarea.onfocus = syncBackdrop;
    textarea.onblur = syncBackdrop;
    fxBody.querySelectorAll<HTMLButtonElement>('[data-ins-op]').forEach((btn) => {
      btn.onclick = () => insertAtCursor(' ' + (btn.dataset.insOp ?? '') + ' ');
    });
    byId<HTMLButtonElement>('fxClear')!.onclick = () => {
      textarea.value = '';
      selectedFn = null;
      renderFnList();
      renderDoc();
      refreshPreview();
      textarea.focus();
    };
    byId<HTMLButtonElement>('fxCopy')!.onclick = () => {
      navigator.clipboard?.writeText(textarea.value);
      showNotice('公式已复制');
    };
    byId<HTMLButtonElement>('pt-v2-fxClose')!.onclick = byId<HTMLButtonElement>('pt-v2-fxCancel')!.onclick = () =>
      fxDialog.close();
    byId<HTMLButtonElement>('pt-v2-fxConfirm')!.onclick = () => {
      try {
        evalFormula(textarea.value, allowedNames, sampleValues);
        onConfirm(textarea.value.trim());
        fxDialog.close();
      } catch (err) {
        showNotice('请先修正公式错误：' + (err instanceof Error ? err.message : String(err)), 'warn');
      }
    };

    renderFnList();
    renderFieldList();
    renderDoc();
    refreshPreview();
    fxDialog.showModal();
    textarea.focus();
  }

  /* ==================== 计价试算弹窗 ==================== */
  function trialPresetsFor(service: ServiceDef) {
    if (service.id === 'meeting') {
      return [
        { label: '① 命中特定规则（北京·一线·30人）', vals: { 'geo.city': '北京', 'meeting.people': 30 }, missing: false },
        { label: '② 触发默认兜底公式（杭州·新一线·25人）', vals: { 'geo.city': '杭州', 'meeting.people': 25 }, missing: false },
        { label: '③ 模拟未归属城市触发兜底（18人）', vals: { 'geo.city': '杭州', 'meeting.people': 18 }, missing: true },
      ];
    }
    if (service.id === 'academyMeeting') {
      return [
        { label: '① 命中特定规则（三甲·60人）', vals: { 'geo.city': '北京', 'visit.hospitalGrade': '三级甲等', 'meeting.people': 60 }, missing: false },
        { label: '② 触发默认兜底公式（二甲·40人）', vals: { 'geo.city': '北京', 'visit.hospitalGrade': '二级甲等', 'meeting.people': 40 }, missing: false },
      ];
    }
    if (service.bizType === 'hospitalVisit') {
      return [
        { label: '① 命中三甲固定价', vals: { 'geo.city': '北京', 'visit.hospitalGrade': '三级甲等', 'visit.minutes': 35 }, missing: false },
        { label: '② 模拟医院等级缺失触发兜底', vals: { 'geo.city': '北京', 'visit.hospitalGrade': '三级甲等', 'visit.minutes': 35 }, missing: true },
      ];
    }
    if (service.id === 'freeClinic') {
      return [
        { label: '① 触发全部适用双公式（2专家/5医护/80人次）', vals: { 'geo.city': '上海', 'clinic.expertCount': 2, 'clinic.nurseCount': 5, 'clinic.serviceCount': 80 }, missing: false },
      ];
    }
    return [
      { label: '① 正常单据试算', vals: {}, missing: false },
      { label: '② 模拟条件字段缺失触发兜底', vals: {}, missing: true },
    ];
  }

  function openTrialModal() {
    const s = activeService!;
    const prof = bizFieldProfile[s.bizType];
    const allFields = [...new Set([...prof.filters, ...prof.numbers])].filter(
      (id) => id !== 'geo.band' && id !== 'geo.factor',
    );
    if (!allFields.includes('geo.city')) allFields.unshift('geo.city');
    const presets = trialPresetsFor(s);
    const bands = currentBands();

    const controlsHTML = allFields
      .map((fid) => {
        const spec = fieldCatalog[fid];
        if (spec.type === 'enum' && spec.options) {
          return `<label class="field">${esc(spec.app)} · ${esc(spec.name)}
            <select name="${fid}">${spec.options.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>
          </label>`;
        }
        if (spec.type === 'number') {
          return `<label class="field">${esc(spec.app)} · ${esc(spec.name)}${spec.unit ? `（${spec.unit}）` : ''}
            <input type="number" min="0" step="any" name="${fid}" value="${spec.sample ?? 1}" required>
          </label>`;
        }
        return `<label class="field">${esc(spec.app)} · ${esc(spec.name)}<input type="text" name="${fid}" value=""></label>`;
      })
      .join('');

    const runTrialCalc = () => {
      const fd = new FormData(form);
      const simulateMissing = !!byId<HTMLInputElement>('simMissingCheck')?.checked;
      const city = String(fd.get('geo.city') ?? '');
      const bandObj = simulateMissing ? null : bands.find((b) => b.cities.includes(city));
      const record: Record<string, unknown> = {};
      allFields.forEach((fid) => {
        const spec = fieldCatalog[fid];
        if (simulateMissing && spec.type === 'enum' && fid !== 'geo.city') {
          record[fid] = null;
        } else {
          record[fid] = spec.type === 'number' ? Number(fd.get(fid)) : fd.get(fid);
        }
      });
      if (record['access.orgType'] && record['access.orgType'] !== '医院') record['visit.hospitalGrade'] = null;
      record['geo.band'] = bandObj?.id ?? '';
      record['geo.factor'] = bandObj?.factor ?? 1;

      const { specific, fallback } = splitRules(rulesOf(s.id));
      const matchedSpecific = specific.filter((r) => matchesRule(r, record));
      const out = byId('trialOut')!;

      if (matchedSpecific.length > 1) {
        out.innerHTML = `<div class="trial-result err">命中了多条重叠的特定条件规则，请检查规则配置。</div>`;
        return;
      }

      const hitFallback = matchedSpecific.length === 0;
      const winner = hitFallback ? fallback : matchedSpecific[0];

      if (hitFallback && !hasConfiguredPrice(winner)) {
        out.innerHTML = `<div class="trial-result err">当前尚未配置「默认兜底价」，请先点击底部默认兜底行的「去配置」补全兜底金额或公式。</div>`;
        return;
      }

      const allowedNames = prof.numbers.map((id) => fieldCatalog[id].name);
      const valueMap = Object.fromEntries(prof.numbers.map((id) => [fieldCatalog[id].name, Number(record[id] ?? 0)]));

      const calcSide = (cfg: PayConfig | undefined) => {
        if (!cfg || cfg.mode === 'none') return { text: '不涉及', detail: '本规则未设置该项金额' };
        if (cfg.mode === 'fixed') return { text: money(cfg.value), detail: '固定金额直接结算' };
        return { text: money(evalFormula(cfg.expr, allowedNames, valueMap)), detail: '公式：' + cfg.expr };
      };

      try {
        const pubRes = calcSide(winner.pub);
        const privRes = calcSide(winner.priv);
        const badgeHTML = hitFallback
          ? specific.length
            ? '<div class="trial-badge" style="color:var(--info)">🛡 未命中特定规则 → 已由「默认兜底规则」接管计价</div>'
            : '<div class="trial-badge" style="color:var(--brand)">✓ 命中「全部适用（统一计价）」兜底规则</div>'
          : '<div class="trial-badge" style="color:var(--brand)">✓ 命中上方「特定条件规则」</div>';

        out.innerHTML = `
          <div class="trial-result ${hitFallback && specific.length ? 'fallback-hit' : ''}">
            ${badgeHTML}
            <div class="trial-trace">
              <div><strong>对象主体城市映射：</strong>${esc(city)} → ${bandObj ? `${esc(schemes[profile().mode])} · ${esc(bandObj.name)}（系数 ${bandObj.factor}）` : '未归属档位（系数按 1 兜底）'}</div>
              <div><strong>命中规则条件：</strong>${hitFallback ? (specific.length ? '其余未命中以上条件的情况（默认兜底）' : '全部适用（统一计价）') : esc(renderConditionPlain(winner.filters, bands))}</div>
            </div>
            <div class="trial-nums">
              <div class="trial-num-card"><span class="secondary">对公结算金额</span><strong>${esc(pubRes.text)}</strong><small>${esc(pubRes.detail)}</small></div>
              <div class="trial-num-card"><span class="secondary">对私结算金额</span><strong>${esc(privRes.text)}</strong><small>${esc(privRes.detail)}</small></div>
            </div>
          </div>`;
      } catch (err) {
        out.innerHTML = `<div class="trial-result err">公式计算出错：${esc(err instanceof Error ? err.message : String(err))}</div>`;
      }
    };

    openDialog(
      `计价试算 · ${s.name}`,
      `
      <div class="trial-presets">
        <strong>一键触发场景：</strong>
        ${presets.map((p, idx) => `<button type="button" class="demo-pill" data-trial-preset="${idx}">${esc(p.label)}</button>`).join('')}
      </div>
      <p class="secondary" style="margin-bottom:12px">填入模拟业务单数据，或点击上方快捷场景，验证「特定规则命中 / 默认兜底价接管」全集闭环。</p>
      <div class="fields-grid">${controlsHTML}</div>
      <label class="sim-missing-bar">
        <input type="checkbox" id="simMissingCheck">
        <span><strong>模拟异常脏数据</strong>（条件枚举字段为空 / 城市未映射地域档位，验证兜底接管能力）</span>
      </label>
      <div id="trialOut"></div>`,
      '立即计算',
      runTrialCalc,
    );

    byId('pt-v2-dialog-body')!.querySelectorAll<HTMLButtonElement>('[data-trial-preset]').forEach((btn) => {
      btn.onclick = () => {
        const p = presets[Number(btn.dataset.trialPreset)];
        if (!p) return;
        Object.entries(p.vals).forEach(([k, v]) => {
          const el = form.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement | null;
          if (el) el.value = String(v);
        });
        const chk = byId<HTMLInputElement>('simMissingCheck');
        if (chk) chk.checked = !!p.missing;
        runTrialCalc();
      };
    });
  }

  /* ==================== 地域档位编辑弹窗 ==================== */
  function openBandEditor(bandId: string | null = null) {
    const mode = profile().mode;
    const old = bandId ? findBand(bandId) : null;
    const isCityDirect = mode === 'city';
    const boxes = cityNames
      .map((city) => {
        const owner = currentBands().find((b) => b.cities.includes(city));
        return `<label><input type="checkbox" name="city" value="${esc(city)}" ${old?.cities.includes(city) ? 'checked' : ''}>${esc(city)}${owner && owner.id !== bandId ? ` <small>(${esc(owner.name)})</small>` : ''}</label>`;
      })
      .join('');

    openDialog(
      old ? '编辑地域档位' : '新增地域档位',
      `
      <div class="fields-grid">
        <label class="field">
          <span>档位名称<span class="req">*</span></span>
          <input id="bandName" name="name" maxlength="20" ${isCityDirect ? 'readonly' : ''} value="${esc(old?.name ?? '')}" aria-describedby="bandNameErr">
          <span class="field-msg error" id="bandNameErr" hidden></span>
        </label>
        <label class="field">
          <span>档位系数（可在公式中引用）</span>
          <input name="factor" type="number" step="0.01" min="0" max="99" required value="${old?.factor ?? 1}">
        </label>
      </div>
      ${
        isCityDirect
          ? ''
          : `<div style="margin-top:16px">
        <div style="font-weight:600;margin-bottom:4px">包含城市（对象主体所在城市）</div>
        <div class="secondary">勾选已归属其他档位的城市将自动移入本档位。</div>
        <div class="checks">${boxes}</div>
        <div class="field-msg error inline-error" id="bandCitiesErr" hidden></div>
      </div>`
      }`,
      '保存档位',
      () => {
        clearFormError();
        const nameInput = byId<HTMLInputElement>('bandName');
        const nameErr = byId<HTMLElement>('bandNameErr');
        const citiesErr = byId<HTMLElement>('bandCitiesErr');
        nameInput?.removeAttribute('aria-invalid');
        if (nameErr) {
          nameErr.hidden = true;
          nameErr.textContent = '';
        }
        if (citiesErr) {
          citiesErr.hidden = true;
          citiesErr.textContent = '';
        }
        const fd = new FormData(form);
        const name = String(fd.get('name') ?? '').trim();
        const factor = Number(fd.get('factor'));
        const cities = isCityDirect && old ? old.cities : fd.getAll('city').map(String);
        if (!name || currentBands().some((b) => b.id !== bandId && b.name === name)) {
          nameInput?.setAttribute('aria-invalid', 'true');
          if (nameErr) {
            nameErr.textContent = name ? '已有同名档位，请换一个名称。' : '请输入档位名称。';
            nameErr.hidden = false;
          }
          nameInput?.focus();
          return;
        }
        if (!cities.length) {
          if (citiesErr) {
            citiesErr.textContent = '请至少勾选一个包含城市。';
            citiesErr.hidden = false;
          }
          return;
        }
        const changed: GeoBand = { id: bandId ?? 'band_' + genId(), name, factor, cities };
        const nextList = currentBands().map((b) =>
          b.id === bandId ? changed : { ...b, cities: b.cities.filter((c) => !cities.includes(c)) },
        );
        if (!old) nextList.push(changed);
        if (updateProfile({ bands: { ...profile().bands, [mode]: nextList } })) {
          dialog.close();
          render();
          showNotice('地域档位模板已更新');
        }
      },
      'narrow',
    );
  }

  /* ==================== 内部路由分发与全局事件 ==================== */
  function render() {
    const curRoute = route;
    if (curRoute.view === 'lists') {
      renderPriceLists();
      return;
    }

    if (curRoute.plId) setActivePriceList(curRoute.plId);
    if (!activePriceList()) {
      route = { view: 'lists' };
      renderPriceLists();
      return;
    }

    if (curRoute.view === 'rules') {
      const targetServiceId = curRoute.serviceId;
      const found = clientServices().find((s) => s.id === targetServiceId);
      if (found) {
        activeService = found;
        currentGroup = found.group;
        renderDetail();
        return;
      }
      route = { view: 'catalog', plId: activePriceList()?.id, group: currentGroup };
      renderCatalog();
      return;
    }

    if (curRoute.view === 'bands') {
      const targetGroup = curRoute.group;
      if (targetGroup && domains.some((d) => d.categories.includes(targetGroup))) {
        currentGroup = targetGroup;
      }
      renderBandsPage();
      return;
    }

    if (curRoute.view === 'catalog') {
      const targetGroup = curRoute.group;
      if (targetGroup && domains.some((d) => d.categories.includes(targetGroup))) {
        currentGroup = targetGroup;
      }
      renderCatalog();
    }
  }

  function closeListDisclosure(disclosure: HTMLDetailsElement) {
    disclosure.open = false;
    disclosure.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
  }

  const onDocKeydown = (event: KeyboardEvent) => {
    const disclosure = root.querySelector<HTMLDetailsElement>('.pl-page details[name="pl-disclosures"][open]');
    if (event.key === 'Escape' && disclosure) closeListDisclosure(disclosure);
  };
  const onDocClickCapture = (event: Event) => {
    const disclosure = root.querySelector<HTMLDetailsElement>('.pl-page details[name="pl-disclosures"][open]');
    if (disclosure && !disclosure.contains(event.target as Node)) disclosure.open = false;
  };
  document.addEventListener('keydown', onDocKeydown);
  document.addEventListener('click', onDocClickCapture, true);

  const onMainChange = (e: Event) => {
    const el = e.target as HTMLSelectElement;
    if (el.id === 'schemeSelect' && updateProfile({ mode: el.value as SchemeMode })) {
      render();
      showNotice('已切换地域划分方案');
    }
  };
  mainEl.addEventListener('change', onMainChange);

  const onMainClick = (e: Event) => {
    const target = e.target as HTMLElement;
    const navLink = target.closest<HTMLElement>('[data-nav-lists], [data-nav-group]');
    if (navLink) {
      e.preventDefault();
      if ('navLists' in navLink.dataset) {
        navigate({ view: 'lists' });
      } else if (navLink.dataset.navGroup) {
        navigate({ view: 'catalog', plId: activePriceList()?.id, group: navLink.dataset.navGroup });
      }
      return;
    }

    const btn = target.closest<HTMLButtonElement>('button');
    if (!btn) return;
    if (btn.id === 'newPriceListBtn' || btn.id === 'emptyNewPlBtn') {
      openPriceListModal();
      return;
    }
    if (btn.dataset.openPl) {
      setActivePriceList(btn.dataset.openPl);
      navigate({ view: 'catalog', plId: btn.dataset.openPl, group: '医院拜访' });
      return;
    }
    const moreDisclosure = btn.closest<HTMLDetailsElement>('.pl-more');
    if (moreDisclosure) closeListDisclosure(moreDisclosure);
    if (btn.dataset.copyPl) {
      openPriceListModal(btn.dataset.copyPl);
      return;
    }
    if (btn.dataset.delPl) {
      openDeletePriceList(btn.dataset.delPl);
      return;
    }
    if ('backLists' in btn.dataset) {
      navigate({ view: 'lists' });
      return;
    }

    if (btn.dataset.domain) {
      const d = btn.dataset.domain;
      if (collapsedDomains.has(d)) collapsedDomains.delete(d);
      else collapsedDomains.add(d);
      renderTree();
      return;
    }
    if (btn.dataset.group) {
      navigate({ view: 'catalog', plId: activePriceList()?.id, group: btn.dataset.group });
      return;
    }
    if (btn.dataset.service || btn.dataset.jump) {
      navigate({ view: 'rules', plId: activePriceList()?.id, serviceId: (btn.dataset.service || btn.dataset.jump)! });
      return;
    }
    if ('back' in btn.dataset) {
      navigate({ view: 'catalog', plId: activePriceList()?.id, group: currentGroup });
      return;
    }
    if (btn.id === 'goBands') {
      navigate({ view: 'bands', plId: activePriceList()?.id, group: currentGroup });
      return;
    }
    if (btn.id === 'resetDemo') {
      const priceLists = makeInitialPriceLists();
      if (!saveDB({ priceLists, activeListId: priceLists[0].id }, false)) return;
      listFilter = { scope: '', keyword: '', dateFrom: '', dateTo: '' };
      navigate({ view: 'lists' });
      showNotice('已恢复初始演示数据');
      return;
    }
    if (btn.dataset.standard && activeService) {
      const r = rulesOf(activeService.id).find((rule) => rule.id === btn.dataset.standard);
      if (r) setStandard(activeService, r);
      return;
    }
    if ('unsetStandard' in btn.dataset && activeService) {
      setStandard(activeService, null);
      return;
    }
    if (btn.id === 'newServiceBtn') {
      openNewService();
      return;
    }
    if (btn.id === 'addRuleBtn' || 'emptyAdd' in btn.dataset) {
      openRuleEditor(null);
      return;
    }
    if (btn.id === 'editFallbackBtn') {
      openFallbackEditor();
      return;
    }

    if (btn.id === 'modeUniformBtn' && activeService) {
      if (pricingModeOf(activeService.id) === 'uniform') return;
      const s = activeService;
      const { specific, fallback } = splitRules(rulesOf(s.id));
      const applySwitch = () => {
        const std = standardFor(s.group);
        const nextStandards = { ...(profile().standards ?? {}) };
        if (std && std.service.id === s.id && specific.some((r) => r.id === std.rule.id)) {
          delete nextStandards[s.group];
        }
        const nextModes: Record<string, PricingMode> = { ...(profile().serviceModes ?? {}), [s.id]: 'uniform' };
        const ok = updateProfile({
          serviceModes: nextModes,
          standards: nextStandards,
          rules: { ...profile().rules, [s.id]: [fallback] },
        });
        if (ok) {
          render();
          showNotice('已切换为「统一计价」模式');
          if (!hasConfiguredPrice(fallback)) openFallbackEditor();
        }
      };
      if (specific.length > 0) {
        openDialog(
          '切换为统一计价',
          `
          <div class="warn-box">
            <strong>防误切确认</strong>
            <span>当前已配置 <b>${specific.length} 条</b>特定条件规则；切换为「统一计价」后将清空这些条件规则，所有业务单统一按单一价格/公式计价。</span>
          </div>`,
          '确认切换',
          () => {
            dialog.close();
            applySwitch();
          },
          'narrow',
        );
      } else {
        applySwitch();
      }
      return;
    }

    if (btn.id === 'modeConditionalBtn' && activeService) {
      if (pricingModeOf(activeService.id) === 'conditional') return;
      if (setPricingMode(activeService.id, 'conditional')) {
        render();
        showNotice('已切换为「按条件差异化计价」，原统一价已保留为底部默认兜底价');
      }
      return;
    }

    if (btn.id === 'openTrial') {
      openTrialModal();
      return;
    }
    if (btn.id === 'newBandBtn') {
      openBandEditor(null);
      return;
    }
    if (btn.dataset.editBand) {
      openBandEditor(btn.dataset.editBand);
      return;
    }

    if (btn.dataset.quickFx !== undefined) {
      const idx = Number(btn.dataset.quickFx);
      const side = btn.dataset.side as 'pub' | 'priv';
      const service = clientServices().find((s) => s.id === btn.dataset.for);
      if (!service) return;
      const list = rulesOf(service.id);
      const curCfg = list[idx]?.[side];
      const initExpr = curCfg?.mode === 'formula' ? curCfg.expr : '';
      openFormulaModal(service, side, initExpr, (newExpr) => {
        const next = structuredClone(list);
        next[idx][side] = { mode: 'formula', expr: newExpr };
        if (setServiceRules(service.id, next)) {
          render();
          showNotice((side === 'pub' ? '对公' : '对私') + '公式已更新');
        }
      });
      return;
    }

    if (btn.dataset.ruleAct && activeService) {
      const idx = Number(btn.dataset.idx);
      const act = btn.dataset.ruleAct;
      if (act === 'edit') {
        openRuleEditor(idx, false);
        return;
      }
      if (act === 'copy') {
        openRuleEditor(idx, true);
        return;
      }
      if (act === 'del') {
        const { specific, fallback } = splitRules(rulesOf(activeService.id));
        const targetRule = specific[idx];
        if (!targetRule) return;
        if (profile().standards?.[activeService.group]?.ruleId === targetRule.id) {
          showNotice('该规则已设为当前大类的发包标准价，请先取消选用后再删除', 'warn');
          return;
        }
        const bands = currentBands();
        openDialog(
          '删除特定条件规则',
          `<p>确定删除条件为「${esc(renderConditionPlain(targetRule.filters, bands))}」的这条规则？删除后，原本命中该条件的业务单将自动交由下方「默认兜底规则」接管。</p>`,
          '确认删除',
          () => {
            const nextSpecific = specific.filter((_, i) => i !== idx);
            if (setServiceRules(activeService!.id, [...nextSpecific, fallback])) {
              dialog.close();
              render();
              showNotice('特定条件规则已删除');
            }
          },
          'narrow',
        );
      }
    }
  };
  mainEl.addEventListener('click', onMainClick);

  /* ==================== 适用品种悬浮浮层（对齐品种授权 VarietyNames） ==================== */
  const productsPopover = document.createElement('div');
  productsPopover.className = 'pl-products-popover';
  productsPopover.setAttribute('role', 'tooltip');
  productsPopover.hidden = true;
  root.append(productsPopover);

  let popoverHideTimer: ReturnType<typeof setTimeout> | null = null;
  let activeHoverTrigger: HTMLElement | null = null;

  function cancelPopoverHide() {
    if (popoverHideTimer) {
      clearTimeout(popoverHideTimer);
      popoverHideTimer = null;
    }
  }

  function hideProductsPopover() {
    cancelPopoverHide();
    productsPopover.hidden = true;
    activeHoverTrigger = null;
  }

  function scheduleHideProductsPopover() {
    cancelPopoverHide();
    popoverHideTimer = setTimeout(hideProductsPopover, 120);
  }

  function placeProductsPopover(anchor: HTMLElement) {
    const GAP = 6;
    const EDGE = 8;
    const TOP_EDGE = 64;
    const MAX_H = 360;
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    productsPopover.style.maxHeight = 'none';
    productsPopover.style.left = '0px';
    const below = vh - r.bottom - EDGE;
    const above = r.top - TOP_EDGE;
    const wanted = Math.min(productsPopover.offsetHeight, MAX_H) + GAP;
    const up = wanted > below && above > below;
    productsPopover.style.left = `${Math.max(EDGE, Math.min(r.left, vw - EDGE - productsPopover.offsetWidth))}px`;
    productsPopover.style.transformOrigin = up ? 'bottom center' : 'top center';
    productsPopover.style.maxHeight = `${Math.min(MAX_H, Math.max(0, (up ? above : below) - GAP))}px`;
    if (up) {
      productsPopover.style.top = 'auto';
      productsPopover.style.bottom = `${vh - r.top + GAP}px`;
    } else {
      productsPopover.style.bottom = 'auto';
      productsPopover.style.top = `${r.bottom + GAP}px`;
    }
  }

  function showProductsPopover(trigger: HTMLElement) {
    const plId = trigger.dataset.plProductsHover;
    if (!plId) return;
    const pl = findPriceList(plId);
    const lines = productHoverLinesOf(pl);
    if (!lines.length) return;
    cancelPopoverHide();
    activeHoverTrigger = trigger;
    productsPopover.innerHTML = `
      <div class="pl-products-popover-inner">
        <div class="pl-products-popover-head">共 ${lines.length} 个品种</div>
        ${lines.map((line) => `<div class="pl-products-popover-item">${esc(line)}</div>`).join('')}
      </div>`;
    productsPopover.hidden = false;
    placeProductsPopover(trigger);
  }

  const onMainMouseOver = (e: MouseEvent) => {
    const trigger = (e.target as HTMLElement).closest<HTMLElement>('[data-pl-products-hover]');
    if (!trigger) return;
    if (trigger === activeHoverTrigger && !productsPopover.hidden) {
      cancelPopoverHide();
      return;
    }
    showProductsPopover(trigger);
  };

  const onMainMouseOut = (e: MouseEvent) => {
    const trigger = (e.target as HTMLElement).closest<HTMLElement>('[data-pl-products-hover]');
    if (!trigger) return;
    const related = e.relatedTarget as Node | null;
    if (related && (trigger.contains(related) || productsPopover.contains(related))) return;
    scheduleHideProductsPopover();
  };

  const onMainFocusIn = (e: FocusEvent) => {
    const trigger = (e.target as HTMLElement).closest<HTMLElement>('[data-pl-products-hover]');
    if (trigger) showProductsPopover(trigger);
  };

  const onMainFocusOut = (e: FocusEvent) => {
    const trigger = (e.target as HTMLElement).closest<HTMLElement>('[data-pl-products-hover]');
    if (!trigger) return;
    const related = e.relatedTarget as Node | null;
    if (related && productsPopover.contains(related)) return;
    hideProductsPopover();
  };

  const onPopoverMouseEnter = () => cancelPopoverHide();
  const onPopoverMouseLeave = (e: MouseEvent) => {
    const related = e.relatedTarget as Node | null;
    if (related && activeHoverTrigger?.contains(related)) return;
    scheduleHideProductsPopover();
  };

  const onPopoverKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !productsPopover.hidden) {
      hideProductsPopover();
    }
  };

  const onWindowScrollOrResize = (e: Event) => {
    if (productsPopover.hidden) return;
    if (e.type === 'scroll' && e.target instanceof Node && productsPopover.contains(e.target)) return;
    if (e.type === 'resize' && activeHoverTrigger && document.contains(activeHoverTrigger)) {
      placeProductsPopover(activeHoverTrigger);
      return;
    }
    hideProductsPopover();
  };

  mainEl.addEventListener('mouseover', onMainMouseOver);
  mainEl.addEventListener('mouseout', onMainMouseOut);
  mainEl.addEventListener('focusin', onMainFocusIn);
  mainEl.addEventListener('focusout', onMainFocusOut);
  productsPopover.addEventListener('mouseenter', onPopoverMouseEnter);
  productsPopover.addEventListener('mouseleave', onPopoverMouseLeave);
  document.addEventListener('keydown', onPopoverKeydown, true);
  window.addEventListener('scroll', onWindowScrollOrResize, true);
  window.addEventListener('resize', onWindowScrollOrResize);

  render();

  return {
    destroy() {
      if (noticeTimer) clearTimeout(noticeTimer);
      hideProductsPopover();
      productsPopover.remove();
      document.removeEventListener('keydown', onDocKeydown);
      document.removeEventListener('click', onDocClickCapture, true);
      document.removeEventListener('keydown', onPopoverKeydown, true);
      window.removeEventListener('scroll', onWindowScrollOrResize, true);
      window.removeEventListener('resize', onWindowScrollOrResize);
      mainEl.removeEventListener('change', onMainChange);
      mainEl.removeEventListener('click', onMainClick);
      mainEl.removeEventListener('mouseover', onMainMouseOver);
      mainEl.removeEventListener('mouseout', onMainMouseOut);
      mainEl.removeEventListener('focusin', onMainFocusIn);
      mainEl.removeEventListener('focusout', onMainFocusOut);
      if (dialog.open) dialog.close();
      if (fxDialog.open) fxDialog.close();
    },
  };
}
