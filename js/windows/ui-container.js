/**
 * @file JSLAB shared UI panels and tabs
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

let tab_id = 0;

/**
 * Renders layout containers in a Figure window or a Live Script section.
 */
class PRDC_JSLAB_UI_CONTAINER {
  /**
   * @param {Document} document Owning document.
   * @param {Object} layout Container definition.
   * @param {Function} [listen] Listener registration for the owning runtime.
   * @param {Function} [onLayoutChange] Notifies the editor when the visible tab changes.
   */
  constructor(document, layout, listen = (target, type, callback) => target.addEventListener(type, callback), onLayoutChange) {
    const { type, title } = layout;
    this.layout = layout;
    this.onLayoutChange = onLayoutChange;
    this.element = document.createElement('div');
    this.element.className = 'ui-layout ui-layout-' + type;
    this.content = document.createElement('div');
    this.content.className = type === 'tabgroup' ? 'ui-tab-content' : 'ui-layout-controls';
    if(type === 'panel') {
      this.element.classList.add('ui', 'group');
      if(title) {
        const heading = document.createElement('div');
        heading.className = 'ui group-title';
        heading.textContent = title;
        this.element.setAttribute('role', 'group');
        this.element.setAttribute('aria-label', title);
        this.element.appendChild(heading);
      }
    } else if(type === 'tabgroup') {
      this.tabs = new Set();
      this.names = document.createElement('div');
      this.names.className = 'ui tab-names';
      this.names.setAttribute('role', 'tablist');
      if(title) this.names.setAttribute('aria-label', title);
      this.element.appendChild(this.names);
    } else {
      const id = 'jslab-ui-tab-' + ++tab_id;
      this.element.classList.add('ui', 'tab');
      this.element.id = id + '-content';
      this.element.setAttribute('role', 'tabpanel');
      this.element.setAttribute('aria-labelledby', id);
      this.button = document.createElement('button');
      this.button.className = 'ui tab-name';
      this.button.type = 'button';
      this.button.id = id;
      this.button.textContent = title;
      this.button.setAttribute('role', 'tab');
      this.button.setAttribute('aria-controls', id + '-content');
      listen(this.button, 'click', () => this.group?.select(this));
      listen(this.button, 'keydown', event => this.group?._moveTab(this, event));
    }
    this.element.appendChild(this.content);
  }

  /** Registers a tab while retaining the current selection. */
  addTab(tab) {
    if(this.tabs.has(tab)) return;
    tab.close();
    this.tabs.add(tab);
    tab.group = this;
    this.names.appendChild(tab.button);
    this.select(this.selected || tab);
  }

  /** Shows a tab and updates keyboard focus order. */
  select(selected) {
    const changed = this.selected && this.selected !== selected;
    this.selected = selected;
    for(const tab of this.tabs) {
      const active = selected === tab;
      tab.element.classList.toggle('active', active);
      tab.button.classList.toggle('active', active);
      tab.button.setAttribute('aria-selected', String(active));
      tab.button.tabIndex = active ? 0 : -1;
    }
    if(changed) this.onLayoutChange?.();
  }

  /** Handles the standard horizontal tab-list shortcuts. */
  _moveTab(tab, event) {
    const tabs = [...this.tabs];
    const index = tabs.indexOf(tab);
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    }[event.key];
    if(next === undefined) return;
    event.preventDefault();
    this.select(tabs[next]);
    tabs[next].button.focus();
  }

  /** Removes a tab from its header when the tab output is retired. */
  close() {
    const group = this.group;
    if(!group) return;
    this.group = undefined;
    group.tabs.delete(this);
    this.button.remove();
    if(group.selected === this) group.select(group.tabs.values().next().value);
  }
}

exports.PRDC_JSLAB_UI_CONTAINER = PRDC_JSLAB_UI_CONTAINER;
