/**
 * @file JSLAB plotter plotly based
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB plotter plotly based.
 */
class PRDC_JSLAB_PLOTTER {

  /**
   * Initializes the plotter object, setting Plotly as the underlying library for plotting operations.
   * @param {Object} jsl - Reference to the JSLAB environment.
   */
  constructor(jsl) {
    this.jsl = jsl;
    this.library = 'plotly';
    this._layout_requests = new WeakMap();
  }

  /**
   * Sets the plot for the given figure identifier, displaying data and configuration.
   * @param {number} fid - The identifier for the figure to update.
   * @returns {Promise<void>}
   */
  async plot(fid) {
    if(!this.jsl.inter.figures.open_figures.hasOwnProperty(fid)) {
      this.jsl.inter.env.error('@plotter/plot: ' + this.jsl.inter.lang.string(172));
      return;
    }

    var figure = this.jsl.inter.figures.open_figures[fid];
    var plot = figure.plot;
    var context_plot = figure.context.plot;

    var plot_cont = figure._live_output ? context_plot.plot_cont :
      figure.dom.querySelector('#figure-content .plot-cont');
    if(!plot_cont) {
      context_plot.setCont();
      plot_cont = context_plot.plot_cont;
    }

    // Plot traces
    var traces = [];
    var plot_traces = structuredClone(plot.traces);
    if(!Array.isArray(plot_traces)) {
      plot_traces = [plot_traces];
    }
    var ci = 0;
    const palette = this.jsl.inter.color;
    figure.layout_3d = false;

    plot_traces.forEach(function(trace_options) {
      if(!figure.layout_3d && (trace_options.hasOwnProperty('z') &&
          (trace_options.hasOwnProperty('type') && trace_options.type != 'heatmap'))) {
        figure.layout_3d = true; // It is 3D plot
      }

      var type;
      if(trace_options.hasOwnProperty('type')) {
        type = trace_options.type;
      }
      if(type != 'pie') {
        var trace = {};
        trace.type = type;

        Object.keys(trace_options).forEach(function(key) {
          if(['x', 'y', 'z'].includes(key) && !Array.isArray(trace_options[key]) &&
              !(ArrayBuffer.isView(trace_options[key]) && typeof trace_options[key].length == 'number')) {
            trace[key] = [trace_options[key]];
          } else if((!['mesh3d'].includes(type) && key == 'color') || key == 'width') {
            if(!trace.hasOwnProperty('line')) {
              trace.line = {};
            }
            trace.line[key] = trace_options[key];
          } else {
            var key_lc = key.toLowerCase();
            if(trace.hasOwnProperty(key_lc) && typeof trace[key_lc] == 'object') {
              Object.assign(trace[key_lc], trace_options[key]);
            } else {
              trace[key_lc] = trace_options[key];
            }
          }
        });

        if(!['mesh3d'].includes(type) && (!trace.hasOwnProperty('line') || !trace.line.hasOwnProperty('color'))) {
          if(!trace.hasOwnProperty('line')) {
            trace.line = {};
          }
          if(palette.colororder.length) trace.line.color = palette.color(ci);
          ci += 1;
          trace.cliponaxis = false;
        }

        traces.push(trace);
      } else {
        traces.push(trace_options);
      }
    });

    if(figure.layout_3d) {
      if(!figure._live_output) figure.dom.getElementById('figure-menu').className = 'figure-3d';
      if(!plot.axis_style_val) {
        plot.axis_style_val = 'equal';
      }
    } else {
      if(!figure._live_output) figure.dom.getElementById('figure-menu').className = 'figure-2d';
      if(!plot.axis_style_val) {
        plot.axis_style_val = 'normal';
      }
    }

    // Plot config
    var config = {
      scrollZoom: true
    };

    var layout = {};

    const drawn = await context_plot.newPlot(plot, traces, layout, config);
    if(!figure._live_output && this.jsl.inter.figures.open_figures[fid] === figure && figure.plot === plot &&
        !context_plot.closed && context_plot.plot_cont === (drawn || plot_cont)) {
      figure.dom.getElementById('rotate-menu').style.display = "none";
    }
  }

