import {
  generalizeRelativeSelector,
  generalizeSelectorFromClicks,
  generalizeSingleSelector,
} from '../dom/selector-generalizer';
import { extractCleanText, queryAllDeep } from '../dom/traverse';
import type { PickerMode } from '../types/messages';
import type { DetailFieldOverrides, DetailMode, SiteProfile } from '../types/profile';
import { CORE_FIELDS, type CoreFieldName } from '../types/schema';
import { OverlayHighlighter } from './highlighter';

const PICKER_HOST_ID = 'mde-picker-host';

function appendMetaRow(
  parent: HTMLElement,
  label: string,
  value: string,
  asCode = false
): void {
  const row = document.createElement('div');
  const strong = document.createElement('strong');
  strong.textContent = label;
  row.appendChild(strong);
  row.appendChild(document.createTextNode(' '));
  if (asCode) {
    const code = document.createElement('code');
    code.textContent = value;
    row.appendChild(code);
  } else {
    row.appendChild(document.createTextNode(value));
  }
  parent.appendChild(row);
}

type ListStep = 'pick-item-1' | 'pick-item-2' | 'pick-trigger' | 'pick-next' | 'confirm';

export interface PickerCallbacks {
  onComplete: (profile: SiteProfile) => void;
  onCancel: () => void;
}

export class VisualElementPicker {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private hoverBox: HTMLDivElement | null = null;
  private panelEl: HTMLDivElement | null = null;
  private highlighter = new OverlayHighlighter();

  private mode: PickerMode = 'list';
  private listStep: ListStep = 'pick-item-1';
  private activeFieldTarget: 'detailRoot' | CoreFieldName = 'Name';

  private clickedItems: Element[] = [];
  private itemSelector = '';
  private triggerSelector = '';
  private nextSelector = '';
  private detailMode: DetailMode = 'auto';
  private detailRootSelector = '';
  private fieldOverrides: DetailFieldOverrides = {};
  private existingProfile?: SiteProfile;
  private callbacks?: PickerCallbacks;

