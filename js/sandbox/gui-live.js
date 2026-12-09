/**
 * @file JSLAB Live Script control state
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Owns control callbacks and inline figures for evaluated Live Script sections.
 */
class PRDC_JSLAB_LIVE_CONTROLS {
  constructor(jsl) {
    this.jsl = jsl;
    this.sections = new Map();
    this.active = null;
  }

  create(id) {
    const section = { id, output: [], controls: [], next_layout: 0, figures: {}, active_figure: -1, fid: 0 };
    if(id) this.sections.set(id, section);
    return section;
  }

  release(id) {
    const section = this.sections.get(id);
    if(!section) return;
    this.sections.delete(id);
    if(section !== this.active) this.dispose(section);
  }

  releaseAll() {
    for(const id of this.sections.keys()) this.release(id);
  }

  /** Retires live callbacks and figures when the evaluator stack is terminated. */
  interrupt() {
    const section = this.active;
    this.active = null;
    this.jsl.inter.figures._restoreLiveFigures();
    if(section && !this.sections.has(section.id)) this.dispose(section);
    this.releaseAll();
  }

  dispose(section) {
    for(const fid of Object.keys(section.figures)) {
      this.jsl.inter.figures._closedFigure(fid, section.figures);
    }
    section.controls.length = 0;
  }

  /**
   * Registers an inline control and returns its initial value.
   * @param {Object} control Validated control definition.
   * @param {Function} callback Workspace callback.
   * @param {number} [figure] Inline output identifier.
   * @param {number} [parent] Layout container identifier.
   * @returns {*} Initial control value.
   */
  add(control, callback, figure, parent) {
    const section = this._currentSection();
    control.id = section.controls.length;
    if(figure !== undefined) control.figure = figure;
    if(parent !== undefined) control.parent = parent;
    section.controls.push({ control, callback });
    section.output.push({ type: 'control', control });
    return control.value;
  }

  /** Publishes a layout container with an identifier scoped to its section. */
  addLayout(layout) {
    const section = this._currentSection();
    layout.id = section.next_layout++;
    section.output.push({ type: 'layout', layout });
  }

  /** Resolves the live section that still owns newly created output. */
  _currentSection() {
    const section = this.active;
    if(!section?.id || this.sections.get(section.id) !== section) {
      throw new Error(this.jsl.inter.lang.currentString(816));
    }
    return section;
  }
}

exports.PRDC_JSLAB_LIVE_CONTROLS = PRDC_JSLAB_LIVE_CONTROLS;