  /**
   * Schedules a layout update, sharing one queued draw while a figure is rendering.
   * @param {number} fid - The identifier for the figure whose layout is to be updated.
   * @param {boolean} [report_error=true] Whether to report failures for callers that do not await the draw.
   * @returns {Promise<void>|undefined} Completion of the scheduled draw.
   */
  updatePlotLayout(fid, report_error = true) {
    if(!this.jsl.inter.figures.open_figures.hasOwnProperty(fid)) {
      this.jsl.inter.env.error('@plotter/updatePlotLayout: ' + this.jsl.inter.lang.string(172));
      return;
    }
    const figure = this.jsl.inter.figures.open_figures[fid];
    const plot = figure.plot;
    const context_plot = figure.context.plot;
    const plot_cont = context_plot.plot_cont;
    const isCurrent = () => this.jsl.inter.figures.open_figures[fid] === figure &&
      figure.plot === plot && figure.context.plot === context_plot &&
      !context_plot.closed && context_plot.plot_cont === plot_cont;
    const previous = this._layout_requests.get(figure);
    const active = previous?.isCurrent() ? previous : undefined;
    if(active && !active.started) return active.promise;

    const request = { isCurrent, started: false };
    request.promise = this._runPlotLayout(figure, request, active?.promise);
    this._layout_requests.set(figure, request);
    if(report_error) {
      request.promise.catch(error => {
        if(isCurrent()) this.jsl.inter.env.error(String(error), false);
      });
    }
    return request.promise;
  }

  /**
   * Reads the completion of the latest layout requested for the current plot.
   * @param {Object} figure Figure whose layout is being checked.
   * @returns {Promise<void>|undefined} Pending draw, if any.
   */
  getPendingPlotLayout(figure) {
    const request = this._layout_requests.get(figure);
    if(request?.isCurrent()) return request.promise;
  }

  /**
   * Draws the latest layout after the preceding draw and releases the queued slot.
   * @param {Object} figure Figure that owns the draw.
   * @param {Object} request Queued draw and its ownership check.
   * @param {Promise<void>|undefined} previous Completion of the preceding draw.
   * @returns {Promise<void>} Completion of this draw.
   */
  async _runPlotLayout(figure, request, previous) {
    await previous?.catch(() => {});
    try {
      if(!request.isCurrent()) return;
      request.started = true;
      await this._applyPlotLayout(figure, request.isCurrent);
    } finally {
      if(this._layout_requests.get(figure) === request) this._layout_requests.delete(figure);
    }
  }

