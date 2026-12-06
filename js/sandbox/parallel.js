/**
 * @file JSLAB library parallel submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_WORKER_FUNCTION } = require('./jslab-worker-function');

/**
 * Class for JSLAB parallel submodule.
 */
class PRDC_JSLAB_PARALLEL {

  /**
   * Constructs parallel submodule object with access to JSLAB's parallel functions.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.worker_pool = [];
    this.task_queue = [];
    this._queue_head = 0;
    this.task_sequence = 0;
    this.is_initialized = false;
  }

  /**
   * Retrieves the number of logical processors available.
   * @returns {number} Number of processors.
   */
  getProcessorsNum() {
    return this.jsl.inter.env.processors_number || 4;
  }

  /**
   * Generates the worker's internal script.
   * @param {Object} [context={}] Values installed in each worker.
   * @param {string} [setup_function_str] Setup function expression run before the worker accepts jobs.
   * @param {string} [initialization] Host initialization code for the worker.
   * @returns {string}
   */
  workerFunction(context = {}, setup_function_str = "", initialization = "") {
    return `
      const parallel_worker = self;
      const send_parallel_message = parallel_worker.postMessage.bind(parallel_worker);
      const error_to_string = String;
      const report_parallel_error = (error, id) => {
        let description;
        try {
          description = error_to_string(error?.stack || error);
        } catch(read_error) {
          description = 'An uninspectable value was thrown.';
        }
        send_parallel_message({ type: 'error', id, error: description });
      };
      try {
        ${initialization}
        const closeParallelWorker = parallel_worker.close.bind(parallel_worker);
        const WorkerFunction = Function;
        const worker_env = parallel_worker.jsl?.inter.env;
        const prepare_worker_source = worker_env?._prepareSource?.bind(worker_env);
        parallel_worker.close = () => {
          try {
            send_parallel_message({ type: 'closed' });
          } finally {
            closeParallelWorker();
          }
        };
        parallel_worker.addEventListener('message', async event => {
          if(event.data?.type !== 'execute') return;
          const { id, work_fun_str, args, work_source } = event.data;
          try {
            if(prepare_worker_source) await prepare_worker_source(work_source || work_fun_str);
            const work_function = new WorkerFunction('return (' + work_fun_str + '\\n)')();
            const result = await work_function(...args);
            send_parallel_message({ type: 'result', id, result });
          } catch(error) {
            report_parallel_error(error, id);
          }
        });

        Object.assign(parallel_worker, ${JSON.stringify(context)});
        const __setup = (${setup_function_str || 'null'}
        );
        if(typeof __setup === 'function') {
          await __setup.call(parallel_worker);
        }
        send_parallel_message({ type: 'ready' });
      } catch(error) {
        report_parallel_error(error);
      }
    `;
  }