  private boundMouseMove = (e: MouseEvent) => this.handleMouseMove(e);
  private boundClick = (e: MouseEvent) => this.handleClick(e);
  private boundKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.cancel();
    }
  };

  start(mode: PickerMode, callbacks: PickerCallbacks, existingProfile?: SiteProfile): void {
    this.stop(false);
    this.mode = mode;
    this.callbacks = callbacks;
    this.existingProfile = existingProfile;

    this.clickedItems = [];
    this.itemSelector = existingProfile?.itemSelector ?? '';
    this.triggerSelector = existingProfile?.triggerSelector ?? '';
    this.nextSelector = existingProfile?.nextSelector ?? '';
    this.detailMode = existingProfile?.detailMode ?? 'auto';
    this.detailRootSelector = existingProfile?.detailRootSelector ?? '';
    this.fieldOverrides = { ...(existingProfile?.fieldOverrides ?? {}) };
    this.listStep = 'pick-item-1';
    this.activeFieldTarget = 'Name';

    this.mount();
    document.addEventListener('mousemove', this.boundMouseMove, true);
    document.addEventListener('click', this.boundClick, true);
    document.addEventListener('keydown', this.boundKeyDown, true);
    this.renderPanel();
  }

  stop(notifyCancel = false): void {
    document.removeEventListener('mousemove', this.boundMouseMove, true);
    document.removeEventListener('click', this.boundClick, true);
    document.removeEventListener('keydown', this.boundKeyDown, true);
    this.highlighter.clear();
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.shadow = null;
      this.hoverBox = null;
      this.panelEl = null;
    }
    if (notifyCancel) {
      this.callbacks?.onCancel();
    }
  }

  private cancel(): void {
    this.stop(true);
  }

  private mount(): void {
    const existing = document.getElementById(PICKER_HOST_ID);
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = PICKER_HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .mde-hover {
        position: fixed;
        border: 2px solid #2563eb;
        background: rgba(37, 99, 235, 0.14);
        border-radius: 4px;
        pointer-events: none;
        display: none;
        box-sizing: border-box;
      }
      .mde-panel {
        position: fixed;
        top: 12px;
        right: 12px;
        width: 310px;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 10px;
        padding: 12px;
        font: 12px/1.4 ui-sans-serif, system-ui, sans-serif;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
        pointer-events: auto;
      }
      .mde-title {
        font-weight: 700;
        font-size: 13px;
        color: #5eead4;
        margin-bottom: 6px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .mde-desc {
        color: #cbd5e1;
        margin-bottom: 10px;
      }
      .mde-meta {
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 6px 8px;
        margin-bottom: 10px;
        font-size: 11px;
        word-break: break-all;
      }
      .mde-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      button, select, input {
        font: inherit;
      }
      .mde-btn {
        border: 0;
        border-radius: 6px;
        padding: 6px 10px;
        cursor: pointer;
        font-weight: 600;
      }
      .mde-btn-primary { background: #0d9488; color: #fff; }
      .mde-btn-primary:hover { background: #0f766e; }
      .mde-btn-secondary { background: #334155; color: #f8fafc; }
      .mde-btn-secondary:hover { background: #475569; }
      .mde-btn-ghost { background: transparent; color: #94a3b8; border: 1px solid #475569; }
      .mde-input, .mde-select {
        width: 100%;
        box-sizing: border-box;
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 6px;
        padding: 5px 8px;
        margin-bottom: 8px;
      }
    `;

    const hoverBox = document.createElement('div');
    hoverBox.className = 'mde-hover';

    const panel = document.createElement('div');
    panel.className = 'mde-panel';

    shadow.appendChild(style);
    shadow.appendChild(hoverBox);
    shadow.appendChild(panel);
    (document.body ?? document.documentElement).appendChild(host);

    this.host = host;
    this.shadow = shadow;
    this.hoverBox = hoverBox;
    this.panelEl = panel;
  }

  private isInsidePicker(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false;
    return target === this.host || Boolean(this.host?.contains(target));
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.hoverBox) return;
    if (this.mode === 'list' && this.listStep === 'confirm') {
      this.hoverBox.style.display = 'none';
      return;
    }
    const target = e.target;
    if (!(target instanceof Element) || this.isInsidePicker(target)) {
      this.hoverBox.style.display = 'none';
      return;
    }
    const rect = target.getBoundingClientRect();
    this.hoverBox.style.display = 'block';
    this.hoverBox.style.left = `${rect.left}px`;
    this.hoverBox.style.top = `${rect.top}px`;
    this.hoverBox.style.width = `${rect.width}px`;
    this.hoverBox.style.height = `${rect.height}px`;
  }

  private handleClick(e: MouseEvent): void {
    const target = e.target;
    if (!(target instanceof Element) || this.isInsidePicker(target)) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (this.mode === 'list') {
      this.handleListPick(target);
    } else {
      this.handleDetailPick(target);
    }
  }

  private handleListPick(target: Element): void {
    if (this.listStep === 'pick-item-1') {
      this.clickedItems = [target];
      const { selector } = generalizeSelectorFromClicks(this.clickedItems, document);
      this.itemSelector = selector;
      this.updateLiveHighlights();
      this.listStep = 'pick-item-2';
      this.renderPanel();
      return;
    }

    if (this.listStep === 'pick-item-2') {
      this.clickedItems.push(target);
      const { selector } = generalizeSelectorFromClicks(this.clickedItems, document);
      this.itemSelector = selector;
      this.updateLiveHighlights();
      this.listStep = 'pick-trigger';
      this.renderPanel();
      return;
    }

    if (this.listStep === 'pick-trigger') {
      const matchedItems = this.itemSelector ? queryAllDeep(document, this.itemSelector) : [];
      const owningItem = matchedItems.find((item) => item === target || item.contains(target));
      if (owningItem) {
        this.triggerSelector = generalizeRelativeSelector(owningItem, target);
      } else {
        this.triggerSelector = generalizeSingleSelector(target, document);
      }
      this.listStep = 'pick-next';
      this.renderPanel();
      return;
    }

    if (this.listStep === 'pick-next') {
      this.nextSelector = generalizeSingleSelector(target, document);
      this.updateLiveHighlights();
      this.listStep = 'confirm';
      this.renderPanel();
    }
  }

  private handleDetailPick(target: Element): void {
    const selector = generalizeSingleSelector(target, document);
    if (this.activeFieldTarget === 'detailRoot') {
      this.detailRootSelector = selector;
    } else {
      this.fieldOverrides[this.activeFieldTarget] = selector;
    }
    this.highlighter.show([target], null);
    this.renderPanel();
  }

  private updateLiveHighlights(): void {
    const items = this.itemSelector ? queryAllDeep(document, this.itemSelector) : [];
    const nextEl = this.nextSelector ? queryAllDeep(document, this.nextSelector)[0] ?? null : null;
    this.highlighter.show(items, nextEl);
  }

  private buildProfile(nameInput?: string): SiteProfile {
    const url = new URL(window.location.href);
    return {
      id: this.existingProfile?.id ?? `prof_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: nameInput?.trim() || this.existingProfile?.name || `${url.hostname} Profile`,
      enabled: true,
      hostname: this.existingProfile?.hostname ?? url.hostname,
      pathPattern: this.existingProfile?.pathPattern ?? '*',
      itemSelector: this.itemSelector,
      triggerSelector: this.triggerSelector || undefined,
      nextSelector: this.nextSelector || undefined,
      detailMode: this.detailMode,
      detailRootSelector: this.detailRootSelector || undefined,
      fieldOverrides: this.fieldOverrides,
      updatedAt: new Date().toISOString(),
    };
  }

  private renderPanel(): void {
    if (!this.panelEl) return;
    const panel = this.panelEl;
    panel.replaceChildren();

    const title = document.createElement('div');
    title.className = 'mde-title';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = this.mode === 'list' ? 'Teach List Selectors' : 'Teach Detail Fields';
    title.appendChild(titleSpan);
    const closeBtn = document.createElement('button');
    closeBtn.className = 'mde-btn mde-btn-ghost';
    closeBtn.textContent = 'Cancel';
    closeBtn.onclick = () => this.cancel();
    title.appendChild(closeBtn);
    panel.appendChild(title);

    if (this.mode === 'list') {
      this.renderListStep(panel);
    } else {
      this.renderDetailStep(panel);
    }
  }

  private renderListStep(panel: HTMLDivElement): void {
    const matchCount = this.itemSelector ? queryAllDeep(document, this.itemSelector).length : 0;

    const desc = document.createElement('div');
    desc.className = 'mde-desc';
    const stepText: Record<ListStep, string> = {
      'pick-item-1': 'Step 1/4: Click the 1st doctor/result item on the page.',
      'pick-item-2': `Step 2/4: Click a 2nd result item to generalize (${matchCount} matched so far), or keep current.`,
      'pick-trigger': 'Step 3/4: Click the name/link that opens a doctor profile, or choose Auto-detect.',
      'pick-next': 'Step 4/4: Click the "Next" pagination button, or Skip for single-page directories.',
      confirm: 'Review & save this Site Profile.',
    };
    desc.textContent = stepText[this.listStep];
    panel.appendChild(desc);

    if (this.itemSelector) {
      const meta = document.createElement('div');
      meta.className = 'mde-meta';
      appendMetaRow(meta, `Items (${matchCount}):`, this.itemSelector, true);
      if (this.triggerSelector) {
        appendMetaRow(meta, 'Trigger:', this.triggerSelector, true);
      }
      if (this.nextSelector) {
        appendMetaRow(meta, 'Next:', this.nextSelector, true);
      }
      panel.appendChild(meta);
    }

    const actions = document.createElement('div');
    actions.className = 'mde-actions';

    if (this.listStep === 'pick-item-2') {
      const keepBtn = document.createElement('button');
      keepBtn.className = 'mde-btn mde-btn-primary';
      keepBtn.textContent = `Keep (${matchCount} matched)`;
      keepBtn.onclick = () => {
        this.listStep = 'pick-trigger';
        this.renderPanel();
      };
      actions.appendChild(keepBtn);
    }

    if (this.listStep === 'pick-trigger') {
      const autoBtn = document.createElement('button');
      autoBtn.className = 'mde-btn mde-btn-secondary';
      autoBtn.textContent = 'Auto-detect inside item';
      autoBtn.onclick = () => {
        this.triggerSelector = '';
        this.listStep = 'pick-next';
        this.renderPanel();
      };
      actions.appendChild(autoBtn);
    }

    if (this.listStep === 'pick-next') {
      const skipBtn = document.createElement('button');
      skipBtn.className = 'mde-btn mde-btn-secondary';
      skipBtn.textContent = 'Skip (single page)';
      skipBtn.onclick = () => {
        this.nextSelector = '';
        this.listStep = 'confirm';
        this.renderPanel();
      };
      actions.appendChild(skipBtn);
    }

    if (this.listStep === 'confirm') {
      const nameInput = document.createElement('input');
      nameInput.className = 'mde-input';
      nameInput.value = this.existingProfile?.name ?? `${window.location.hostname} Profile`;
      nameInput.placeholder = 'Profile Name';
      panel.appendChild(nameInput);

      const modeSelect = document.createElement('select');
      modeSelect.className = 'mde-select';
      const modes: Array<[DetailMode, string]> = [
        ['auto', 'Detail Mode: Auto Detect'],
        ['background-tab', 'Detail Mode: Background Tab (<a href>)'],
        ['spawned-tab', 'Detail Mode: JS-Spawned New Tab'],
        ['spa-route', 'Detail Mode: Same-Tab SPA Route'],
        ['modal', 'Detail Mode: In-Page Modal / Accordion'],
        ['postback', 'Detail Mode: Full-Page Postback'],
      ];
      for (const [val, lbl] of modes) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        if (val === this.detailMode) opt.selected = true;
        modeSelect.appendChild(opt);
      }
      modeSelect.onchange = () => {
        this.detailMode = modeSelect.value as DetailMode;
      };
      panel.appendChild(modeSelect);

      const saveBtn = document.createElement('button');
      saveBtn.className = 'mde-btn mde-btn-primary';
      saveBtn.textContent = 'Save Profile';
      saveBtn.onclick = () => {
        const profile = this.buildProfile(nameInput.value);
        this.stop(false);
        this.callbacks?.onComplete(profile);
      };
      actions.appendChild(saveBtn);
    }

    panel.appendChild(actions);
  }

  private renderDetailStep(panel: HTMLDivElement): void {
    const desc = document.createElement('div');
    desc.className = 'mde-desc';
    desc.textContent = 'Select a target field below, then click the matching element on this profile page.';
    panel.appendChild(desc);

    const fieldSelect = document.createElement('select');
    fieldSelect.className = 'mde-select';

    const rootOpt = document.createElement('option');
    rootOpt.value = 'detailRoot';
    rootOpt.textContent = 'Detail Root Container (optional)';
    if (this.activeFieldTarget === 'detailRoot') rootOpt.selected = true;
    fieldSelect.appendChild(rootOpt);

    for (const f of CORE_FIELDS) {
      const opt = document.createElement('option');
      opt.value = f;
      const bound = this.fieldOverrides[f] ? ' ✓' : '';
      opt.textContent = `${f}${bound}`;
      if (this.activeFieldTarget === f) opt.selected = true;
      fieldSelect.appendChild(opt);
    }

    fieldSelect.onchange = () => {
      this.activeFieldTarget = fieldSelect.value as 'detailRoot' | CoreFieldName;
      this.renderPanel();
    };
    panel.appendChild(fieldSelect);

    const currentSel =
      this.activeFieldTarget === 'detailRoot'
        ? this.detailRootSelector
        : this.fieldOverrides[this.activeFieldTarget] ?? '';
    const sampleEl = currentSel ? queryAllDeep(document, currentSel)[0] : undefined;
    const sampleVal = sampleEl ? extractCleanText(sampleEl).slice(0, 80) : '';

    const meta = document.createElement('div');
    meta.className = 'mde-meta';
    if (currentSel) {
      appendMetaRow(meta, 'Selector:', currentSel, true);
      appendMetaRow(meta, 'Preview:', sampleVal || '(empty)', false);
    } else {
      const emptyRow = document.createElement('div');
      emptyRow.textContent = 'No selector picked yet for this field.';
      meta.appendChild(emptyRow);
    }
    panel.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'mde-actions';

    if (currentSel) {
      const clearBtn = document.createElement('button');
      clearBtn.className = 'mde-btn mde-btn-secondary';
      clearBtn.textContent = 'Clear Field';
      clearBtn.onclick = () => {
        if (this.activeFieldTarget === 'detailRoot') this.detailRootSelector = '';
        else delete this.fieldOverrides[this.activeFieldTarget];
        this.renderPanel();
      };
      actions.appendChild(clearBtn);
    }

    const saveBtn = document.createElement('button');
    saveBtn.className = 'mde-btn mde-btn-primary';
    saveBtn.textContent = 'Save Detail Overrides';
    saveBtn.onclick = () => {
      const profile = this.buildProfile();
      this.stop(false);
      this.callbacks?.onComplete(profile);
    };
    actions.appendChild(saveBtn);

    panel.appendChild(actions);
  }
}
