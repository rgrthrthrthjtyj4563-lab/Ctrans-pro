// 新建 / 复制价目表宽版弹框：内联双栏品种选择器 + 实时名称预览
import {
  matchPriceProduct,
  specNoteOf,
  specRowsOf,
  type PriceProduct,
} from './productBinding';
import type { PriceListProfile } from './data';

export interface PriceListModalDeps {
  dialog: HTMLDialogElement;
  byId: <T extends HTMLElement = HTMLElement>(id: string) => T | null;
  esc: (s: unknown) => string;
  products: PriceProduct[];
  allPriceLists: () => PriceListProfile[];
  findPriceList: (id: string) => PriceListProfile | null | undefined;
  occupiedProductNames: () => Map<string, string>;
  productOf: (id: string) => PriceProduct | undefined;
  productLabel: (id: string) => string;
  openDialog: (
    title: string,
    bodyHTML: string,
    submitText: string,
    onSubmit: () => void,
    sizeClass?: string,
  ) => void;
  showFormError: (msg: string) => void;
  clearFormError: () => void;
  onCancelClose: () => void;
  buildBaseData: (
    initFrom: string,
    source: PriceListProfile | null,
  ) => Pick<PriceListProfile, 'mode' | 'bands' | 'rules' | 'customServices' | 'standards'>;
  createAndSave: (
    payload: {
      name: string;
      scope: 'general' | 'products';
      products: string[];
      baseData: Pick<PriceListProfile, 'mode' | 'bands' | 'rules' | 'customServices' | 'standards'>;
    },
    options: { isCopy: boolean; goEditAfterSave: boolean },
  ) => boolean;
}