  /**
   * Computes and applies layout changes while the draw still owns the current container.
   * @param {Object} figure Figure whose current layout options are read.
   * @param {Function} isCurrent Checks whether the draw still owns its container.
   * @returns {Promise<void>} Completion of the layout changes.
   */
  async _applyPlotLayout(figure, isCurrent) {
    const plot = figure.plot;
    const context_plot = figure.context.plot;
    const plot_cont = context_plot.plot_cont;
    var applyLayout = async changes => {
      if(!isCurrent()) return false;
      try {
        await context_plot.relayout(changes);
        if(!isCurrent()) return false;
        context_plot.resize();
        return isCurrent();
      } catch(error) {
        if(isCurrent()) throw error;
        return false;
      }
    };

    // Plot layout
    var layout = {
      title: {},
      autosize: true,
      plot_bgcolor: "#fff",
      paper_bgcolor: "#fff",
      showlegend: plot.traces.length > 1,
      legend: {
        x: 0.98,
        xanchor: 'right',
        y: 0.98,
        bgcolor: '#fff',
        bordercolor: '#000',
        borderwidth: 1,
        borderpad: 10
      },
      font: {
        family: 'Roboto',
        size: 18
      }
    };

    if(figure.layout_3d) {
      Object.assign(layout,
        {
          margin: {
            l: 0,
            r: 0,
            b: 0,
            t: 0,
            pad: 0
          },
          scene: {
            xaxis: {
              showgrid: true,
              zeroline: false,
              showline: true,
              ticks: 'inside',
              ticklen: 8,
              linewidth: 1,
              tickwidth: 1,
              gridwidth: 0.5,
              tickcolor: '#000',
              linecolor: '#000',
              gridcolor: '#999',
              mirror: 'ticks',
              autorange: true,
              title: {
                text: 'x [m]'
              },
              tickangle: 0
            },
            yaxis: {
              showgrid: true,
              zeroline: false,
              showline: true,
              ticks: 'inside',
              ticklen: 8,
              linewidth: 1,
              tickwidth: 1,
              gridwidth: 0.5,
              tickcolor: '#000',
              linecolor: '#000',
              gridcolor: '#999',
              mirror: 'ticks',
              autorange: true,
              title: {
                text: 'y [m]'
              },
              tickangle: 0
            },
            zaxis: {
              showgrid: true,
              zeroline: false,
              showline: true,
              ticks: 'inside',
              ticklen: 8,
              linewidth: 1,
              tickwidth: 1,
              gridwidth: 0.5,
              tickcolor: '#000',
              linecolor: '#000',
              gridcolor: '#999',
              mirror: 'ticks',
              autorange: true,
              title: {
                text: 'z [m]'
              },
              tickangle: 0
            },
            aspectratio: {
              x: 1, y: 1, z: 1
            },
            camera: {
              projection: { type: 'orthographic' }
            },
            dragmode: 'orbit' // "zoom" | "pan" | "orbit"
          }
        }
      );
    } else {
      Object.assign(layout,
        {
          margin: {
            l: 60,
            r: 15,
            b: 60,
            t: 15,
            pad: 0
          },
          xaxis: {
            showgrid: true,
            zeroline: false,
            showline: true,
            automargin: true,
            mirror: 'ticks',
            ticks: 'inside',
            ticklen: 8,
            tickwidth: 0.5,
            tickcolor: '#000',
            linecolor: '#000',
            linewidth: 0.5,
            exponentformat: 'power'
          },
          yaxis: {
            showgrid: true,
            zeroline: false,
            showline: true,
            automargin: true,
            mirror: 'ticks',
            ticks: 'inside',
            ticklen: 8,
            tickwidth: 0.5,
            tickcolor: '#000',
            linecolor: '#000',
            linewidth: 0.5,
            exponentformat: 'power'
          }
        }
      );
    }

    if(plot.options.hasOwnProperty('uirevision')) {
      layout.uirevision = plot.options.uirevision;
      if(figure.layout_3d) {
        layout.scene.uirevision = plot.options.uirevision;
      }
    }

    // Options
    if(plot.options.hasOwnProperty('legend')) {
      Object.assign(layout.legend, plot.options.legend);
    }
    if(plot.options.hasOwnProperty('showLegend')) {
      layout.showlegend = plot.options.showLegend;
    }
    if(plot.options.hasOwnProperty('legendLocation')) {
      switch(plot.options.legendLocation.toLowerCase()) {
        case 'north':
          layout.legend.xanchor = 'center',
          layout.legend.yanchor = 'top',
          layout.legend.x = 0.5,
          layout.legend.y = 0.98;
          break;
        case 'south':
          layout.legend.xanchor = 'center',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = 0.5,
          layout.legend.y = 0.02;
          break;
        case 'east':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'center',
          layout.legend.x = 0.98,
          layout.legend.y = 0.5;
          break;
        case 'west':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'center',
          layout.legend.x = 0.02,
          layout.legend.y = 0.5;
          break;
        case 'northeast':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'top',
          layout.legend.x = 0.98,
          layout.legend.y = 0.98;
          break;
        case 'northwest':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'top',
          layout.legend.x = 0.02,
          layout.legend.y = 0.98;
          break;
        case 'southeast':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = 0.98,
          layout.legend.y = 0.02;
          break;
        case 'southwest':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = 0.02,
          layout.legend.y = 0.02;
          break;
        case 'northoutside':
          layout.legend.xanchor = 'center',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = 0.5,
          layout.legend.y = 1.02;
          break;
        case 'southoutside':
          layout.legend.xanchor = 'center',
          layout.legend.yanchor = 'top',
          layout.legend.x = 0.5,
          layout.legend.y = -0.02;
          break;
        case 'eastoutside':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'center',
          layout.legend.x = 1.02,
          layout.legend.y = 0.5;
          break;
        case 'westoutside':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'center',
          layout.legend.x = -0.02,
          layout.legend.y = 0.5;
          break;
        case 'northeastoutside':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = 1.02,
          layout.legend.y = 1.02;
          break;
        case 'northwestoutside':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'bottom',
          layout.legend.x = -0.02,
          layout.legend.y = 1.02;
          break;
        case 'southeastoutside':
          layout.legend.xanchor = 'left',
          layout.legend.yanchor = 'top',
          layout.legend.x = 1.02,
          layout.legend.y = -0.02;
          break;
        case 'southwestoutside':
          layout.legend.xanchor = 'right',
          layout.legend.yanchor = 'top',
          layout.legend.x = -0.02,
          layout.legend.y = -0.02;
          break;
      }
    }
    if(plot.options.hasOwnProperty('legendOrientation')) {
      if(plot.options.legendOrientation == 'horizontal' ||
          plot.options.legendOrientation == 'h') {
        layout.legend.orientation = 'h';
      } else {
        layout.legend.orientation = 'v';
      }
    }

    if(figure.layout_3d) {
      if(plot.options.hasOwnProperty('xlim')) {
        layout.scene.xaxis.range = plot.options.xlim;
        layout.scene.xaxis.autorange = !Array.isArray(plot.options.xlim) || !plot.options.xlim.every(Number.isFinite);
      }
      if(plot.options.hasOwnProperty('ylim')) {
        layout.scene.yaxis.range = plot.options.ylim;
        layout.scene.yaxis.autorange = !Array.isArray(plot.options.ylim) || !plot.options.ylim.every(Number.isFinite);
      }
      if(plot.options.hasOwnProperty('zlim')) {
        layout.scene.zaxis.range = plot.options.zlim;
        layout.scene.zaxis.autorange = !Array.isArray(plot.options.zlim) || !plot.options.zlim.every(Number.isFinite);
      }
    } else {
      if(plot.options.hasOwnProperty('xlim')) {
        layout.xaxis.range = plot.options.xlim;
      }
      if(plot.options.hasOwnProperty('ylim')) {
        layout.yaxis.range = plot.options.ylim;
      }
    }

    if(plot.options.hasOwnProperty('font')) {
      layout.font = plot.options.font;
    }
    if(plot.options.hasOwnProperty('margin')) {
      var margin = plot.options.margin;
      if(margin.hasOwnProperty('top')) {
        layout.margin.t = margin.top;
      }
      if(margin.hasOwnProperty('bottom')) {
        layout.margin.b = margin.bottom;
      }
      if(margin.hasOwnProperty('left')) {
        layout.margin.l = margin.left;
      }
      if(margin.hasOwnProperty('right')) {
        layout.margin.r = margin.right;
      }
    }

    if(plot.options.hasOwnProperty('xaxisType')) {
      layout.xaxis.type = plot.options.xaxisType;
    }
    if(plot.options.hasOwnProperty('yaxisType')) {
      layout.yaxis.type = plot.options.yaxisType;
    }

    if(plot.hasOwnProperty('title_val')) {
      layout.title.text = plot.title_val;
      layout.title.font = {
        size: 18
      };
      layout.margin.t = 40;
    }

    if(plot.hasOwnProperty('legend_state_val') &&
        ['on', 'off', 1, 0].includes(plot.legend_state_val)) {
      layout.showlegend = plot.legend_state_val === 'on' || plot.legend_state_val === 1;
    }

    if(figure.layout_3d) {
      if(plot.hasOwnProperty('xlabel_val')) {
        layout.scene.xaxis.title =  { text: plot.xlabel_val };
        layout.scene.xaxis.automargin = true;
        layout.scene.xaxis.standoff = 20;
      }
      if(plot.hasOwnProperty('ylabel_val')) {
        layout.scene.yaxis.title =  { text: plot.ylabel_val };
        layout.scene.yaxis.automargin = true;
        layout.scene.yaxis.standoff = 20;
      }
      if(plot.hasOwnProperty('zlabel_val')) {
        layout.scene.zaxis.title =  { text: plot.zlabel_val };
        layout.scene.zaxis.automargin = true;
        layout.scene.zaxis.standoff = 20;
      }
    } else {
      if(plot.hasOwnProperty('xlabel_val')) {
        layout.xaxis.title = { text: plot.xlabel_val };
        layout.xaxis.automargin = true;
        layout.xaxis.standoff = 20;
      }
      if(plot.hasOwnProperty('ylabel_val')) {
        layout.yaxis.title =  { text: plot.ylabel_val };
        layout.yaxis.automargin = true;
        layout.yaxis.standoff = 20;
      }
      if(plot.axis_style_val == 'equal') {
        layout.yaxis.scaleanchor = "x";
      } else {
        layout.yaxis.scaleanchor = false;
      }
    }

    if(!await applyLayout(layout)) return;

    if(figure._live_output) {
      await applyLayout(this._inlineAxisLayout(figure));
      return;
    }

    if(plot.lim_update) {
      plot.lim_update = false;
      const ranges = {};
      const axes = figure.layout_3d ? ['x', 'y', 'z'] : ['x', 'y'];
      for(const axis of axes) {
        const property = axis + 'lim_val';
        if(!Object.hasOwn(plot, property)) continue;
        const axis_name = axis + 'axis';
        const bounds = plot[property];
        if(bounds[0] === 'auto' || bounds[1] === 'auto') {
          const full_layout = plot_cont._fullLayout;
          const automatic = (figure.layout_3d ? full_layout.scene : full_layout)[axis_name].range;
          plot[property] = [
            bounds[0] === 'auto' ? automatic[0] : bounds[0],
            bounds[1] === 'auto' ? automatic[1] : bounds[1]
          ];
        }
        if(!figure.layout_3d) ranges[axis_name + '.range'] = plot[property];
      }
      if(Object.keys(ranges).length && !await applyLayout(ranges)) return;
    }

    if(figure.layout_3d) {
      var layout3 = {};

      // Equal axes
      var xRange = plot_cont._fullLayout.scene.xaxis.range;
      if(plot.hasOwnProperty('xlim_val')) {
        xRange = plot.xlim_val;
        layout3['scene.xaxis.range'] = plot.xlim_val;
        layout3['scene.xaxis.autorange'] = false;
      }
      var yRange = plot_cont._fullLayout.scene.yaxis.range;
      if(plot.hasOwnProperty('ylim_val')) {
        yRange = plot.ylim_val;
        layout3['scene.yaxis.range'] = plot.ylim_val;
        layout3['scene.yaxis.autorange'] = false;
      }
      var zRange = plot_cont._fullLayout.scene.zaxis.range;
      if(plot.hasOwnProperty('zlim_val')) {
        zRange = plot.zlim_val;
        layout3['scene.zaxis.range'] = plot.zlim_val;
        layout3['scene.zaxis.autorange'] = false;
      }

      var zoom = 1;
      if(typeof plot.zoom_val != 'undefined') {
        zoom = plot.zoom_val;
      }

      const xRangeSize = Math.abs(xRange[1] - xRange[0]);
      const yRangeSize = Math.abs(yRange[1] - yRange[0]);
      const zRangeSize = Math.abs(zRange[1] - zRange[0]);
      const maxRange = Math.max(xRangeSize, yRangeSize, zRangeSize);
      const usableRange = Number.isFinite(maxRange) && maxRange > 0;

      if(plot.axis_style_val == 'equal' && usableRange) {
        layout3["scene.aspectratio"] =  {
          x: xRangeSize / maxRange * zoom,
          y: yRangeSize / maxRange * zoom,
          z: zRangeSize / maxRange * zoom
        };
      } else {
        layout3["scene.aspectratio"] =  {
          x: zoom,
          y: zoom,
          z: zoom
        };
      }

      var radius = usableRange ? maxRange / 2 : 1;
      var azimuthRad = plot.view_val[0] * Math.PI / 180;
      var elevationRad = plot.view_val[1] * Math.PI / 180;

      var eye = {
        x: radius * Math.cos(elevationRad) * Math.cos(azimuthRad),
        y: radius * Math.cos(elevationRad) * Math.sin(azimuthRad),
        z: radius * Math.sin(elevationRad)
      };

      var up = { x: 0, y: 0, z: 1 };

      layout3['scene.camera.eye'] = eye;
      layout3['scene.camera.up'] = up;

      await applyLayout(layout3);
    }
  }

