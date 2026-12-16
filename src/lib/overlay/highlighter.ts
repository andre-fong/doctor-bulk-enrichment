const HIGHLIGHT_HOST_ID = 'mde-highlight-host';

export class OverlayHighlighter {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private layer: HTMLDivElement | null = null;
  private currentItems: Element[] = [];
  private currentNext: Element | null = null;
  private active = false;

  private boundRedraw = () => this.redraw();

  show(items: Element[], nextEl: Element | null): void {
    this.currentItems = items;
    this.currentNext = nextEl;
    if (!this.active) {
      this.mount();
      window.addEventListener('scroll', this.boundRedraw, true);
      window.addEventListener('resize', this.boundRedraw);
      this.active = true;
    }
    this.redraw();
  }

  clear(): void {
    this.active = false;
    this.currentItems = [];
    this.currentNext = null;
    window.removeEventListener('scroll', this.boundRedraw, true);
    window.removeEventListener('resize', this.boundRedraw);
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.shadow = null;
      this.layer = null;
    }
  }

  private mount(): void {
    const existing = document.getElementById(HIGHLIGHT_HOST_ID);
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = HIGHLIGHT_HOST_ID;
    host.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:2147483645;margin:0;padding:0;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .mde-box {
        position: fixed;
        border: 2px solid #0d9488;
        background: rgba(20, 184, 166, 0.08);
        border-radius: 4px;
        box-sizing: border-box;
        pointer-events: none;
      }
      .mde-badge {
        position: absolute;
        top: -10px;
        left: -2px;
        background: #0f766e;
        color: #fff;
        font: 600 10px/1.2 ui-sans-serif, system-ui, sans-serif;
        padding: 2px 5px;
        border-radius: 3px;
        white-space: nowrap;
      }
      .mde-next {
        position: fixed;
        border: 2px dashed #d97706;
        background: rgba(245, 158, 11, 0.12);
        border-radius: 4px;
        box-sizing: border-box;
        pointer-events: none;
      }
      .mde-next-badge {
        position: absolute;
        top: -12px;
        right: -2px;
        background: #b45309;
        color: #fff;
        font: 700 10px/1.2 ui-sans-serif, system-ui, sans-serif;
        padding: 2px 6px;
        border-radius: 3px;
      }
    `;

    const layer = document.createElement('div');
    shadow.appendChild(style);
    shadow.appendChild(layer);
    (document.body ?? document.documentElement).appendChild(host);

    this.host = host;
    this.shadow = shadow;
    this.layer = layer;
  }

  private redraw(): void {
    if (!this.layer) return;
    this.layer.replaceChildren();

    this.currentItems.forEach((el, idx) => {
      if (!el.isConnected) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const box = document.createElement('div');
      box.className = 'mde-box';
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;

      const badge = document.createElement('span');
      badge.className = 'mde-badge';
      badge.textContent = `#${idx + 1}`;
      box.appendChild(badge);
      this.layer!.appendChild(box);
    });

    if (this.currentNext && this.currentNext.isConnected) {
      const rect = this.currentNext.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const box = document.createElement('div');
        box.className = 'mde-next';
        box.style.left = `${rect.left}px`;
        box.style.top = `${rect.top}px`;
        box.style.width = `${rect.width}px`;
        box.style.height = `${rect.height}px`;

        const badge = document.createElement('span');
        badge.className = 'mde-next-badge';
        badge.textContent = 'NEXT';
        box.appendChild(badge);
        this.layer.appendChild(box);
      }
    }
  }
}