export function openPriceListCreateModal(
  deps: PriceListModalDeps,
  targetId: string | null = null,
): void {
  const {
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
    onCancelClose,
    buildBaseData,
    createAndSave,
  } = deps;

  const source = targetId ? findPriceList(targetId) ?? null : null;
  if (targetId && !source) return;
  const isCopy = Boolean(source);

  let scope: 'general' | 'products' = 'products';
  let pickedProducts: string[] = [];
  let initFrom = isCopy && source ? source.id : '__std__';
  let searchKw = '';
  let productError = '';

  const title = isCopy ? '复制价目表' : '新建价目表';
  const submitLabel = isCopy ? '复制并编辑价目' : '创建并编辑价目';

  function computePreviewName(selectedIds: string[]): string {
    if (scope === 'general') return '通用价目表';
    if (!selectedIds.length) return '待选择品种后自动生成';
    const lead = productOf(selectedIds[0])?.displayName ?? productLabel(selectedIds[0]);
    return (
      (selectedIds.length === 1 ? lead : `${lead}等${selectedIds.length}个品种`) + '价目表'
    );
  }

  openDialog(
    title,
    '<div id="plModalRoot" class="pl-modal-root"></div>',
    submitLabel,
    () => {
      clearFormError();
      if (scope === 'general' && allPriceLists().some((pl) => pl.scope === 'general')) {
        showFormError('已有通用价目表，请选择品种专用。');
        return;
      }
      // 占用判断按品种稳定 ID：同商品名的两款药 ID 不同，互不占用、互不串用
      const occupied = occupiedProductNames();
      const validProducts = PRODUCTS.filter(
        (p) => pickedProducts.includes(p.id) && !occupied.has(p.id),
      );
      if (scope === 'products' && !validProducts.length) {
        productError = '请至少在左侧勾选一个可用品种。';
        renderModal({ focusSearch: true });
        return;
      }

      const cleanName = computePreviewName(validProducts.map((p) => p.id));
      const baseData = buildBaseData(initFrom, source);
      const ok = createAndSave(
        {
          name: cleanName,
          scope,
          products: scope === 'products' ? validProducts.map((p) => p.id) : [],
          baseData,
        },
        { isCopy, goEditAfterSave: true },
      );
      if (ok) {
        dialog.close();
      }
    },
    'pl-create-dialog',
  );

  const foot = dialog.querySelector<HTMLElement>('.dlg-foot')!;
  const prevFootHTML = foot.innerHTML;
  foot.innerHTML = `
    <span class="foot-note" id="plModalFootNote"></span>
    <button type="button" data-close>取消</button>
    <button type="submit" class="primary" id="pt-v2-submit-btn">${submitLabel}</button>`;

  foot.querySelector<HTMLElement>('[data-close]')!.onclick = () => {
    onCancelClose();
    dialog.close();
  };

  const restoreFoot = () => {
    foot.innerHTML = prevFootHTML;
    foot.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
      btn.onclick = () => {
        onCancelClose();
        dialog.close();
      };
    });
    dialog.removeEventListener('close', restoreFoot);
  };
  dialog.addEventListener('close', restoreFoot);

  function updateFootNote(availableCount: number) {
    const note = byId('plModalFootNote');
    if (!note) return;
    if (scope === 'general') {
      note.textContent = `通用价目表将自动兜底覆盖当前 ${availableCount} 个未单独定价品种`;
    } else if (pickedProducts.length) {
      note.textContent = `已选 ${pickedProducts.length} 个品种 · 名称：${computePreviewName(pickedProducts)}`;
    } else {
      note.textContent = '请至少勾选 1 个适用品种';
    }
  }

  function renderModal(opts: { focusSearch?: boolean; preserveSearchSelection?: boolean } = {}) {
    const lists = allPriceLists();
    const hasGeneral = lists.some((pl) => pl.scope === 'general');
    const occupied = occupiedProductNames();
    const available = PRODUCTS.filter((p) => !occupied.has(p.id));
    const orderedProducts = [...available, ...PRODUCTS.filter((p) => occupied.has(p.id))];

    // 同步剔除不再可用的已选项
    pickedProducts = pickedProducts.filter((id) => !occupied.has(id) && Boolean(productOf(id)));

    const modalRoot = byId('plModalRoot')!;
    modalRoot.innerHTML = `
      ${
        isCopy && source
          ? `<div class="pl-copy-banner">
              <span class="pl-copy-banner-tag">复制来源</span>
              <strong>${esc(source.name)}</strong>
              <span class="pl-copy-banner-hint">将完整沿用该价目表的地域档位与计价规则</span>
            </div>`
          : ''
      }

      <div class="pl-top-grid">
        <div class="pl-form-field">
          <span class="pl-label">适用范围</span>
          <div class="seg" role="group" aria-label="适用范围">
            <button type="button" data-pl-scope="general" aria-pressed="${scope === 'general'}" class="${scope === 'general' ? 'active' : ''}" ${hasGeneral ? 'disabled' : ''}>通用价目表</button>
            <button type="button" data-pl-scope="products" aria-pressed="${scope === 'products'}" class="${scope === 'products' ? 'active' : ''}">品种专用</button>
          </div>
          <small class="pl-field-hint">${
            hasGeneral
              ? '当前企业已有通用价目表，可继续为指定品种单独定价。'
              : '通用价目表自动兜底覆盖未单独定价的全部品种。'
          }</small>
        </div>

        ${
          !isCopy
            ? `<div class="pl-form-field">
                <label for="plInitFrom" class="pl-label">初始价目模板</label>
                <select id="plInitFrom" name="initFrom">
                  <option value="__std__">预置标准价目</option>
                  ${lists.map((pl) => `<option value="${esc(pl.id)}">沿用 · ${esc(pl.name)}</option>`).join('')}
                  <option value="__blank__">空白价目（仅保留默认地域档位）</option>
                </select>
                <small class="pl-field-hint">创建后仍可按业务大类逐项微调规则与公式。</small>
              </div>`
            : `<div class="pl-form-field">
                <span class="pl-label">生成名称预览</span>
                <div class="pl-name-preview-inline" id="plNamePreviewInline">${esc(computePreviewName(pickedProducts))}</div>
                <small class="pl-field-hint">按所选适用品种自动命名，保存后可随时修改规则。</small>
              </div>`
        }
      </div>

      ${
        scope === 'general'
          ? `<section class="pl-general-panel" aria-label="通用价目表覆盖说明">
              <div class="pl-general-head">
                <div>
                  <div class="pl-general-title">通用价目表 · 自动兜底覆盖</div>
                  <p class="pl-general-desc">未配置专用价目表的品种均按此表执行，当前覆盖 <strong>${available.length}</strong> 个品种。</p>
                </div>
                <span class="tag green">名称：通用价目表</span>
              </div>
              ${
                available.length
                  ? `<div class="pl-general-chips">${available
                      .map((p) => `<span class="prod-tag auto" title="${esc(p.hoverName)}">${esc(p.displayName)}</span>`)
                      .join('')}</div>`
                  : `<p class="pl-general-empty">当前所有品种均已配置专用价目表；后续新增品种将自动归入此通用表。</p>`
              }
            </section>`
          : `<section class="pl-picker-section ${productError ? 'has-error' : ''}" aria-labelledby="plPickerLabel">
              <div class="pl-picker-header">
                <div class="pl-picker-title-row">
                  <label for="prodSearch" id="plPickerLabel" class="pl-label">适用品种 <span class="req">*</span></label>
                  <span class="pl-picker-summary" id="plPickerSummary">可选 ${available.length} / 共 ${PRODUCTS.length} 个品种</span>
                </div>
                ${
                  productError
                    ? `<span class="field-msg error" id="prodError" role="alert">${esc(productError)}</span>`
                    : ''
                }
              </div>

              <div class="pl-picker-grid">
                <!-- 左栏：搜索 + 可选品种列表 -->
                <div class="pl-picker-col pl-picker-source">
                  <search class="pl-picker-toolbar">
                    <input
                      type="search"
                      id="prodSearch"
                      name="prodSearch"
                      aria-label="搜索适用品种"
                      ${productError ? 'aria-invalid="true" aria-describedby="prodError"' : ''}
                      placeholder="搜索通用名、商品名、规格、包装或批准文号"
                      value="${esc(searchKw)}"
                      autocorrect="off"
                      autocapitalize="none"
                      spellcheck="false"
                      enterkeyhint="search"
                    >
                    <button type="button" id="pickMatches" class="soft sm">全选筛选结果</button>
                  </search>
                  <div class="pl-picker-list" id="prodScrollList" role="group" aria-label="可选品种列表">
                    ${orderedProducts
                      .flatMap((p) => {
                        const isOccupied = occupied.has(p.id);
                        const isChecked = pickedProducts.includes(p.id);
                        const occupiedBy = occupied.get(p.id) ?? '';
                        return specRowsOf(p).map(
                          (row) => `
                          <label class="pl-prod-row ${isChecked ? 'is-selected' : ''} ${isOccupied ? 'is-occupied' : ''}" data-row-text="${esc(row.searchText)}" data-prod-id="${esc(p.id)}">
                            <input
                              type="checkbox"
                              data-prod-pick="${esc(p.id)}"
                              ${isOccupied ? 'disabled' : ''}
                              ${isChecked ? 'checked' : ''}
                            >
                            <span class="pl-prod-main">
                              <span class="pl-prod-name">${esc(row.label)}</span>
                              ${
                                row.approvalNo
                                  ? `<span class="pl-prod-approval">${esc(row.approvalNo)}</span>`
                                  : ''
                              }
                            </span>
                            ${
                              isOccupied
                                ? `<span class="pl-prod-occupied" title="已配置于「${esc(occupiedBy)}」">已配置 · ${esc(occupiedBy)}</span>`
                                : isChecked
                                  ? `<span class="pl-prod-badge">已选</span>`
                                  : ''
                            }
                          </label>`,
                        );
                      })
                      .join('')}
                    <div id="noProdMatch" class="pl-no-match" hidden>未找到匹配的品种或规格，请调整搜索关键词</div>
                  </div>
                </div>

                <!-- 右栏：已选清单 + 生成名称预览 -->
                <div class="pl-picker-col pl-picker-selected">
                  <div class="pl-selected-head">
                    <span class="pl-selected-title">已选品种 <strong id="plPickedCount">${pickedProducts.length}</strong></span>
                    <button type="button" id="clearPicked" class="link danger" ${pickedProducts.length ? '' : 'disabled'}>清空</button>
                  </div>
                  <div class="pl-selected-body" id="plSelectedList"></div>
                  <div class="pl-preview-box">
                    <span class="pl-preview-label">将生成的价目表名称</span>
                    <strong class="pl-preview-name" id="plNamePreview">${esc(computePreviewName(pickedProducts))}</strong>
                  </div>
                </div>
              </div>

              <small class="pl-picker-footnote">按品种配置、不分规格：每行为一个品种的规格与文号，勾选任一行即选中整个品种（其下所有规格 / 包装一并适用）。保存后适用品种锁定，价格规则可继续维护。</small>
            </section>`
      }`;

    // 绑定适用范围切换
    modalRoot.querySelectorAll<HTMLButtonElement>('[data-pl-scope]').forEach((btn) => {
      btn.onclick = () => {
        scope = btn.dataset.plScope === 'general' ? 'general' : 'products';
        productError = '';
        renderModal();
        modalRoot.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      };
    });

    // 绑定初始价目下拉
    const initSel = byId<HTMLSelectElement>('plInitFrom');
    if (initSel) {
      initSel.value = initFrom;
      initSel.onchange = (e) => {
        initFrom = (e.target as HTMLSelectElement).value;
      };
    }

    updateFootNote(available.length);
    if (scope === 'general') return;

    const searchInput = byId<HTMLInputElement>('prodSearch')!;
    const listEl = byId<HTMLElement>('prodScrollList')!;
    const optionsEls = [...listEl.querySelectorAll<HTMLInputElement>('[data-prod-pick]')];
    const pickAllBtn = byId<HTMLButtonElement>('pickMatches')!;
    const clearBtn = byId<HTMLButtonElement>('clearPicked')!;
    const selectedListEl = byId<HTMLElement>('plSelectedList')!;
    const pickedCountEl = byId<HTMLElement>('plPickedCount')!;
    const namePreviewEl = byId<HTMLElement>('plNamePreview');
    const namePreviewInlineEl = byId<HTMLElement>('plNamePreviewInline');
    const summaryEl = byId<HTMLElement>('plPickerSummary');
    const noMatchEl = byId<HTMLElement>('noProdMatch');
    const pickerSection = modalRoot.querySelector<HTMLElement>('.pl-picker-section');

    function renderSelectedColumn() {
      pickedCountEl.textContent = String(pickedProducts.length);
      clearBtn.disabled = pickedProducts.length === 0;
      const preview = computePreviewName(pickedProducts);
      if (namePreviewEl) {
        namePreviewEl.textContent = preview;
        namePreviewEl.classList.toggle('is-placeholder', pickedProducts.length === 0);
      }
      if (namePreviewInlineEl) {
        namePreviewInlineEl.textContent = preview;
      }

      if (!pickedProducts.length) {
        selectedListEl.innerHTML = `
          <div class="pl-selected-empty">
            <span>暂未选择品种</span>
            <small>在左侧搜索并勾选需要单独定价的品种</small>
          </div>`;
      } else {
        selectedListEl.innerHTML = pickedProducts
          .map((id) => {
            const p = productOf(id);
            const name = p?.displayName ?? productLabel(id);
            const specNote = p ? specNoteOf(p) : '';
            return `
              <div class="pl-selected-item">
                <div class="pl-selected-item-info">
                  <span class="pl-selected-item-name" title="${esc(p?.hoverName ?? name)}">${esc(name)}</span>
                  ${specNote ? `<small class="pl-selected-item-spec" title="${esc(specNote)}">${esc(specNote)}</small>` : ''}
                </div>
                <button type="button" class="pl-selected-remove" data-remove-prod="${esc(id)}" aria-label="移除 ${esc(name)}">×</button>
              </div>`;
          })
          .join('');
      }
    }

    function syncRowStates() {
      const pickedSet = new Set(pickedProducts);
      optionsEls.forEach((box) => {
        const id = box.dataset.prodPick ?? '';
        const checked = !box.disabled && pickedSet.has(id);
        box.checked = checked;
        const row = box.closest<HTMLElement>('.pl-prod-row');
        if (!row) return;
        row.classList.toggle('is-selected', checked);
        const existingBadge = row.querySelector('.pl-prod-badge');
        if (checked && !box.disabled) {
          if (!existingBadge) {
            const badge = document.createElement('span');
            badge.className = 'pl-prod-badge';
            badge.textContent = '已选';
            row.append(badge);
          }
        } else {
          existingBadge?.remove();
        }
      });

      const visibleSelectable = optionsEls.filter(
        (box) => !box.disabled && !box.closest<HTMLElement>('.pl-prod-row')?.hidden,
      );
      pickAllBtn.disabled = !visibleSelectable.some((box) => !box.checked);

      if (pickedProducts.length && productError) {
        productError = '';
        byId('prodError')?.remove();
        pickerSection?.classList.remove('has-error');
        searchInput.removeAttribute('aria-invalid');
        searchInput.removeAttribute('aria-describedby');
      }

      renderSelectedColumn();
      updateFootNote(available.length);
    }

    function applyFilter() {
      const kw = searchInput.value.trim().toLowerCase();
      searchKw = searchInput.value;
      const visibleProductIds = new Set<string>();
      const visibleAvailableIds = new Set<string>();

      optionsEls.forEach((box) => {
        const row = box.closest<HTMLElement>('.pl-prod-row');
        if (!row) return;
        const id = box.dataset.prodPick ?? '';
        const product = productOf(id);
        const rowText = row.dataset.rowText ?? '';
        const matched =
          Boolean(product) &&
          (kw && rowText
            ? rowText.toLowerCase().includes(kw)
            : matchPriceProduct(product!, searchInput.value));
        row.hidden = !matched;
        if (matched) {
          visibleProductIds.add(id);
          if (!box.disabled) visibleAvailableIds.add(id);
        }
      });

      if (noMatchEl) {
        noMatchEl.hidden = visibleProductIds.size > 0;
      }
      if (summaryEl) {
        summaryEl.textContent = kw
          ? `匹配 ${visibleProductIds.size} 个品种（可选 ${visibleAvailableIds.size} 个）`
          : `可选 ${available.length} / 共 ${PRODUCTS.length} 个品种`;
      }
      syncRowStates();
    }

    searchInput.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
      }
    };

    searchInput.oninput = () => {
      applyFilter();
    };

    listEl.onchange = (e) => {
      const box = e.target as HTMLInputElement;
      const id = box.dataset.prodPick;
      if (!id || box.disabled) return;
      if (box.checked) {
        if (!pickedProducts.includes(id)) pickedProducts = [...pickedProducts, id];
      } else {
        pickedProducts = pickedProducts.filter((item) => item !== id);
      }
      syncRowStates();
    };

    selectedListEl.onclick = (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-remove-prod]');
      if (!btn) return;
      const id = btn.dataset.removeProd;
      if (!id) return;
      pickedProducts = pickedProducts.filter((item) => item !== id);
      syncRowStates();
    };

    pickAllBtn.onclick = () => {
      const toAdd = new Set<string>();
      optionsEls.forEach((box) => {
        if (!box.disabled && !box.closest<HTMLElement>('.pl-prod-row')?.hidden && box.dataset.prodPick) {
          toAdd.add(box.dataset.prodPick);
        }
      });
      for (const id of toAdd) {
        if (!pickedProducts.includes(id)) pickedProducts.push(id);
      }
      syncRowStates();
    };

    clearBtn.onclick = () => {
      pickedProducts = [];
      syncRowStates();
    };

    applyFilter();
    if (opts.focusSearch) {
      searchInput.focus();
      if (opts.preserveSearchSelection) {
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      }
    }
  }

  renderModal({ focusSearch: true });
}
