/**
 * @file JSLAB Command Window debugger coordination
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */
const { isInternalDebugFrame } = require("../other-shared/debugger-frames");
const { PRDC_JSLAB_DEBUGGER_INSPECTOR } = require("../other-shared/debugger-inspector");
const { parseDebuggerCommand, executeDebuggerCommand } = require("../other-shared/debugger-commands");

/**
 * Owns Command Window debugging while the Editor renders controls and the call stack.
 */
class PRDC_JSLAB_COMMAND_WINDOW_DEBUGGER {

  /**
   * Initializes the debugger ui instance.
   * @param {*} win Win.
   * @param {*} ipc Ipc.
   */
  constructor(win, ipc) {
    this.win = win;
    this.ipc = ipc;
    this.state = { state: 'idle', frames: [] };
    this.frame_index = 0;
    this.inspector = new PRDC_JSLAB_DEBUGGER_INSPECTOR({
      currentString: id => language.currentString(id), token: () => this.scopeToken(),
      request: async (method, args) => {
        const reply = await this.ipc.invoke('JSLAB_DEBUGGER', method, { frame_index: this.frame_index, ...args });
        if(!reply.success) {
          throw Error(reply.error);
        }
        return reply.value;
      }, showInspector: model => win.command_window.showInspector(model)
    });

  }

  /**
   * Updates.
   * @param {*} state State.
   * @returns {void}
   */
  update(state) {
    const old = this.state;
    this.state = state;
    this.win.debug_paused = state.state === 'paused';
    if(state.state === 'paused' && (old.state !== 'paused' || old.revision !== state.revision || old.selected_target !== state.selected_target)) {
      this.frame_index = Number.isInteger(state.frame_index) ? state.frame_index : state.frames.findIndex(frame => !isInternalDebugFrame(frame));
      this.win.command_window.messageInternal(language.string(581));
      if(state.frames[this.frame_index] && !isInternalDebugFrame(state.frames[this.frame_index])) {
        this.ipc.send('EditorWindow', 'debug-location', state.frames[this.frame_index]);
      }
    }
    if(state.state !== 'paused') {
      this.frame_index = 0;
    }
    this._publish();
    this.refreshWorkspace();
    if(state.error) {
      this.win.command_window.warn(state.error);
    }
  }

  /**
   * Shares the selected paused frame with the tool window and existing editor.
   * @param {*} index
   * @param {*} [revision]
   * @returns {*}
   */
  selectFrame(index, revision = this.state.revision) {
    if(this.state.state !== 'paused' || revision !== this.state.revision || !this.state.frames[index] || isInternalDebugFrame(this.state.frames[index])) {
      return;
    }
    this.frame_index = index;
    const frame = this.state.frames[index];
    this.ipc.send('EditorWindow', 'debug-location', frame);
    this._publish();
    this.refreshWorkspace();
    return frame;
  }

  /**
   * Identifies the live selected frame; empty when its lexical scope has expired.
   * @returns {*}
   */
  scopeToken() {
    return this.win.debug_paused && this.frame_index >= 0 ? JSON.stringify([this.state.revision, this.state.selected_target || '', this.frame_index]) : '';
  }

  /**
   * Uses existing Workspace rows and restores the global view on resume.
   * @returns {Promise<void>}
   */
  async refreshWorkspace() {
    const token = this.scopeToken();
    const serial = this.workspace_serial = (this.workspace_serial || 0) + 1;
    const isCurrent = () => serial === this.workspace_serial && token === this.scopeToken();
    if(!token) {
      if(this.global_workspace) {
        this.win.workspace.setWorkspace(this.global_workspace);
        this.global_workspace = null;
      }
      return;
    }
    if(!this.global_workspace) {
      this.global_workspace = this.win.workspace.data;
    }
    if(Array.isArray(this.state.variables)) {
      this.win.workspace.setWorkspace(this.inspector.rows(this.state.variables));
      return;
    }
    try {
      const variables = new Map();
      for(const scope of this.state.frames[this.frame_index]?.scopes || []) {
        if(['global', 'with'].includes(scope.type) || !scope.object_id) {
          continue;
        }
        const result = await this.inspector.request('inspect_debug_object', { object_id: scope.object_id }, token);
        if(!isCurrent()) return;
        for(const item of result.properties || []) {
          if(!variables.has(item.name)) {
            variables.set(item.name, item);
          }
        }
      }
      if(isCurrent()) {
        this.win.workspace.setWorkspace(this.inspector.rows([...variables.values()]));
      }
    } catch(error) {
      if(isCurrent()) this.win.command_window.error(error.message);
    }
  }

  /**
   * Publishes.
   * @returns {void}
   */
  _publish() {
    this.ipc.send('DebuggerPane', 'state', { ...this.state, frame_index: this.frame_index });
  }

  /**
   * Handles command.
   * @param {string} method Method.
   * @param {*} [args] Args.
   * @returns {Promise<*>}
   */
  async command(method, args = {}) {
    const result = await this.ipc.invoke('JSLAB_DEBUGGER', method, args);
    if(!result.success) {
      this.win.command_window.error(result.error);
    }
    return result;
  }

  /**
   * Evaluates.
   * @param {*} expression Expression.
   * @returns {Promise<void>}
   */
  async evaluate(expression) {
    if(this.frame_index < 0) {
      this.win.command_window.error(language.currentString(619));
      return;
    }
    try {
      if(await this.inspector.handle(expression)) {
        await this.refreshWorkspace();
        return;
      }
    } catch(error) {
      this.win.command_window.error(error.message);
      return;
    }
    const result = await this.command('evaluate_debug_expression', { expression, frame_index: this.frame_index, allow_side_effects: true });
    if(result.success) {
      if(result.value.error) {
        this.win.command_window.error(result.value.error);
      } else {
        const value = result.value.value;
        this.win.command_window.message(result.value.preview ?? (value?.value !== undefined ? JSON.stringify(value.value) : value?.unserializable_value || value?.description || value?.type));
      }
    }
    await this.refreshWorkspace();
  }

  /**
   * Executes command.
   * @param {string} text Text.
   * @returns {Promise<void>}
   */
  async executeCommand(text) {
    try {
      const result = await executeDebuggerCommand(text, {
        frameIndex: () => this.frame_index,
        selectFrame: async index => {
          const result = await this.command('select_debug_frame', { frame_index: index });
          if(!result.success) {
            throw Error(result.error);
          }
          return this.selectFrame(index);
        },
        request: async (method, args) => {
          if(method === 'interrupt_execution') {
            this.ipc.send('SandboxWindow', 'interrupt-execution');
            return { requested: true };
          }
          const result = await this.command(method, args);
          if(!result.success) {
            throw Error(result.error);
          }
          return result.value;
        }
      });
      if(result.value !== undefined) {
        this.win.command_window.message(JSON.stringify(result.value));
      }
    } catch(error) {
      this.win.command_window.error(error.message);
    }
  }

  /**
   * Checks whether command.
   * @param {string} text Text.
   * @returns {boolean}
   */
  isCommand(text) {
    return !!parseDebuggerCommand(text);
  }
}
exports.PRDC_JSLAB_COMMAND_WINDOW_DEBUGGER = PRDC_JSLAB_COMMAND_WINDOW_DEBUGGER;
