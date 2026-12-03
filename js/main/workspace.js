/**
 * @file JSLAB workspace module
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_DOM } = require('../other-shared/dom');

/**
 * Class for JSLAB workspace.
 */
class PRDC_JSLAB_WORKSPACE {

  /**
   * Initializes the workspace, setting up the UI component and event listeners for workspace interactions.
   * @param {object} win The window object representing the owning window controller.
   */
  constructor(win) {
    var obj = this;
    this.win = win;

    this.data = [];
    this.search = '';
    this.workspace_cont = document.getElementById('workspace');
    this.search_input = document.getElementById('workspace-search');
    this.context_menu = document.getElementById('workspace-context-menu');
    this.context_menu_inspect = document.getElementById('workspace-context-inspect');
    this.context_variable = undefined;

    // Workspace clear button click
    $('#workspace-options .clear').click(function() {
      obj.win.eval.evalCommand('clear');
    });

    // Workspace search input
    if(this.search_input) {
      this.search_input.addEventListener('input', function() {
        obj.search = this.value.trim().toLowerCase();
        obj.updateWorkspace();
      });

      this.search_input.addEventListener('keydown', function(e) {
        if(e.key === 'Escape') {
          if(this.value.length) {
            this.value = '';
            obj.search = '';
            obj.updateWorkspace();
            e.preventDefault();
          }
        }
      });
    }

    if(this.context_menu_inspect) {
      this.context_menu_inspect.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        obj.inspectSelectedVariable();
      });
    }

    document.addEventListener('click', event => PRDC_JSLAB_DOM.dismissContextMenu(obj, event));

    document.addEventListener('keydown', function(e) {
      if(e.key === 'Escape') {
        obj.hideContextMenu();
      }
    });

    if(this.workspace_cont) {
      this.workspace_cont.addEventListener('scroll', function() {
        obj.hideContextMenu();
      });
    }
  }

  /**
   * Updates the workspace with new data, refreshing the display of variables and their values.
   * @param {Array} data The data to be displayed in the workspace, typically an array of variable information.
   * @returns {void}
   */
  setWorkspace(data) {
    if(this.data.length === data.length && this.data.every((row, index) => {
      const next = data[index];
      return row.length === next.length && row.every((value, column) => Object.is(value, next[column]));
    })) {
      return;
    }
    const previous = this.data;
    this.data = data;
    this.updateWorkspace(previous);
  }

  /**
   * Refreshes the workspace display based on the current data, updating the layout and content of the workspace area.
   * @param {Array} [previous] Snapshot previously rendered in the table.
   * @returns {void}
   */
  updateWorkspace(previous) {
    const table = $('#workspace .table')[0];
    if(!this.search && previous?.length === this.data.length &&
        previous.every((row, index) => row[0] === this.data[index][0])) {
      for(let index = 0; index < this.data.length; index++) {
        const values = this.data[index];
        for(let column = 1; column < 3; column++) {
          if(!Object.is(values[column], previous[index][column])) {
            table.children[index].children[column].textContent = String(values[column] ?? '');
          }
        }
      }
      return;
    }
    const existing = new Map(Array.from(table.children, row => [row.getAttribute('variable'), row]));
    const widths = this.win.panels.workspace_columns.cells_size.map(size => size + '%');
    const visible_rows = [];
    for(const values of this.data) {
      const texts = [values[0], values[1], values[2]].map(value => String(value ?? ''));
      if(this.search && !texts.join(' ').toLowerCase().includes(this.search)) {
        continue;
      }
      const variable = texts[0];
      const row = existing.get(variable) || this._createRow(variable);
      existing.delete(variable);
      for(let index = 0; index < texts.length; index++) {
        const cell = row.children[index];
        if(cell.style.width !== widths[index]) cell.style.width = widths[index];
        if(cell.textContent !== texts[index]) cell.textContent = texts[index];
      }
      visible_rows.push(row);
    }
    if(existing.has(this.context_variable)) this.hideContextMenu();
    for(const row of existing.values()) row.remove();

    let position = table.firstElementChild;
    for(const row of visible_rows) {
      if(row !== position) table.insertBefore(row, position);
      position = row.nextElementSibling;
    }
  }

  /**
   * Creates the cells and actions for one workspace variable.
   * @param {string} variable Workspace variable name.
   * @returns {HTMLElement} Workspace table row.
   */
  _createRow(variable) {
    const row = document.createElement('div');
    row.setAttribute('variable', variable);
    row.className = 'row';
    row.onclick = () => {
      const input = this.win.command_window.code_input;
      input.setValue(variable);
      input.focus();
      input.setCursor(input.lineCount(), 0);
    };
    row.ondblclick = () => this.win.eval.evalCommand(variable);
    row.oncontextmenu = event => {
      event.preventDefault();
      event.stopPropagation();
      this.openContextMenu(variable, event.clientX, event.clientY);
    };
    for(let index = 1; index <= 3; index++) {
      const cell = document.createElement('div');
      cell.className = 'col col-' + index;
      row.appendChild(cell);
    }
    return row;
  }

  /**
   * Opens workspace row context menu at cursor position.
   * @param {string} variable Variable name.
   * @param {number} left Cursor X in viewport.
   * @param {number} top Cursor Y in viewport.
   * @returns {void}
   */
  openContextMenu(variable, left, top) {
    if(!this.context_menu || !variable) {
      return;
    }
    this.context_variable = variable;
    PRDC_JSLAB_DOM.openContextMenu(this.context_menu, left, top);
  }

  /**
   * Hides workspace row context menu.
   * @returns {void}
   */
  hideContextMenu() {
    if(this.context_menu) {
      this.context_menu.style.display = 'none';
    }
    this.context_variable = undefined;
  }

  /**
   * Runs variable inspection command for selected workspace variable.
   * @returns {void}
   */
  inspectSelectedVariable() {
    if(!this.context_variable) {
      this.hideContextMenu();
      return;
    }

    var cmd = 'inspectVariable(' + JSON.stringify(this.context_variable) + ')';
    this.hideContextMenu();

    if(this.win.command_window &&
      typeof this.win.command_window.evalCommandPreserveInput === 'function') {
      this.win.command_window.evalCommandPreserveInput(cmd);
    } else {
      this.win.eval.evalCommand(cmd);
    }
  }
}

exports.PRDC_JSLAB_WORKSPACE = PRDC_JSLAB_WORKSPACE;