  /**
   * Sets ranges and camera options that Plotly applies on the Editor surface.
   * @param {Object} figure Figure with a live plot.
   * @returns {Object} Plotly layout updates.
   */
  _inlineAxisLayout(figure) {
    const plot = figure.plot;
    const layout = {};
    for(const axis of figure.layout_3d ? ['x', 'y', 'z'] : ['x', 'y']) {
      const range = plot[axis + 'lim_val'];
      if(Array.isArray(range)) {
        const key = (figure.layout_3d ? 'scene.' : '') + axis + 'axis';
        layout[key + '.range'] = range.map(value => value === 'auto' ? null : value);
      }
    }
    if(figure.layout_3d) {
      const [azimuth, elevation] = plot.view_val.map(angle => angle * Math.PI / 180);
      const distance = 1.8 / (plot.zoom_val || 1);
      layout['scene.aspectmode'] = plot.axis_style_val === 'equal' ? 'data' : 'cube';
      layout['scene.camera.eye'] = {
        x: distance * Math.cos(elevation) * Math.cos(azimuth),
        y: distance * Math.cos(elevation) * Math.sin(azimuth),
        z: distance * Math.sin(elevation)
      };
    }
    return layout;
  }

  /**
   * Updates plot data when the specified figure has a renderer.
   * @param {string} fid - The identifier of the figure to update.
   * @param {Object} traces - The trace data to be updated in the plot.
   * @param {number} N - The new data length or index for updating the plot.
   * @returns {void}
   */
  updateData(fid, traces, N) {
    if(!this.jsl.inter.figures.open_figures.hasOwnProperty(fid)) {
      this.jsl.inter.env.error('@plotter/updateData: ' + this.jsl.inter.lang.string(172));
      return;
    }
    var figure = this.jsl.inter.figures.open_figures[fid];
    figure.context?.plot?.updateData(traces, N);
  }

