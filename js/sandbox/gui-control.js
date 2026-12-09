/**
 * @file JSLAB workspace UI control definitions
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Validates workspace options and creates serializable control state.
 * @param {Object} options Control definition.
 * @param {Function} callback Workspace callback.
 * @param {string} invalidMessage Localized validation error.
 * @returns {Object} Control state.
 */
function defineControl(options, callback, invalidMessage) {
  const { label, style, multiline, multiple } = options || {};
  const requested = style ?? options?.type ?? 'button';
  const type = ({
    pushbutton: 'button', popupmenu: 'dropdown', radiobutton: 'radio',
    edit: multiline ? 'textarea' : 'text'
  })[requested] ?? (style === 'text' ? 'label' : requested);
  if(!['slider', 'number', 'checkbox', 'dropdown', 'button', 'text', 'textarea',
      'togglebutton', 'radio', 'listbox', 'label'].includes(type) ||
      typeof label !== 'string' || !label.trim() ||
      (callback !== undefined && (type === 'label' || typeof callback !== 'function'))) {
    throw new Error(invalidMessage);
  }
  const control = { type, label };
  if(type === 'slider' || type === 'number') {
    control.min = options.min ?? (type === 'slider' ? 0 : undefined);
    control.max = options.max ?? (type === 'slider' ? 100 : undefined);
    control.step = options.step ?? (type === 'slider' ? 1 : 'any');
    if((control.min !== undefined && !Number.isFinite(control.min)) ||
        (control.max !== undefined && !Number.isFinite(control.max)) ||
        (control.min > control.max) ||
        (control.step !== 'any' && (!Number.isFinite(control.step) || control.step <= 0))) {
      throw new Error(invalidMessage);
    }
    control.value = options.value ?? control.min ?? Math.min(0, control.max ?? 0);
  } else if(['dropdown', 'listbox', 'radio'].includes(type)) {
    if(!Array.isArray(options.choices) || !options.choices.length ||
        options.choices.some(value => typeof value !== 'string' && !Number.isFinite(value)) ||
        new Set(options.choices).size !== options.choices.length) {
      throw new Error(invalidMessage);
    }
    control.choices = [...options.choices];
    if(type === 'listbox' && multiple) control.multiple = true;
    control.value = options.value ?? (control.multiple ? [control.choices[0]] : control.choices[0]);
  } else {
    control.value = ({
      checkbox: options.value ?? false, togglebutton: options.value ?? false,
      text: options.value ?? '', textarea: options.value ?? '', label: options.value ?? label, button: null
    })[type];
  }
  if(!acceptsControlValue(control, control.value)) throw new Error(invalidMessage);
  if(control.multiple) control.value = [...control.value];
  return control;
}

/**
 * Checks an input against the declared control type and bounds.
 * @param {Object} control Published control.
 * @param {*} value Committed input.
 * @returns {boolean} Whether the value can be passed to user code.
 */
function acceptsControlValue(control, value) {
  switch(control.type) {
    case 'button': return value === null;
    case 'checkbox':
    case 'togglebutton': return typeof value === 'boolean';
    case 'listbox':
      if(control.multiple) {
        return Array.isArray(value) && value.every(item => control.choices.includes(item)) &&
          new Set(value).size === value.length;
      }
      return control.choices.includes(value);
    case 'radio':
    case 'dropdown': return control.choices.includes(value);
    case 'text':
    case 'textarea':
    case 'label': return typeof value === 'string';
    default: return Number.isFinite(value) && !(value < control.min || value > control.max);
  }
}

exports.defineControl = defineControl;
exports.acceptsControlValue = acceptsControlValue;
