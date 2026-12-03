/**
 * @file JSLAB command history module
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


/**
 * Class for JSLAB command history.
 */
class PRDC_JSLAB_COMMAND_HISTORY {

  /**
   * Initializes the command history.
   * @param {object} win The window object representing the owning window controller.
   */
  constructor(win) {
    const { store } = win.platform;
    var obj = this;
    this.win = win;
    this.history_cont = document.getElementById('command-history');
    this.full_history = store.get('full_history') || [];
    this.history = this.full_history.filter(function(cmd) {
      return !cmd.startsWith('//');
    }).slice().reverse();

    this.N_history_max = Number(store.get('N_history_max'));
    if(!isFinite(this.N_history_max)) {
      this.setMaxSize(20);
    }

    this.renderHistory();

    // Append initialization command
    const init_cmd = `// JSLAB ${this.win.app.version}, ${new Date()} [${this.win.app.user}]`;
    this.updateHistory(init_cmd);

    // History clear button click
    const clear_button = document.querySelector('#command-history-options .clear');
    if(clear_button) {
      clear_button.addEventListener('click', function() {
        obj.clearHistory();
      });
    }

    // Event delegation for command interactions
    this.history_cont.addEventListener('click', function(e) {
      if(e.target && !e.target.classList.contains('comment')) {
        obj.selectCommand(e.target.textContent);
      }
    });

    this.history_cont.addEventListener('dblclick', function(e) {
      if(e.target && !e.target.classList.contains('comment')) {
        obj.evalSelectedCommand(e.target.textContent);
      }
    });
  }

  /**
   * Renders the entire history efficiently using DocumentFragment.
   * @returns {void}
   */
  renderHistory() {
    this.history_cont.innerHTML = '';
    const fragment = document.createDocumentFragment();

    this.full_history.forEach((cmd) => {
      const div = document.createElement('div');
      if(cmd.startsWith('//')) {
        div.classList.add('comment');
      }
      div.textContent = cmd.replace(/\\/g, '\\\\');
      fragment.appendChild(div);
    });

    this.history_cont.appendChild(fragment);
    this.scrollToBottom();
  }

  /**
   * Adds a command to the history, updating the UI and internal storage accordingly.
   * @param {string} cmd The command to be added to the history.
   * @returns {void}
   */
  updateHistory(cmd) {
    if(this.full_history.length >= this.N_history_max) {
      this.full_history.shift();
      if(this.history_cont.firstChild) {
        this.history_cont.removeChild(this.history_cont.firstChild);
      }
    }

    const div = document.createElement('div');
    if(cmd.startsWith('//')) {
      div.classList.add('comment');
    } else {
      this.history.unshift(cmd);
    }
    div.textContent = cmd;
    this.history_cont.appendChild(div);
    this.full_history.push(cmd);

    this.scrollToBottom();
    this.saveHistory();
  }

  /**
   * Scrolls the history container to the bottom.
   * @returns {void}
   */
  scrollToBottom() {
    this.history_cont.scrollTop = this.history_cont.scrollHeight;
  }

  /**
   * Selects a command from the history, placing it in the command input for potential modification and re-execution.
   * @param {string} cmd The command to select.
   * @returns {void}
   */
  selectCommand(cmd) {
    const code_input = this.win.command_window.code_input;
    code_input.setValue(cmd);
    code_input.focus();
    code_input.setCursor(code_input.lineCount(), 0);
  }

  /**
   * Evaluates a selected command from the history, directly executing it without modification.
   * @param {string} cmd The command to evaluate.
   * @returns {void}
   */
  evalSelectedCommand(cmd) {
    this.win.eval.evalCommand(cmd);
  }

  /**
   * Clears the command history.
   * @returns {void}
   */
  clearHistory() {
    this.full_history = [];
    this.history = [];
    this.history_cont.innerHTML = '';
    this.saveHistory();
  }

  /**
   * Saves the current history to storage asynchronously.
   * @returns {void}
   */
  saveHistory() {
    const { store } = this.win.platform;
    store.set('full_history', this.full_history);
  }

  /**
   * Sets the maximum number of commands to retain in the history.
   * @param {number} N - The desired maximum number of history entries
   * @returns {void}
   */
  setMaxSize(N) {
    const { store } = this.win.platform;
    N = Number(N);
    if(!Number.isFinite(N)) {
      N = 20;
    }
    if(N < 5) {
      N = 5;
    }
    this.N_history_max = N;
    $('#settings-container .N-history-max').val(N);
    while(this.full_history.length > this.N_history_max) {
      this.full_history.shift();
      if(this.history_cont.firstChild) {
        this.history_cont.removeChild(this.history_cont.firstChild);
      }
    }
    this.history = this.full_history.filter(function(cmd) {
      return !cmd.startsWith('//');
    }).slice().reverse();
    store.set('N_history_max', this.N_history_max);
    this.saveHistory();
  }
}

exports.PRDC_JSLAB_COMMAND_HISTORY = PRDC_JSLAB_COMMAND_HISTORY;