  /**
   * Updates plot data by trace ID when the specified figure has a renderer.
   * @param {string} fid - Identifier of the figure to update.
   * @param {Object|Object[]} data - Single trace or array of traces, each with an `id` and properties to restyle.
   * @returns {void}
   */
  updateDataById(fid, data) {
    if(!this.jsl.inter.figures.open_figures.hasOwnProperty(fid)) {
      this.jsl.inter.env.error('@plotter/updateDataById: ' + this.jsl.inter.lang.string(172));
      return;
    }
    var figure = this.jsl.inter.figures.open_figures[fid];
    figure.context?.plot?.updateDataById(data);
  }

  /**
   * Removes the plot container for a specified figure identifier.
   * @param {number} fid - The identifier for the figure from which to remove the plot container.
   * @returns {void}
   */
  remove(fid) {
    if(!this.jsl.inter.figures.open_figures.hasOwnProperty(fid)) {
      this.jsl.inter.env.error('@plotter/remove: ' + this.jsl.inter.lang.string(172));
      return;
    }
    var figure = this.jsl.inter.figures.open_figures[fid];
    figure.context.plot.remove();
  }

  /**
   * Sets the plot data from JSON.
   * @param {number} fid - The identifier for the figure to update.
   * @param {Array} data Data for the plot.
   * @returns {Promise<void>}
   */
  async fromJSON(fid, data) {
    var figure = this.jsl.inter.figures.open_figures[fid];
    var plot = figure.plot;
    var context_plot = figure.context.plot;

    var plot_cont = figure._live_output ? context_plot.plot_cont :
      figure.dom.querySelector('#figure-content .plot-cont');
    if(!plot_cont) {
      context_plot.setCont();
    }

    plot.traces = data.data;
    this._JsonToOptions(figure, data);
    await context_plot.fromJSON(data);
  }