  /**
   * Initializes the worker pool with the specified number of workers.
   * @param {number} num_workers - Number of workers to initialize.
   * @param {Object} [context={}] - Optional context to pass to the work_function.
   * @param {Function|String} [setup_function_str] - Optional setup function to execute on init.
   * @returns {void}
   */
  init(num_workers, context = {}, setup_function_str = "") {
    if(this.is_initialized) {
      return;
    }
    const setup = setup_function_str ? PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, setup_function_str) : '';
    this._preparePool(num_workers, context, setup);
    try {
      this._growPool(this._worker_capacity);
    } catch(error) {
      this.terminate();
      throw error;
    }
  }

  /**
   * Captures a pool's setup before starting its workers.
   * @param {number} num_workers Maximum worker count.
   * @param {Object} context Initial values for each worker.
   * @param {string} setup_function_str Setup function expression.
   * @returns {void}
   */
  _preparePool(num_workers, context, setup_function_str) {
    const execution = this.jsl.inter.execution;
    const generation = execution.generation;
    if(!Number.isSafeInteger(num_workers) || num_workers <= 0) {
      num_workers = this.getProcessorsNum();
    }

    const worker_script = `
      (async function() {
      ${this.workerFunction(context, setup_function_str, this.jsl.getWorkerInit())}
      })();
    `;

    if(this.jsl.inter.config.DEBUG_PARALLEL_WORKER_SETUP_FUN) {
      this.jsl._console.log(worker_script);
    }

    if(generation !== execution.generation) {
      throw Object.assign(new Error('Execution interrupted.'), { name: 'JslabInterrupted' });
    }
    this._worker_source = new Blob([worker_script], { type: 'application/javascript' });
    this._worker_capacity = num_workers;
    this.is_initialized = true;
  }

  /**
   * Starts additional workers with the existing pool configuration.
   * @param {number} demand Number of active and queued jobs to serve.
   * @returns {void}
   */
  _growPool(demand) {
    const target = Math.min(this._worker_capacity, demand);
    if(target <= this.worker_pool.length) return;
    try {
      this._worker_source_url ||= URL.createObjectURL(this._worker_source);
      while(this.worker_pool.length < target) {
        const worker = new Worker(this._worker_source_url);
        worker.pool_ready = false;
        this.worker_pool.push(worker);
        try {
          this.jsl.inter.execution.trackWorker(worker);
          worker.onmessage = event => {
            // The task protocol never consumes transferred ports.
            for(const port of event.ports || []) port.close();
            this._onWorkerMessage(worker, event.data);
          };
          worker.onerror = event => this._removeFailedWorker(worker, new Error(event.message));
          worker.onmessageerror = () => this._removeFailedWorker(worker, new Error('Could not deserialize parallel worker response.'));
          worker.onclose = () => this._onWorkerMessage(worker, { type: 'closed' });
          worker.pool_startup_timer = (this.jsl._setTimeout || setTimeout)(() => {
            worker.pool_startup_timer = undefined;
            if(!worker.pool_ready) this._removeFailedWorker(worker, new Error('Parallel worker initialization timed out.'));
          }, 30000);
        } catch(error) {
          this._removeFailedWorker(worker, error);
          throw error;
        }
      }
    } catch(error) {
      if(!this.worker_pool.length) this.terminate();
      else this._releaseWorkerSourceIfReady();
      throw error;
    }
  }

  /**
   * Assigns tasks from the queue to available workers.
   * @returns {void}
   */
  assignTasksToWorkers() {
    if(!this._queuedTaskCount()) return;
    for(const worker of this.worker_pool.slice()) {
      while(worker.pool_ready && !worker.task && this._queuedTaskCount()) {
        const task = this._takeQueuedTask();
        if(task.batch?.failure) {
          task.reject(task.batch.failure);
          continue;
        }
        worker.task = task;

        if(this.jsl.inter.config.DEBUG_PARALLEL_WORKER_WORK_FUN) {
          this.jsl._console.log(task);
        }

        try {
          worker.postMessage({
            type: 'execute',
            id: task.id,
            work_fun_str: task.work_function_str,
            work_source: task.batch?.work_function_str,
            args: task.args,
          });
        } catch(error) {
          if(error?.name !== 'DataCloneError') {
            this._removeFailedWorker(worker, error, false);
            break;
          }
          worker.task = undefined;
          task.reject(error);
        }
      }
    }
  }

  /**
   * Counts tasks that have yet to be dispatched.
   * @returns {number} Number of pending tasks.
   */
  _queuedTaskCount() {
    return this.task_queue.length - this._queue_head;
  }

  /**
   * Takes the oldest pending task and periodically compacts the queue.
   * @returns {Object} Next task to dispatch.
   */
  _takeQueuedTask() {
    const index = this._queue_head++;
    const task = this.task_queue[index];
    this.task_queue[index] = undefined;
    if(!this._queuedTaskCount()) {
      this.task_queue.length = 0;
      this._queue_head = 0;
    } else if(this._queue_head >= 1024 && this._queue_head >= this._queuedTaskCount()) {
      this.task_queue = this.task_queue.slice(this._queue_head);
      this._queue_head = 0;
    }
    return task;
  }

  /**
   * Removes all pending tasks and resets the dispatch cursor.
   * @returns {Array<Object>} Tasks removed from the queue.
   */
  _drainQueuedTasks() {
    const tasks = this.task_queue.slice(this._queue_head);
    this.task_queue.length = 0;
    this._queue_head = 0;
    return tasks;
  }

  /**
   * Handles worker startup and settles the task associated with each response.
   * @param {*} worker
   * @param {*} message
   * @returns {void}
   */
  _onWorkerMessage(worker, message) {
    if(!this.worker_pool.includes(worker) || !message) return;
    if(message.type === 'closed') {
      this._removeFailedWorker(worker, new Error('Parallel worker closed before completing its task.'));
      return;
    } else if(message.type === 'ready') {
      this._clearWorkerStartupTimer(worker);
      worker.pool_ready = true;
      this._releaseWorkerSourceIfReady();
    } else if(message.type === 'error' && !worker.pool_ready) {
      this._removeFailedWorker(worker, new Error(message.error));
      return;
    } else if(worker.task && message.id === worker.task.id &&
        (message.type === 'result' || message.type === 'error')) {
      const task = worker.task;
      worker.task = undefined;
      if(message.type === 'result') {
        task.resolve(message.result);
      } else {
        task.reject(new Error(message.error));
      }
    } else {
      return;
    }
    this.assignTasksToWorkers();
  }

  /**
   * Retires an unusable worker and rejects queued work if the pool is empty.
   * @param {*} worker
   * @param {*} error
   * @param {boolean} [dispatch=true] Whether to start dispatching outside an active dispatch loop.
   * @returns {void}
   */
  _removeFailedWorker(worker, error, dispatch = true) {
    const index = this.worker_pool.indexOf(worker);
    if(index < 0) {
      return;
    }
    this.worker_pool.splice(index, 1);
    this._terminateWorker(worker, error);
    this._releaseWorkerSourceIfReady();
    if(!this.worker_pool.length) {
      this.is_initialized = false;
      this._worker_source = undefined;
      this._worker_capacity = 0;
      for(const task of this._drainQueuedTasks()) {
        task.reject(error);
      }
    } else if(worker.pool_ready && this._queuedTaskCount()) {
      this._growPoolForQueuedTasks();
    }
    if(dispatch) this.assignTasksToWorkers();
  }

  /**
   * Replaces lost worker capacity when queued work needs it.
   * @returns {void}
   */
  _growPoolForQueuedTasks() {
    let queued = 0;
    for(let i = this._queue_head; i < this.task_queue.length; i++) {
      if(!this.task_queue[i].batch?.failure) queued++;
    }
    if(!queued) return;
    const busy = this.worker_pool.filter(worker => worker.task).length;
    try {
      this._growPool(busy + queued);
    } catch {
      // Remaining workers can still serve the queue. A failed startup must not retry itself.
    }
  }

  /**
   * Keeps the script URL available until every worker has loaded its source.
   * @returns {void}
   */
  _releaseWorkerSourceIfReady() {
    if(this._worker_source_url && this.worker_pool.every(worker => worker.pool_ready)) {
      URL.revokeObjectURL(this._worker_source_url);
      this._worker_source_url = undefined;
    }
  }

  /**
   * Releases a ready or retired worker's startup deadline.
   * @param {Worker} worker Pool worker.
   * @returns {void}
   */
  _clearWorkerStartupTimer(worker) {
    const timer = worker.pool_startup_timer;
    if(timer !== undefined) {
      worker.pool_startup_timer = undefined;
      (this.jsl._clearTimeout || clearTimeout)(timer);
    }
  }

  /**
   * Detaches responses and settles any job owned by the worker.
   * @param {*} worker
   * @param {*} error
   * @returns {void}
   */
  _terminateWorker(worker, error) {
    const task = worker.task;
    worker.task = undefined;
    task?.reject(error);
    const release = [
      () => this._clearWorkerStartupTimer(worker),
      () => { worker.onmessage = null; },
      () => { worker.onerror = null; },
      () => { worker.onmessageerror = null; },
      () => { worker.onclose = null; },
      () => worker.terminate()
    ];
    for(const action of release) {
      try {
        action();
      } catch(cleanup_error) {
        this.jsl._console.log(cleanup_error);
      }
    }
  }

  /**
   * Enqueues a task to be executed by the worker pool.
   * Worker functions and methods receive copied arguments and run without access to caller closures.
   * @param {Object} context - Context variables to assign in the worker.
   * @param {Function|String} [setup_function] - Optional setup function to execute on init.
   * @param {Array} args - Arguments to pass to the work_function.
   * @param {Function|String} work_function - The work function to execute.
   * @param {boolean} [reset_workers=false] Whether to reset the worker pool before submission.
   * @returns {Promise} Resolves with the result of the work function or rejects if submission or execution fails.
   */
  run(context = {}, setup_function = null, args = [], work_function, reset_workers = false) {
    return this._run(context, setup_function, args, work_function, reset_workers);
  }

  /**
   * Submits work and associates range chunks with their owning batch.
   * @param {Object} context Values installed into an uninitialized pool.
   * @param {Function|string|null} setup_function Optional worker initialization.
   * @param {Array} args Task arguments.
   * @param {Function|string} work_function Function to execute in the worker.
   * @param {boolean} reset_workers Whether to replace the pool before submission.
   * @param {Object} [batch] Range operation that owns this task.
   * @returns {Promise<*>} Task result.
   */
  _run(context, setup_function, args, work_function, reset_workers, batch) {
    const execution = this.jsl.inter.execution;
    const generation = execution.generation;
    // Internal range chunks must settle even after the workspace retires user callbacks.
    const TaskPromise = batch ? (this.jsl._Promise || Promise) : Promise;
    return new TaskPromise((resolve, reject) => {
      const rejectTask = error => {
        if(batch) batch.failure ||= error;
        reject(error);
      };
      try {
        const setup_function_str = setup_function ? PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, setup_function) : '';
        const work_function_str = PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, work_function);
        if(!Array.isArray(args)) throw new TypeError('Parallel worker arguments must be an array.');
        if(reset_workers || this._queuedTaskCount() || !this.worker_pool.some(worker => worker.pool_ready && !worker.task)) {
          args = structuredClone(args);
        }
        if(generation !== execution.generation) {
          throw Object.assign(new Error('Execution interrupted.'), { name: 'JslabInterrupted' });
        }
        if(reset_workers) this.terminate();
        if(!this.is_initialized) this._preparePool(0, context, setup_function_str);
        const busy = this.worker_pool.reduce((count, worker) => count + Number(!!worker.task), 0);
        this._growPool(busy + this._queuedTaskCount() + 1);
        this.task_queue.push({ id: ++this.task_sequence, work_function_str, args, batch, resolve, reject: rejectTask });
        this.assignTasksToWorkers();
      } catch(error) {
        rejectTask(error);
      }
    });
  }

  /**
   * Cancels unfinished chunks of a failed range and dispatches unrelated work.
   * @param {Object} batch Owning range operation.
   * @param {Error} error Failure that cancelled the range.
   * @returns {void}
   */
  _cancelBatch(batch, error) {
    batch.failure ||= error;
    this.task_queue = this._drainQueuedTasks().filter(task => {
      if(task.batch !== batch) return true;
      task.reject(batch.failure);
      return false;
    });
    const retired = this.worker_pool.filter(worker => worker.task?.batch === batch);
    if(!retired.length) return;
    this.worker_pool = this.worker_pool.filter(worker => worker.task?.batch !== batch);
    for(const worker of retired) this._terminateWorker(worker, batch.failure);
    this._releaseWorkerSourceIfReady();
    if(this._queuedTaskCount()) {
      this._growPoolForQueuedTasks();
      this.assignTasksToWorkers();
    }
  }

  /**
   * Executes a parallel for loop by dividing the iteration range among workers.
   * Worker functions and methods run without access to caller closures.
   * A failed chunk cancels the remaining chunks of this range.
   *
   * @param {number} start - The initial value of the loop counter.
   * @param {number} end - The terminating value of the loop counter.
   * @param {number} [step=1] - The amount by which to increment the loop counter each iteration.
   * @param {number} [num_workers=this.getProcessorsNum()] - The number of workers to use.
   * @param {Object} [context={}] - Optional context to pass to the work_function.
   * @param {Function} [setup_function=null] - Optional setup function to execute before work_function.
   * @param {Function} work_function - The function to execute on each iteration.
   * @param {boolean} reset_workers - Wether to reset all workers or not.
   * @returns {Promise<Array>} - A promise that resolves to an array of results.
   */
  async parfor(start, end, step = 1, num_workers = this.getProcessorsNum(), context,
    setup_function, work_function, reset_workers = false) {
    if(!Number.isFinite(step) || step === 0) {
      this.jsl.inter.env.error('@parfor: ' + this.jsl.inter.lang.string(197));
      return [];
    }
    const intervals = Number.isFinite(start) && Number.isFinite(end) ? (end - start) / step : NaN;
    const total_items = Math.floor(intervals + Number.EPSILON * intervals) + 1;
    if(intervals < 0 || !Number.isSafeInteger(total_items) || total_items > 0xffffffff ||
        (total_items > 1 && start + step === start)) {
      this.jsl.inter.env.error('@parfor: ' + this.jsl.inter.lang.string(198));
      return [];
    }
    if(!Number.isSafeInteger(num_workers) || num_workers <= 0) {
      num_workers = this.getProcessorsNum();
    }
    const setup_function_str = setup_function ? PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, setup_function) : '';
    const work_function_str = PRDC_JSLAB_WORKER_FUNCTION.serialize(this.jsl, work_function);
    if(reset_workers) {
      this.terminate();
    }
    if(!this.is_initialized) {
      this._preparePool(num_workers, context, setup_function_str);
    }

    const chunk_size = Math.ceil(total_items / num_workers);
    const tasks = [];
    const batch = { work_function_str };

    const task_function = async function(start, end, first, last, step, work_fun_str) {
      const work_function = new Function('return (' + work_fun_str + '\n)')();
      const results = [];
      for(let i = first; i < last; i++) {
        const value = start + i * step;
        const result = await work_function(step > 0 ? Math.min(value, end) : Math.max(value, end));
        results.push(result);
      }
      return results;
    };
    var task_function_str = task_function.toString();

    for(let worker_index = 0; worker_index < num_workers; worker_index++) {
      const chunk_start_index = worker_index * chunk_size;
      const chunk_end_index = Math.min(chunk_start_index + chunk_size, total_items);

      if(chunk_start_index >= chunk_end_index) {
        break;
      }

      const task = this._run(
        context,
        setup_function_str,
        [start, end, chunk_start_index, chunk_end_index, step, work_function_str],
        task_function_str, false, batch
      );

      tasks.push(task);
      if(batch.failure) break;
    }

    try {
      const NativePromise = this.jsl._Promise || Promise;
      return (await NativePromise.all(tasks)).flat();
    } catch(error) {
      this._cancelBatch(batch, error);
      throw error;
    }
  }

  /**
   * Terminates all workers and resets the worker pool.
   * @returns {void}
   */
  terminate() {
    this.is_initialized = false;
    this._worker_source = undefined;
    this._worker_capacity = 0;
    const error = new Error('Parallel worker pool terminated.');
    for(const task of this._drainQueuedTasks()) {
      task.reject(error);
    }
    for(const worker of this.worker_pool.splice(0)) {
      this._terminateWorker(worker, error);
    }
    this._releaseWorkerSourceIfReady();
  }
}

exports.PRDC_JSLAB_PARALLEL = PRDC_JSLAB_PARALLEL;
