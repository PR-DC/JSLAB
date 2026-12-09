/**
 * @file JSLAB shared UI controls
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

let radio_group = 0;

/**
 * Renders UI controls for a Figure window or a Live Script section.
 */
class PRDC_JSLAB_UI_CONTROL {
  /** Checks that a saved Live Script result describes a supported control. */
  static supports(control) {
    return typeof control?.label === 'string' &&
      ['button', 'togglebutton', 'checkbox', 'radio', 'label', 'text', 'textarea', 'number',
        'slider', 'dropdown', 'listbox'].includes(control.type) &&
      (!['radio', 'dropdown', 'listbox'].includes(control.type) || Array.isArray(control.choices)) &&
      (!control.multiple || Array.isArray(control.value));
  }

  /**
   * @param {Document} document Owning document, including managed Figure documents.
   * @param {Object} control Control definition.
   * @param {Function} onChange Handler for committed values.
   * @param {Function} [listen] Listener registration for the owning runtime.
   */
  constructor(document, control, onChange, listen = (target, type, callback) => target.addEventListener(type, callback)) {
    const { type, label } = control;
    const commit = value => {
      const result = onChange(value);
      if(result === false) this.update(this.control, true);
      return result;
    };
    if(type === 'radio') {
      this.element = document.createElement('fieldset');
      this.element.className = 'ui-control ui-control-radio';
      const legend = document.createElement('legend');
      legend.className = 'ui-control-label';
      legend.textContent = label;
      this.element.appendChild(legend);
      const name = 'jslab-ui-radio-' + ++radio_group;
      this.radios = control.choices.map(value => {
        const radio = this._check(document, 'radio', String(value));
        radio.input.name = name;
        this.element.appendChild(radio.element);
        listen(radio.input, 'change', () => radio.input.checked && commit(value));
        return radio.input;
      });
      return;
    }
    if(type === 'checkbox') {
      const checkbox = this._check(document, type, label);
      this.element = checkbox.element;
      this.input = checkbox.input;
      this.element.classList.add('ui-control');
      listen(this.input, 'change', () => commit(this.input.checked));
      return;
    }
    const button = type === 'button' || type === 'togglebutton';
    this.element = document.createElement(button || type === 'label' ? 'div' : 'label');
    this.element.className = 'ui-control ui-control-' + type;
    if(type === 'label') return;
    if(button) {
      this.input = document.createElement('button');
      this.input.type = 'button';
      this.input.className = type === 'button' ? 'ui blue' : 'ui';
      this.input.textContent = label;
      this.element.appendChild(this.input);
      listen(this.input, 'click', () => {
        if(type === 'button') return commit(null);
        const value = this.input.getAttribute('aria-pressed') !== 'true';
        this.input.setAttribute('aria-pressed', String(value));
        return commit(value);
      });
      return;
    }
    const caption = document.createElement('span');
    caption.className = 'ui-control-label';
    caption.textContent = label;
    this.element.appendChild(caption);
    this.input = this._field(document, control);
    if(type === 'slider') {
      const track = document.createElement('span');
      track.className = 'ui-control-slider-track';
      this.readout = document.createElement('output');
      track.append(this.input, this.readout);
      this.element.appendChild(track);
      listen(this.input, 'input', () => { this.readout.textContent = this.input.value; });
    } else {
      this.element.appendChild(this.input);
    }
    listen(this.input, 'change', () => {
      const value = this._readValue(control);
      if(value === undefined || !this.input.checkValidity() || (typeof value === 'number' && !Number.isFinite(value))) {
        this.update(this.control, true);
        return;
      }
      return commit(value);
    });
  }

  /** Uses the same checkmark markup as the application settings. */
  _check(document, type, caption) {
    const element = document.createElement('label');
    element.className = 'ui checkcont';
    const input = document.createElement('input');
    input.type = type;
    const indicator = document.createElement('span');
    indicator.className = 'checkmark';
    indicator.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = caption;
    element.append(input, indicator, text);
    return { element, input };
  }

  /** Builds an editable field or selection list. */
  _field(document, control) {
    const { type, choices, multiple } = control;
    if(type === 'dropdown' || type === 'listbox') {
      const select = document.createElement('select');
      select.className = 'ui';
      if(type === 'listbox') {
        select.size = Math.max(2, Math.min(choices.length, 4));
        select.multiple = Boolean(multiple);
      }
      this.options = choices.map((value, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = String(value);
        select.appendChild(option);
        return option;
      });
      return select;
    }
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    input.className = type === 'slider' ? 'ui slider' : 'ui';
    if(type === 'textarea') {
      input.rows = 2;
    } else {
      input.type = type === 'slider' ? 'range' : type;
      for(const name of ['min', 'max', 'step']) {
        if(control[name] !== undefined) input[name] = control[name];
      }
    }
    return input;
  }

  /** Reads a committed value using the workspace's declared choice values. */
  _readValue({ type, choices, multiple }) {
    if(multiple) return choices.filter((value, index) => this.options[index].selected);
    if(this.options) return choices[this.input.selectedIndex];
    if(type === 'number' || type === 'slider') return this.input.valueAsNumber;
    return this.input.value;
  }

  /** Shows the last value accepted by the workspace. */
  update(control, interactive, title = '') {
    this.control = control;
    const { type, value, choices, multiple } = control;
    if(type === 'label') {
      this.element.textContent = value;
      return;
    }
    if(this.radios) {
      this.radios.forEach((radio, index) => {
        radio.checked = choices[index] === value;
        radio.disabled = !interactive;
      });
    } else {
      if(type === 'checkbox') this.input.checked = value;
      else if(type === 'togglebutton') this.input.setAttribute('aria-pressed', String(value));
      else if(multiple) this.options.forEach((option, index) => { option.selected = value.includes(choices[index]); });
      else if(this.options) this.input.selectedIndex = choices.indexOf(value);
      else if(type !== 'button') this.input.value = value;
      if(this.readout) this.readout.textContent = this.input.value;
      this.input.disabled = !interactive;
    }
    this.element.title = interactive ? '' : title;
  }
}

exports.PRDC_JSLAB_UI_CONTROL = PRDC_JSLAB_UI_CONTROL;