  /**
   * Sets the plot data from JSON.
   * @param {Array} fig Data for the plot.
   * @returns {Boolean} - Returns true if the figure is 3D.
   */
  _is3DFigure(fig) {
    var types_3d = new Set([
      'scatter3d', 'surface', 'mesh3d',
      'cone', 'streamtube', 'volume', 'isosurface'
    ]);
    var trace_is_3d = fig.data?.some(t => types_3d.has(t.type));
    var layout_has_scene = Object.keys(fig.layout || {})
      .some(k => k.startsWith('scene'));
    return trace_is_3d || layout_has_scene;
  }

  /**
   * Re-creates plot.options and the extra “synthetic” fields
   * (title_val, xlim_val, …) from a saved Plotly figure JSON.
   *
   * @param {Object} figure  – runtime figure wrapper (has .plot, .dom, …)
   * @param {Object} data    – JSON produced by Plotly.toJSON / graphJson
   * @returns {void}
   */
  _JsonToOptions(figure, data) {
    var plot = figure.plot;
    var layout = data.layout ?? {};

    figure.layout_3d = this._is3DFigure(data);

    figure.dom.getElementById('figure-menu').className =
        figure.layout_3d ? 'figure-3d' : 'figure-2d';

    if(!plot.axis_style_val) {
      plot.axis_style_val = figure.layout_3d ? 'equal' : 'normal';
    }

    var options = {};

    if(typeof layout.showlegend === 'boolean') {
      options.showLegend      = layout.showlegend;
      plot.legend_state_val   = layout.showlegend ? 'on' : 'off';
    }

    if(layout.legend && Object.keys(layout.legend).length) {
      var lg = JSON.parse(JSON.stringify(layout.legend));
      options.legend = lg;

      if(lg.orientation) {
        options.legendOrientation =
          lg.orientation === 'h' ? 'horizontal' : 'vertical';
      }

      {
        var { x = 0, y = 0 } = lg;
        var outsideX = x < 0 || x > 1;
        var outsideY = y < 0 || y > 1;

        var dirNS = y <= (outsideY ? -0.02 : 0.02) ? 'south'
          : y >= (outsideY ? 1.02 : 0.98) ? 'north' : '';
        var dirEW = x <= (outsideX ? -0.02 : 0.02) ? 'west'
          : x >= (outsideX ? 1.02 : 0.98) ? 'east' : '';

        let loc = (dirNS + dirEW) || 'north';
        if(outsideX || outsideY) {
          loc += 'outside';
        }
        options.legendLocation = loc.toLowerCase();
      }
    }

    if(figure.layout_3d) {
      var sc = layout.scene ?? {};
      if(sc.xaxis?.range) {
        options.xlim = plot.xlim_val = [...sc.xaxis.range];
      }
      if(sc.yaxis?.range) {
        options.ylim = plot.ylim_val = [...sc.yaxis.range];
      }
      if(sc.zaxis?.range) {
        options.zlim = plot.zlim_val = [...sc.zaxis.range];
      }
    } else {
      if(layout.xaxis?.range) {
        options.xlim = plot.xlim_val = [...layout.xaxis.range];
      }
      if(layout.yaxis?.range) {
        options.ylim = plot.ylim_val = [...layout.yaxis.range];
      }
    }

    if(layout.font)   {
      options.font   = JSON.parse(JSON.stringify(layout.font));
    }
    if(layout.margin) {
      var {t, b, l, r} = layout.margin;
      options.margin = {
        ...(t != null && { top: t }),
        ...(b != null && { bottom: b }),
        ...(l != null && { left: l }),
        ...(r != null && { right: r })
      };
    }

    if(layout.title?.text) {
      plot.title_val  = layout.title.text;
    }

    if(figure.layout_3d) {
      var sc = layout.scene ?? {};
      if(sc.xaxis?.title?.text) {
        plot.xlabel_val = sc.xaxis.title.text;
      }
      if(sc.yaxis?.title?.text) {
        plot.ylabel_val = sc.yaxis.title.text;
      }
      if(sc.zaxis?.title?.text) {
        plot.zlabel_val = sc.zaxis.title.text;
      }
    } else {
      if(layout.xaxis?.title?.text) {
        plot.xlabel_val = layout.xaxis.title.text;
      }
      if(layout.yaxis?.title?.text) {
        plot.ylabel_val = layout.yaxis.title.text;
      }
    }

    if(figure.layout_3d) {
      var sc = layout.scene ?? {};

      if(sc.aspectratio) {
        var {x = 1, y = 1, z = 1} = sc.aspectratio;
        var minAR = Math.min(x, y, z), maxAR = Math.max(x, y, z);
        var approxEqual = (maxAR - minAR) < 1e-6;
        plot.axis_style_val = approxEqual ? 'equal' : 'normal';
      }

      if(sc.camera?.eye) {
        var {x: ex = 1, y: ey = 1, z: ez = 1} = sc.camera.eye;
        var radius = Math.hypot(ex, ey, ez);
        var azimuth = (Math.atan2(ey, ex) * 180 / Math.PI + 360) % 360;
        var elevation = Math.asin(ez / radius) * 180 / Math.PI;
        plot.view_val = [azimuth, elevation];

        if(sc.aspectratio && plot.xlim_val && plot.ylim_val && plot.zlim_val) {
          var dx = Math.abs(plot.xlim_val[1] - plot.xlim_val[0]);
          var dy = Math.abs(plot.ylim_val[1] - plot.ylim_val[0]);
          var dz = Math.abs(plot.zlim_val[1] - plot.zlim_val[0]);
          var maxRange = Math.max(dx, dy, dz);
          var intrinsicAR = { x: dx / maxRange, y: dy / maxRange, z: dz / maxRange };
          var {x: ax = 1, y: ay = 1, z: az = 1} = sc.aspectratio;
          var zoom = (ax / (intrinsicAR.x || 1) +
                        ay / (intrinsicAR.y || 1) +
                        az / (intrinsicAR.z || 1)) / 3;
          plot.zoom_val = zoom;
        }
      }
    } else {
      plot.axis_style_val =
        layout.yaxis?.scaleanchor === 'x' ? 'equal' : 'normal';
    }
    figure.plot.options = options;
  }
}

exports.PRDC_JSLAB_PLOTTER = PRDC_JSLAB_PLOTTER;
