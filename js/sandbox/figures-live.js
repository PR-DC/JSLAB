/**
 * @file JSLAB live script figure output
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Captures Plotly data and layout for a figure rendered in the Editor.
 */
class PRDC_JSLAB_LIVE_FIGURE_VIEWER {
  constructor(output) {
    this.output = output;
    this.plot_cont = {};
  }

  newPlot(plot, data, layout, config) {
    this.output.figure = { data, layout, config };
    this.output.revision++;
    return this.plot_cont;
  }

  fromJSON(value) {
    this.output.figure = structuredClone(value);
    this.output.figure.layout ??= {};
    this.output.revision++;
  }

  relayout(changes) {
    for(const [path, value] of Object.entries(changes)) {
      const keys = path.split('.');
      const property = keys.pop();
      let target = this.output.figure.layout;
      for(const key of keys) target = target[key] ??= {};
      target[property] = value;
    }
    this.output.revision++;
  }

  resize() {}

  remove() {
    delete this.output.figure;
  }

  /**
   * Replaces data for the selected traces.
   * @param {Object[]} traces Trace updates.
   * @param {number|number[]} selection Trace indices.
   */
  updateData(traces, selection) {
    const data = this.output.figure?.data;
    if(!data) return;
    const updates = [].concat(traces);
    const indices = selection === undefined ? data.map((trace, index) => index) : [].concat(selection);
    indices.forEach((index, position) => {
      if(data[index]) Object.assign(data[index], updates.length === indices.length ? updates[position] : updates[0]);
    });
    this.output.revision++;
  }

  /**
   * Applies updates addressed by the trace's JSLAB identifier.
   * @param {Object|Object[]} updates Trace updates.
   */
  updateDataById(updates) {
    const data = this.output.figure?.data;
    if(!data) return;
    for(const { id, ...fields } of [].concat(updates)) {
      const trace = data.find(item => item.id === id) || (typeof id === 'number' ? data[id] : undefined);
      if(trace) Object.assign(trace, fields);
    }
    this.output.revision++;
  }
}

exports.PRDC_JSLAB_LIVE_FIGURE_VIEWER = PRDC_JSLAB_LIVE_FIGURE_VIEWER;
