/**
 * @file JSLAB library render submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_EXECUTION } = require('./jslab-execution');

/**
 * Class for JSLAB render submodule.
 */
class PRDC_JSLAB_LIB_RENDER {

  /**
   * Initializes a new instance of the render submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
  }

  /**
   * Debounces a function, ensuring it's only invoked once at the beginning of consecutive calls during the wait period.
   * @param {Function} func - The function to debounce.
   * @param {number} wait - The period to wait before allowing another call, in milliseconds.
   * @returns {Function} The debounced function.
   */
  debounceIn(func, wait) {
    return this._debounce(func, wait, true, false);
  }

  /**
   * Debounces a function, calling it at the first and last of consecutive calls during the wait period.
   * @param {Function} func - The function to debounce.
   * @param {number} wait - The period to wait before allowing another call, in milliseconds.
   * @returns {Function} The debounced function.
   */
  debounceInOut(func, wait) {
    return this._debounce(func, wait, true, true);
  }

  /**
   * Debounces a function, ensuring it's only invoked once at the end of consecutive calls during the wait period.
   * @param {Function} func - The function to debounce.
   * @param {number} wait - The period to wait before allowing another call, in milliseconds.
   * @returns {Function} The debounced function.
   */
  debounceOut(func, wait) {
    return this._debounce(func, wait, false, true);
  }

  /**
   * Keeps one active draw, one timer and at most one trailing call per render callback.
   * @param {Function} func Callback to run.
   * @param {number} wait Cooldown in milliseconds.
   * @param {boolean} leading Whether to run at the start of a burst.
   * @param {boolean} trailing Whether to retain the latest call during a burst.
   * @returns {Function} Callback that can be reused after workspace cleanup.
   */
  _debounce(func, wait, leading, trailing) {
    if(wait > 0x7fffffff) throw new RangeError('Render cooldown exceeds 2147483647 milliseconds.');
    const { jsl } = this;
    const { execution, setTimeout: schedule = setTimeout, clearTimeout: cancel = clearTimeout } = jsl.inter || {};
    let burst;

    const report = async (state, error) => {
      if(state.generation !== execution?.generation) return;
      try {
        const evaluator = jsl.inter?.eval;
        if(evaluator) await evaluator.reportAsyncError(error);
        else console.error(error);
      } catch(report_error) {
        console.error(report_error);
      }
    };
    const invoke = (state, receiver, args, scheduled) => {
      try {
        const result = Reflect.apply(func, receiver, args);
        const completion = PRDC_JSLAB_EXECUTION.callbackCompletion(result, jsl._Promise || Promise);
        if(completion) {
          state.running = true;
          const settled = () => {
            state.running = false;
            if(jsl.ready && !jsl.no_stats && state.generation === execution?.generation) {
              jsl._scheduleActivityWorkspaceRefresh();
            }
            try {
              finish(state);
            } catch(error) {
              void report(state, error);
            }
          };
          void completion.then(settled, error => {
            settled();
            return report(state, error);
          });
        }
      } catch(error) {
        if(!scheduled) throw error;
        void report(state, error);
      }
    };

    const release = state => {
      if(burst !== state) return;
      burst = undefined;
      state.args = state.receiver = undefined;
      state.unregister?.();
      if(state.timer !== undefined) cancel(state.timer);
    };
    const finish = state => {
      if(burst !== state || state.running || state.timer !== undefined) return;
      if(state.generation === execution?.generation && state.args) scheduleTick(state);
      else release(state);
    };
    const scheduleTick = state => {
      try {
        const timer = schedule(() => {
          if(burst !== state) return;
          state.timer = undefined;
          if(state.running && state.generation === execution?.generation) return;
          if(state.generation !== execution?.generation || !state.args) {
            release(state);
            return;
          }
          const { receiver, args } = state;
          state.args = state.receiver = undefined;
          // A leading callback keeps its cooldown when trailing user code reenters.
          if(leading && !scheduleTick(state)) return;
          invoke(state, receiver, args, true);
          finish(state);
        }, wait);
        if(burst !== state) {
          if(timer !== undefined) cancel(timer);
          return false;
        }
        state.timer = timer;
        if(state.generation !== execution?.generation) {
          release(state);
          return false;
        }
        return true;
      } catch(error) {
        release(state);
        throw error;
      }
    };
    return function(...args) {
      const generation = execution?.generation;
      if(burst && burst.generation !== generation) release(burst);
      if(burst) {
        if(trailing) {
          burst.args = args;
          burst.receiver = this;
        }
        return;
      }
      const state = burst = { generation };
      state.unregister = jsl.addForCleanup?.(state, () => release(state));
      if(!leading) {
        state.args = args;
        state.receiver = this;
      }
      if(scheduleTick(state) && leading) invoke(state, this, args, false);
    };
  }
}

exports.PRDC_JSLAB_LIB_RENDER = PRDC_JSLAB_LIB_RENDER;
