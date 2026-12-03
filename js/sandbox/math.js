/**
 * @file JSLAB library math submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB math submodule.
 */
class PRDC_JSLAB_LIB_MATH {

  /**
   * Constructs the math submodule, initializing mathematical constants and functions.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    // Additional math constants
    if(this.jsl.inter.env.math) {

      /**
       * Pi number.
       * @type {number}
       */
      this.Pi = this.jsl.inter.env.math.pi;

      /**
       * Coefficient for converting degrees to radians.
       * @type {number}
       */
      this.d2r = this.jsl.inter.env.math.pi / 180;

      /**
       * Coefficient for converting radians to degrees.
       * @type {number}
       */
      this.r2d = 1 / this.d2r;
    }

    /**
     * Floating-point relative accuracy
     * @type {number}
     */
    this.eps = 1E-7;

    /**
     * Floating-point relative accuracy
     * @type {number}
     */
    this.EPS = this.eps;
  }

  /**
   * Seeds the random number generator with the provided arguments.
   * @param {...any} args - Arguments used to seed the random generator.
   * @returns {any} The result from the seeded random generator.
   */
  seedRandom(...args) {
    return this.jsl.inter.env.seedRandom(...args);
  }

  /**
   * Performs linear interpolation on a set of data points.
   * @param {Array} x The x-values of the data points.
   * @param {Array} y The y-values of the data points, corresponding to each x-value.
   * @param {Number|Array} xq The x-value(s) for which to interpolate a y-value.
   * @param {String} mode The mode of interpolation. Use 'extrap' for extrapolation.
   * @returns {Number|Array} The interpolated y-value(s) at xq.
   */
  interp(x, y, xq, mode = 'none') {
    const indexed_samples = Array.isArray(x) || (ArrayBuffer.isView(x) && typeof x.every === 'function');
    const ordered = Array.isArray(xq) && xq.length > 1 && indexed_samples &&
      x.every((value, index) => Number.isFinite(value) && (!index || value >= x[index - 1]));
    let after_start, before_end;
    const adjacent = (edge, direction) => {
      let neighbor = -1, distance = Infinity;
      for(let i = 0; i < x.length; i++) {
        const offset = direction * (x[i] - x[edge]);
        if(offset > 0 && (neighbor < 0 || offset < distance || (direction < 0 && offset === distance))) {
          neighbor = i;
          distance = offset;
        }
      }
      return neighbor;
    };
    const interpolate = (xqi) => {
      let left = -1, right = x.length;
      if(ordered && typeof xqi === 'number') {
        // Find the first greater sample. The preceding sample is the last exact match.
        let lo = 0, hi = x.length;
        while(lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if(x[mid] <= xqi) lo = mid + 1;
          else hi = mid;
        }
        right = lo;
        left = lo - 1;
        if(left >= 0 && x[left] === xqi) return y[left];
      } else {
        const exact = x.lastIndexOf(xqi);
        if(exact >= 0) return y[exact];
        let x1 = null, x2 = null;
        for(const v of x) {
          if(v < xqi && (x1 === null || v > x1)) x1 = v;
          if(v > xqi && (x2 === null || v < x2)) x2 = v;
        }
        if(x1 !== null) left = x.lastIndexOf(x1);
        if(x2 !== null) right = x.indexOf(x2);
      }

      // Use the nearest distinct pair only when the query lies outside the samples.
      if(mode === 'extrap' && (left < 0 || right === x.length)) {
        const lower = left < 0;
        const edge = lower ? right : left;
        if(edge === x.length) return NaN;
        const neighbor = lower ? (after_start ??= adjacent(edge, 1)) : (before_end ??= adjacent(edge, -1));
        if(neighbor < 0) return NaN;
        const gradient = (y[neighbor] - y[edge]) / (x[neighbor] - x[edge]);
        return y[edge] + (xqi - x[edge]) * gradient;
      }

      // Interpolate between x1 and x2
      if(left >= 0 && right < x.length) {
        const x1 = x[left], x2 = x[right];
        const span = x2 - x1;
        const y1 = y[left], y2 = y[right];
        const change = y2 - y1;
        const offset = xqi - x1;
        const product = offset * change;
        if(Number.isFinite(span) && Number.isFinite(product) && (product !== 0 || change === 0)) {
          return y1 + product / span;
        }
        const fraction = span === Infinity ? (xqi / 2 - x1 / 2) / (x2 / 2 - x1 / 2) : offset / span;
        if(!Number.isFinite(change) && Number.isFinite(y1) && Number.isFinite(y2)) {
          return (1 - fraction) * y1 + fraction * y2;
        }
        return y1 + fraction * change;
      }

      // Return NaN if no valid interpolation point is found
      return NaN;
    };

    // If xq is an array, map over each element
    return Array.isArray(xq) ? xq.map(interpolate) : interpolate(xq);
  }

  /**
   * Computes the gradient of a 2D grid.
   * @param {Array} x - X coordinates.
   * @param {Array} y - Y coordinates.
   * @param {Array[]} z - 2D data array.
   * @param {number} [N_a=11] - Neighborhood size.
   * @returns {Array[]} Gradient components [dz_x, dz_y].
   */
  gridGradient(x, y, z, N_a = 11) {
    const rows = z.length;
    const cols = z[0]?.length ?? 0;
    const { array } = this.jsl.inter;
    const dz_x = array.zeros(rows, cols);
    const dz_y = array.zeros(rows, cols);
    const mean_x = array.zeros(rows, cols);
    const mean_y = array.zeros(rows, cols);

    const difference = (first, last, first_coordinate, last_coordinate) => {
      const distance = last_coordinate - first_coordinate;
      return Number.isFinite(distance) && distance !== 0 ? (last - first) / distance : 0;
    };
    const gradient = (previous, current, next, axis, index) => {
      if(Number.isFinite(previous) && Number.isFinite(next)) {
        return difference(previous, next, axis[index - 1], axis[index + 1]);
      }
      if(!Number.isFinite(current)) return 0;
      if(Number.isFinite(next)) return difference(current, next, axis[index], axis[index + 1]);
      if(Number.isFinite(previous)) return difference(previous, current, axis[index - 1], axis[index]);
      return 0;
    };

    for(let row = 0; row < rows; row++) {
      for(let col = 0; col < cols; col++) {
        const value = z[row][col];
        dz_x[row][col] = gradient(z[row][col - 1], value, z[row][col + 1], x, col);
        dz_y[row][col] = gradient(z[row - 1]?.[col], value, z[row + 1]?.[col], y, row);
      }
    }

    const before = Math.floor(N_a / 2);
    const after = N_a === Infinity ? Infinity : Math.ceil(N_a) - before - 1;
    const max_offset = Math.max(rows, cols) - 1;
    const whole_grid = rows > 0 && cols > 0 && before >= max_offset && after >= max_offset;
    const output_rows = whole_grid ? 1 : rows;
    const output_cols = whole_grid ? 1 : cols;
    for(let row = 0; row < output_rows; row++) {
      const first_row = Math.max(0, row - before);
      const last_row = Math.min(rows - 1, row + after);
      for(let col = 0; col < output_cols; col++) {
        const first_col = Math.max(0, col - before);
        const last_col = Math.min(cols - 1, col + after);
        let sum_x = 0, sum_y = 0, count_x = 0, count_y = 0;
        for(let neighbor_row = first_row; neighbor_row <= last_row; neighbor_row++) {
          for(let neighbor_col = first_col; neighbor_col <= last_col; neighbor_col++) {
            const gx = dz_x[neighbor_row][neighbor_col];
            const gy = dz_y[neighbor_row][neighbor_col];
            if(gx !== 0) {
              sum_x += gx;
              count_x++;
            }
            if(gy !== 0) {
              sum_y += gy;
              count_y++;
            }
          }
        }
        mean_x[row][col] = count_x ? sum_x / count_x : 0;
        mean_y[row][col] = count_y ? sum_y / count_y : 0;
      }
    }

    if(whole_grid) {
      const gx = mean_x[0][0];
      const gy = mean_y[0][0];
      for(let row = 0; row < rows; row++) {
        mean_x[row].fill(gx);
        mean_y[row].fill(gy);
      }
    }

    return [mean_x, mean_y];
  }

  /**
   * Interpolates grid data using the specified method.
   * @param {Array} x - X coordinates.
   * @param {Array} y - Y coordinates.
   * @param {Array} z - Data values.
   * @param {Array} xq - Query X coordinates in output column order.
   * @param {Array} yq - Query Y coordinates in output row order.
   * @param {string} [method="linear"] - Interpolation method.
   * @param {Object} [opts_in] - Optional settings.
   * @returns {Array[]} Interpolated grid [xq, yq, zq].
   */
  gridData(x, y, z, xq, yq, method = "linear", opts_in) {
    var opts = {
      N_a: 11,
      k_e: 0.05,
      Ngx: 5,
      Ngy: 1,
      extrap: true,
      ...opts_in
    };

    function isBetween(A, lower, upper) {
      var B = [];
      for(var i = 0; i < A.length; i += 1) {
        const value = A[i];
        if(value >= lower && value <= upper) {
          B.push(i);
        }
      }
      return B;
    }

    const partitionLimits = (queries, count) => {
      let lower = Infinity, upper = -Infinity;
      for(let index = 0; index < queries.length; index++) {
        const value = queries[index];
        if(value < lower) lower = value;
        if(value > upper) upper = value;
      }
      return this.jsl.inter.array.linspace(lower, upper, count + 1);
    };

    var q_ids = [];
    var i_ids = [];

    var limits_x = partitionLimits(xq, opts.Ngx);
    var limits_y = partitionLimits(yq, opts.Ngy);

    const y_partitions = [];
    for(let j = 0; j < opts.Ngy; j++) {
      const lower = limits_y[j];
      const upper = limits_y[j + 1];
      const padding = (upper - lower) * opts.k_e;
      y_partitions.push({ samples: isBetween(y, lower - padding, upper + padding), query: isBetween(yq, lower, upper) });
    }
    for(let i = 0; i < opts.Ngx; i++) {
      const lower = limits_x[i];
      const upper = limits_x[i + 1];
      const padding = (upper - lower) * opts.k_e;
      const samples_x = isBetween(x, lower - padding, upper + padding);
      const query_x = isBetween(xq, lower, upper);
      for(const partition of y_partitions) {
        i_ids.push(this.jsl.inter.array.arrayIntersect(samples_x, partition.samples));
        const query_indices = [];
        for(const column of query_x) {
          for(const row of partition.query) query_indices.push([column, row]);
        }
        q_ids.push(query_indices);
      }
    }

    // Interpolation
    var zq = this.jsl.inter.array.NaNs(yq.length, xq.length);
    if(method == 'nearest') {
      for(var i = 0; i < q_ids.length; i++) {
        var gc_q_ids = q_ids[i];
        var gc_i_ids = i_ids[i];
        for(var j = 0; j < gc_q_ids.length; j++) {
          const [column, row] = gc_q_ids[j];
          const query_x = xq[column];
          const query_y = yq[row];
          var L_min;
          for(var k = 0; k < gc_i_ids.length; k++) {
            var L = Math.sqrt(Math.pow(x[gc_i_ids[k]] - query_x, 2) + Math.pow(y[gc_i_ids[k]] - query_y, 2));
            if(k == 0 || L < L_min) {
              L_min = L;
              zq[row][column] = z[gc_i_ids[k]];
            }
          }
        }
      }
    } else if(method == 'linear') {
      for(var i = 0; i < q_ids.length; i++) {
        var gc_q_ids = q_ids[i];
        var gc_i_ids = i_ids[i];

        // Delaunay triangulation
        var points = [];
        for(var j = 0; j < gc_i_ids.length; j++) {
          points.push([x[gc_i_ids[j]], y[gc_i_ids[j]], z[gc_i_ids[j]]]);
        }
        var triangles = this.jsl.inter.geometry.delaunayTriangulation(points);

        // Locate point (xq, yq) in triangle and calculate zq
        for(var j = 0; j < gc_q_ids.length; j++) {
          var point = [xq[gc_q_ids[j][0]], yq[gc_q_ids[j][1]], 0];
          for(var k = 0; k < triangles.length; k++) {
            if(triangles[k].contains(point)) {
              zq[gc_q_ids[j][1]][gc_q_ids[j][0]] = triangles[k].valueAt(point);
              break;
            }
          }
        }
      }

      if(opts.extrap) {
        // Extrapolation
        var zq0 = structuredClone(zq);

        // Calculate dz/dx and dz/dy for grid
        var [dz_x, dz_y] = this.gridGradient(xq, yq, zq, opts.N_a);

        for(var i = 0; i < q_ids.length; i++) {
          var gc_q_ids = q_ids[i];

          // Find nearest point with dz/dx and dz/dy
          for(var j = 0; j < gc_q_ids.length; j++) {
            var point = [
              xq[gc_q_ids[j][0]],
              yq[gc_q_ids[j][1]],
              zq[gc_q_ids[j][1]][gc_q_ids[j][0]]
            ];
            if(this.jsl._isNaN(point[2])) {
              var L_min;
              var k_min = -1;
              for(var k = 0; k < gc_q_ids.length; k++) {
                if(!this.jsl._isNaN(zq0[gc_q_ids[k][1]][gc_q_ids[k][0]])) {
                  var L = Math.sqrt(Math.pow(point[0] - xq[gc_q_ids[k][0]], 2) +
                                   Math.pow(point[1] - yq[gc_q_ids[k][1]], 2));
                  if(k_min == -1 || L < L_min) {
                    L_min = L;
                    k_min = k;
                  }
                }
              }
              if(k_min >= 0) {
                // Calculate dz and z
                var dz_x_i = dz_x[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]];
                var dz_y_i = dz_y[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]];

                var dx = xq[gc_q_ids[k_min][0]] - point[0];
                var dy = yq[gc_q_ids[k_min][1]] - point[1];
                zq[gc_q_ids[j][1]][gc_q_ids[j][0]] =
                  zq[gc_q_ids[k_min][1]][gc_q_ids[k_min][0]] -
                  dx * dz_x_i - dy * dz_y_i;
              }
            }
          }
        }
      }
    } else {
      this.jsl.inter.env.error('@gridData: ' + this.jsl.inter.lang.string(235));
    }
    return [xq, yq, zq];
  }

  /**
   * Builds a rectilinear grid (xAxis, yAxis, Z[y][x]) from flattened grid arrays.
   * Ordering can be arbitrary. Values that are NaN/Inf are ignored.
   * @param {Array} xFlat - Flattened x coordinates (length N).
   * @param {Array} yFlat - Flattened y coordinates (length N).
   * @param {Array} zFlat - Flattened z values (length N).
   * @param {Object} [tolIn] - Optional tolerance settings.
   * @param {number} [tolIn.tolX] - Quantization tolerance for x axis detection.
   * @param {number} [tolIn.tolY] - Quantization tolerance for y axis detection.
   * @returns {Object} Grid object: { xAxis, yAxis, Z, m, n, filled }.
   * @throws {Error} If inputs are invalid or the detected grid is too small.
   */
  buildGridFromFlat(xFlat, yFlat, zFlat, tolIn) {
    return this._buildGridFromFlat(xFlat, yFlat, zFlat, tolIn, 0);
  }

  /**
   * Builds a grid only when the flattened samples meet the required fill ratio.
   * @param {number[]|TypedArray} xFlat Flattened X coordinates.
   * @param {number[]|TypedArray} yFlat Flattened Y coordinates.
   * @param {number[]|TypedArray} zFlat Flattened values.
   * @param {Object|undefined} tolIn Optional axis quantization tolerances.
   * @param {number} minFill Minimum fraction of cells with finite samples.
   * @returns {Object|undefined} Reconstructed grid, or undefined below the required fill ratio.
   */
  _buildGridFromFlat(xFlat, yFlat, zFlat, tolIn, minFill) {
    const obj = this;
    const N = xFlat.length;
    if(yFlat.length !== N || zFlat.length !== N) {
      throw new Error(this.jsl.inter.lang.string(267));
    }

    const isBad = (v) => obj.jsl._isNaN(v) || !Number.isFinite(v);

    function deriveTol(arr) {
      const s = [...arr].filter(v => !isBad(v)).sort((a, b) => a - b);
      let minPos = Infinity;
      for(let i = 1; i < s.length; i++) {
        const d = s[i] - s[i - 1];
        if(d > 0 && d < minPos) {
          minPos = d;
        }
      }
      if(!isFinite(minPos)) {
        return 1e-9;
      }
      return Math.max(minPos * 1e-6, 1e-12);
    }

    const tolX = (tolIn && tolIn.hasOwnProperty('tolX')) ? tolIn.tolX : deriveTol(xFlat);
    const tolY = (tolIn && tolIn.hasOwnProperty('tolY')) ? tolIn.tolY : deriveTol(yFlat);

    const kx = (v) => Math.round(v / tolX);
    const ky = (v) => Math.round(v / tolY);

    function uniqueSortedByKey(arr, keyFn) {
      const map = new Map();
      for(const v of arr) {
        if(isBad(v)) {
          continue;
        }
        const k = keyFn(v);
        if(!map.has(k)) {
          map.set(k, v);
        }
      }
      return [...map.values()].sort((a, b) => a - b);
    }

    const xAxis = uniqueSortedByKey(xFlat, kx);
    const yAxis = uniqueSortedByKey(yFlat, ky);

    const m = xAxis.length;
    const n = yAxis.length;
    if(m < 2 || n < 2) {
      throw new Error(this.jsl.inter.lang.string(268));
    }
    // Even distinct finite samples cannot fill more cells than the input contains.
    const cell_count = m * n;
    if(N / cell_count < minFill) return;

    const xIndex = new Map(xAxis.map((v, i) => [kx(v), i]));
    const yIndex = new Map(yAxis.map((v, i) => [ky(v), i]));

    const Z = Array.from({ length: n }, () => Array(m).fill(NaN));
    const filled = Array.from({ length: n }, () => Array(m).fill(false));
    let filled_count = 0;

    for(let i = 0; i < N; i++) {
      const xv = xFlat[i], yv = yFlat[i], zv = zFlat[i];
      if(isBad(xv) || isBad(yv) || isBad(zv)) {
        continue;
      }
      const xi = xIndex.get(kx(xv));
      const yi = yIndex.get(ky(yv));
      if(xi == null || yi == null) {
        continue;
      }
      Z[yi][xi] = zv;
      if(!filled[yi][xi]) filled_count++;
      filled[yi][xi] = true;
    }

    if(filled_count / cell_count < minFill) return;
    return { xAxis, yAxis, Z, m, n, filled };
  }

  /**
   * Internal shared solver for 1D roots on a rectilinear grid.
   * Supports solving either:
   * - knownAxis = 0: known x0, solve y where z(x0, y) == z0
   * - knownAxis = 1: known y0, solve x where z(x, y0) == z0
   *
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   *
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} knownAxis - 0 => known x0 (solve y), 1 => known y0 (solve x).
   * @param {number} known0 - Known axis value (x0 if knownAxis=0, y0 if knownAxis=1).
   * @param {number} z0 - Target z value.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow known0 outside known-axis range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {Array} Array of solutions (y values if knownAxis=0, x values if knownAxis=1).
   */
  _gridSolve1D(x, y, z, knownAxis, known0, z0, opts = {}) {
    const obj = this;

    const eps = (opts.eps ?? 1e-12);
    const extrap = !!opts.extrap;

    const minFill = (opts.minFill ?? 0.98);
    const allowMissing = !!opts.allowMissing;
    const minFillIfMissing = (opts.minFillIfMissing ?? 0.50);

    // Normalize to (xAxis, yAxis, Z2D)
    let xAxis, yAxis, Z;

    const first_row = z[0];
    const zIs2D = Array.isArray(z) && (Array.isArray(first_row) ||
      (ArrayBuffer.isView(first_row) && typeof first_row.length === 'number'));

    if(zIs2D) {
      xAxis = x;
      yAxis = y;
      Z = z;
    } else {
      const required = allowMissing ? minFillIfMissing : minFill;
      const g = obj._buildGridFromFlat(x, y, z, opts.tolIn, required);
      if(!g) return [];
      xAxis = g.xAxis;
      yAxis = g.yAxis;
      Z = g.Z;
    }

    const n = Z.length;
    const m = Z[0].length;
    if(m < 2 || n < 2) {
      return [];
    }

    const knownAxisArr = (knownAxis === 0) ? xAxis : yAxis;
    const solveAxisArr = (knownAxis === 0) ? yAxis : xAxis;

    const knownLen = knownAxisArr.length;
    const solveLen = solveAxisArr.length;

    // Find bracketing indices k0, k1=k0+1 along known axis
    const first = knownAxisArr[0];
    const last = knownAxisArr[knownLen - 1];
    let k0 = -1;
    let t;
    if(known0 <= first) {
      if(!extrap && known0 < first) {
        return [];
      }
      k0 = 0;
      t = 0;
    } else if(known0 >= last) {
      if(!extrap && known0 > last) {
        return [];
      }
      k0 = knownLen - 2;
      t = 1;
    } else {
      // binary search
      let lo = 0, hi = knownLen - 2;
      while(lo <= hi) {
        const mid = (lo + hi) >> 1;
        if(knownAxisArr[mid] <= known0 && known0 <= knownAxisArr[mid + 1]) {
          k0 = mid;
          break;
        }
        if(known0 < knownAxisArr[mid]) {
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      if(k0 < 0) {
        return [];
      }
    }

    const k1 = k0 + 1;
    const d = knownAxisArr[k1] - knownAxisArr[k0];
    t ??= d !== 0 ? (known0 - knownAxisArr[k0]) / d : 0;

    function isBad(v) {
      return obj.jsl._isNaN(v) || !Number.isFinite(v);
    }
    function isFiniteNumber(v) {
      return (typeof v === "number") && isFinite(v) && !Number.isNaN(v);
    }

    // Build zslice(solveAxis) at known0
    const zslice = new Array(solveLen);

    if(knownAxis === 0) {
      // known x -> slice over y: zslice[j] from Z[j][k0..k1]
      for(let j = 0; j < solveLen; j++) {
        const zA = Z[j][k0];
        const zB = Z[j][k1];

        const Abad = isBad(zA);
        const Bbad = isBad(zB);

        if(!Abad && !Bbad) {
          zslice[j] = zA + t * (zB - zA);
        } else if(!Abad)     {
          zslice[j] = zA;
        } else if(!Bbad)     {
          zslice[j] = zB;
        } else               {
          zslice[j] = NaN;
        }
      }
    } else {
      // known y -> slice over x: zslice[i] from Z[k0..k1][i]
      for(let i = 0; i < solveLen; i++) {
        const zA = Z[k0][i];
        const zB = Z[k1][i];

        const Abad = isBad(zA);
        const Bbad = isBad(zB);

        if(!Abad && !Bbad) {
          zslice[i] = zA + t * (zB - zA);
        } else if(!Abad)     {
          zslice[i] = zA;
        } else if(!Bbad)     {
          zslice[i] = zB;
        } else               {
          zslice[i] = NaN;
        }
      }
    }

    // Find crossings zslice(s) = z0
    const sols = [];
    for(let k = 0; k < solveLen; k++) {
      const a = zslice[k];
      if(!isFiniteNumber(a)) continue;
      const fa = a - z0;
      if(Math.abs(fa) <= eps) {
        sols.push(solveAxisArr[k]);
      }
      const b = zslice[k + 1];
      if(!isFiniteNumber(b)) continue;
      const fb = b - z0;

      if(fa * fb < 0) {
        const denom = (b - a);
        if(Math.abs(denom) > eps) {
          const u = (z0 - a) / denom;
          sols.push(solveAxisArr[k] + u * (solveAxisArr[k + 1] - solveAxisArr[k]));
        }
      }
    }

    // sort + dedupe
    sols.sort((p, q) => p - q);
    const out = [];
    for(let k = 0; k < sols.length; k++) {
      if(k === 0 || Math.abs(sols[k] - sols[k - 1]) > 1e-9) {
        out.push(sols[k]);
      }
    }
    return out;
  }

  /**
   * Finds y values where z(x0, y) == z0 on a rectilinear grid.
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} x0 - Known x.
   * @param {number} z0 - Known z.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow x0 outside x-range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {Array} Array of y solutions.
   */
  gridSolveYforXZ(x, y, z, x0, z0, opts = {}) {
    return this._gridSolve1D(x, y, z, 0, x0, z0, opts);
  }

  /**
   * Finds x values where z(x, y0) == z0 on a rectilinear grid.
   * If z is a flat array, the function tries to rebuild a grid automatically.
   * Returns an array of solutions (can be empty or multiple).
   * @param {Array} x - X axis (grid) OR flattened x coordinates.
   * @param {Array} y - Y axis (grid) OR flattened y coordinates.
   * @param {Array|Array[]} z - Z grid (2D) OR flattened z values.
   * @param {number} y0 - Known Y.
   * @param {number} z0 - Known z.
   * @param {Object} [opts] - Optional settings.
   * @param {boolean} [opts.extrap=false] - Allow y0 outside y-range by clamping to edge.
   * @param {number} [opts.eps=1e-12] - Tolerance for root detection.
   * @param {Object} [opts.tolIn] - Optional tolerances for grid rebuild (passed to buildGridFromFlat).
   * @param {number} [opts.minFill=0.98] - Minimum filled ratio to accept as grid.
   * @param {boolean} [opts.allowMissing=false] - If true, allow lower fill ratio.
   * @param {number} [opts.minFillIfMissing=0.50] - Minimum filled ratio when allowMissing is true.
   * @returns {*}
   */
  gridSolveXforYZ(x, y, z, y0, z0, opts = {}) {
    return this._gridSolve1D(x, y, z, 1, y0, z0, opts);
  }

  /**
   * Calculates the output of a bilinear function based on input value, midpoint, and mid-value.
   * @param {number} x - The input value for the function.
   * @param {number} midPoint - The midpoint of the function where the slope changes.
   * @param {number} midValue - The value of the function at the midpoint.
   * @returns {number} The output value of the bilinear function.
   */
  bilinearFunction(x, midPoint, midValue) {
    var sign = 1;
    if(x < 0) {
      sign = -1;
    }
    x = Math.abs(x);
    if(x <= midPoint) {
      return sign * (midValue / midPoint) * x;
    } else {
      return sign * (((1 - midValue) / (1 - midPoint)) * (x - midPoint) + midValue);
    }
  }

  /**
   * Generates a random number between a specified range.
   * @param {Number} [min=0] The lower bound of the range.
   * @param {Number} [max] The upper bound of the range.
   * @returns {Number} A random number within the specified range.
   */
  random(min, max) {
    if(isNaN(Number(max))) {
      return Math.random();
    }
    if(isNaN(Number(min))) {
      min = 0;
    }
    return Math.random() * (max - min) + min;
  }

  /**
   * Generates a random integer within a specified range.
   * @param {Number} [min=0] The lower bound of the range.
   * @param {Number} [max] The upper bound of the range.
   * @returns {Number} A random integer within the specified range.
   */
  randInt(min, max) {
    if(isNaN(Number(max))) {
      return NaN;
    }
    if(isNaN(Number(min))) {
      min = 0;
    }
    return Math.floor(Math.random() * (max - min + 1) + min);
  }

  /**
   * Computes the arc cosine of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cosine for.
   * @returns {Number} The arc cosine of x in degrees.
   */
  acosd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acos(x), this.r2d);
  }

  /**
   * Computes the arc cotangent of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cotangent for.
   * @returns {Number} The arc cotangent of x in degrees.
   */
  acotd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acot(x), this.r2d);
  }

  /**
   * Computes the arc cosecant of x, with the result in degrees.
   * @param {Number} x The value to compute the arc cosecant for.
   * @returns {Number} The arc cosecant of x in degrees.
   */
  acscd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.acsc(x), this.r2d);
  }

  /**
   * Computes the arc secant of x, with the result in degrees.
   * @param {Number} x The value to compute the arc secant for.
   * @returns {Number} The arc secant of x in degrees.
   */
  asecd(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.asec(x), this.r2d);
  }

  /**
   * Computes the arc sine of x, with the result in degrees.
   * @param {Number} x The value to compute the arc sine for.
   * @returns {Number} The arc sine of x in degrees.
   */
  asind(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.asin(x), this.r2d);
  }

  /**
   * Computes the arc tangent of x, with the result in degrees.
   * @param {Number} x The value to compute the arc tangent for.
   * @returns {Number} The arc tangent of x in degrees.
   */
  atand(x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.atan(x), this.r2d);
  }

  /**
   * Computes the arc tangent of the quotient of its arguments, with the result in degrees.
   * @param {Number} y The y coordinate.
   * @param {Number} x The x coordinate.
   * @returns {Number} The arc tangent of y/x in degrees.
   */
  atan2d(y, x) {
    return this.jsl.inter.env.math.dotMultiply(this.jsl.inter.env.math.atan2(y, x), this.r2d);
  }

  /**
   * Computes the cosine of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cosine of x in degrees.
   */
  cosd(x) {
    return this.jsl.inter.env.math.cos(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the cotangent of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cotangent of x.
   */
  cotd(x) {
    return this.jsl.inter.env.math.cot(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the cosecant of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The cosecant of x.
   */
  cscd(x) {
    return this.jsl.inter.env.math.csc(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the secant of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The secant of x.
   */
  secd(x) {
    return this.jsl.inter.env.math.sec(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the sine of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The sine of x.
   */
  sind(x) {
    return this.jsl.inter.env.math.sin(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the tangent of x, where x is in degrees.
   * @param {Number} x The angle in degrees.
   * @returns {Number} The tangent of x.
   */
  tand(x) {
    return this.jsl.inter.env.math.tan(this.jsl.inter.env.math.dotMultiply(x, this.d2r));
  }

  /**
   * Computes the characteristic polynomial of a matrix or the polynomial from roots.
   * @param {Array} A - If `A` is a matrix (2D array), computes its characteristic polynomial.
   * If `A` is an array of roots, computes the polynomial with those roots.
   * @returns {Array} - Coefficients of the resulting polynomial.
   */
  poly(A) {
    if(Array.isArray(A[0]) || A[0]?.length) {
      return this.charpoly(A);
    }

    const p = [1];

    for(const root of A) {
      p.push(0);
      // Update from the constant term so each product uses the previous coefficients.
      for(let i = p.length - 1; i > 0; i--) {
        p[i] -= p[i - 1] * root;
      }
    }

    return p;
  }

  /**
   * Fits a polynomial of degree n to the given data points and returns the coefficients (highest degree first).
   * @param {number[]} x - The array of x-values.
   * @param {number[]} y - The array of y-values corresponding to each x-value.
   * @param {number} n - The degree of the polynomial to fit.
   * @returns {number[]} The coefficients of the fitted polynomial in descending order.
   */
  polyfit(x, y, n) {
    var p = new this.jsl.inter.env.PolynomialRegression(x, y, n);
    return p.coefficients.reverse(); // Reverse to match MATLAB's coefficient order
  }

  /**
   * Evaluates a polynomial with given coefficients at specified x-values.
   * @param {number[]} p - The coefficients of the polynomial in descending order.
   * @param {number[]} x_in - The array of x-values at which to evaluate the polynomial.
   * @returns {number[]} The resulting y-values after evaluating the polynomial at x_in.
   */
  polyval(p, x_in) {
    const count = x_in.length;
    const y_out = [];
    y_out.length = count;
    if(!count) return y_out;
    const coefficients = p.length;
    if(coefficients <= 1) return y_out.fill(p[0]);

    for(let k = 0; k < count; k++) {
      const x = x_in[k];
      let y = p[0];
      for(let i = 1; i < coefficients; i++) {
        y = y * x + p[i];
      }
      y_out[k] = y;
    }
    return y_out;
  }

  /**
   * Computes the roots of a polynomial with the given coefficients.
   * @param {number[]} p - Array of polynomial coefficients, ordered from highest degree to constant term.
   * @returns {number[]} Array of roots (real or complex) of the polynomial.
   */
  roots(p) {
    return this.jsl.inter.env.native_module.roots(p);
  }

  /**
   * Generates a string representation of a polynomial based on the provided coefficients and options.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @param {string} [opts.x_symbol='x'] - The symbol to use for the variable x.
   * @param {string} [opts.y_symbol='y'] - The symbol to use for the variable y.
   * @param {number} [opts.precision=7] - The number of decimal places for coefficients.
   * @param {string} [opts.lang] - The language format for the output ('tex', 'c', etc.).
   * @returns {string} The formatted polynomial string.
   */
  polystr(p, opts) {
    let degree = p.length - 1;
    let x_symbol = 'x';
    let y_symbol = 'y';
    let precision = 7;
    let lang;
    if(opts) {
      if(opts.hasOwnProperty('x_symbol')) {
        x_symbol = opts.x_symbol;
      }
      if(opts.hasOwnProperty('y_symbol')) {
        y_symbol = opts.y_symbol;
      }
      if(opts.hasOwnProperty('precision')) {
        precision = opts.precision;
      }
      if(opts.hasOwnProperty('lang')) {
        lang = opts.lang;
      }
    }
    let str = y_symbol + ' = ';

    for(let i = 0; i < p.length; i++) {
      let current_power = degree - i;
      let coef = p[i];

      // Skip terms with zero coefficient
      if(coef === 0) {
        continue;
      }

      // Handle the sign
      let sign_str = '';
      if(coef > 0 && i !== 0) {
        sign_str = ' + ';
      } else if(coef < 0) {
        sign_str = ' - ';
        coef = -coef; // Convert to positive for display
      }

      // Form the term based on the power of x
      let term_str;
      if(current_power > 1) {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}\\, ${x_symbol}^\{${current_power}\}`;
        } else if(lang == 'c') {
          term_str = `${sign_str}${coef.toExponential(precision)}*pow(${x_symbol}, ${current_power})`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}*${x_symbol}^${current_power}`;
        }
      } else if(current_power === 1) {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}\\, ${x_symbol}`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}*${x_symbol}`;
        }

      } else {
        if(lang == 'tex') {
          term_str = `${sign_str}\\num\{${coef.toExponential(precision)}\}`;
        } else {
          term_str = `${sign_str}${coef.toExponential(precision)}`;
        }
      }

      // Append the term to the polynomial string
      str += term_str;
    }

    return str;
  }

  /**
   * Generates a C language formatted string representation of a polynomial.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @returns {string} The polynomial string formatted for C syntax.
   */
  polystrc(p, opts) {
    if(opts) {
      opts.lang = 'c';
    } else {
      opts = {lang: 'c'};
    }
    return this.polystr(p, opts);
  }

  /**
   * Generates a LaTeX formatted string representation of a polynomial.
   * @param {number[]} p - An array of polynomial coefficients, ordered from highest degree to constant term.
   * @param {Object} [opts] - Optional settings for the polynomial string.
   * @returns {string} The polynomial string formatted for LaTeX.
   */
  polystrtex(p, opts) {
    if(opts) {
      opts.lang = 'tex';
    } else {
      opts = {lang: 'tex'};
    }
    return this.polystr(p, opts);
  }

  /**
   * Filters out spikes in a sequence by replacing sudden large changes with the previous value.
   * @param {number[]} x - The input sequence of numbers.
   * @param {number} dx_max - The maximum allowed difference between consecutive elements before considering it a spike.
   * @param {number} n - The maximum number of consecutive spikes to correct.
   * @returns {number[]} The filtered sequence with spikes removed.
   */
  spikeFilter(x, dx_max, n) {
    var c = 0;
    if(x.length > 1) {
      for(var i = 1; i < x.length; i++) {
        if(Math.abs(x[i] - x[i - 1]) > dx_max && c < n) {
          c = c + 1;
          x[i] = x[i - 1];
        } else {
          c = 0;
        }
      }
    }
    return x;
  }

  /**
   * Calculates the magnitude (absolute value) of a complex number or a real number.
   *
   * @param {number|Object} num - A real number or an object with 'real' and 'imag' properties.
   * @returns {number} The magnitude of the number.
   */
  magnitude(num) {
    if(typeof num === 'object' && num.real !== undefined && num.imag !== undefined) {
      return Math.hypot(num.real, num.imag);
    } else {
      return Math.abs(num);
    }
  }

  /**
   * Compares two numbers (real or complex) according to Octave's rules.
   *
   * @param {number|Object} a - First number to compare.
   * @param {number|Object} b - Second number to compare.
   * @returns {number} -1 if a < b, 1 if a > b, 0 if equal.
   */
  compareComplex(a, b) {
    const mag_A = this.magnitude(a);
    const mag_B = this.magnitude(b);

    if(mag_A < mag_B) {
      return -1;
    }
    if(mag_A > mag_B) {
      return 1;
    }

    // Magnitudes are equal; compare real parts
    const real_A = (typeof a === 'object') ? a.real : a;
    const real_B = (typeof b === 'object') ? b.real : b;

    if(real_A < real_B) {
      return -1;
    }
    if(real_A > real_B) {
      return 1;
    }

    // Real parts are equal; compare imaginary parts
    const imag_A = (typeof a === 'object') ? a.imag : 0;
    const imag_B = (typeof b === 'object') ? b.imag : 0;

    if(imag_A < imag_B) {
      return -1;
    }
    if(imag_A > imag_B) {
      return 1;
    }

    // Numbers are equal
    return 0;
  }

  /**
   * Finds the minimum value in an array of numbers, which can include both real numbers and complex numbers.
   * Complex numbers are represented as objects with 'real' and 'imag' properties.
   * When complex values are present, the comparison follows Octave's rules:
   * 1. Compare magnitudes (absolute values) of the numbers.
   * 2. If magnitudes are equal, compare real parts.
   * 3. If real parts are equal, compare imaginary parts.
   *
   * @param {Array<number|Object>} arr - An array of numbers or complex number objects.
   * @returns {number|Object} The minimum value found in the array.
   * @throws {TypeError} If the input is not an array.
   */
  min(arr) {
    return this._extreme(arr, 'min', -1);
  }

  /**
   * Finds the maximum value in an array of numbers, which can include both real numbers and complex numbers.
   * Complex numbers are represented as objects with 'real' and 'imag' properties.
   * When complex values are present, the comparison follows Octave's rules:
   * 1. Compare magnitudes (absolute values) of the numbers.
   * 2. If magnitudes are equal, compare real parts.
   * 3. If real parts are equal, compare imaginary parts.
   *
   * @param {Array<number|Object>} arr - An array of numbers or complex number objects.
   * @returns {number|Object} The maximum value found in the array.
   * @throws {TypeError} If the input is not an array.
   */
  max(arr) {
    return this._extreme(arr, 'max', 1);
  }

  /**
   * Clamps a value to the inclusive range [a, b].
   * Assumes a <= b.
   *
   * @param {number} v - The value to clamp.
   * @param {number} a - The lower bound.
   * @param {number} b - The upper bound.
   * @returns {number} The clamped value.
   */
  clamp(v, a, b) {
    return Math.min(b, Math.max(a, v));
  }

  /**
   * Extracts the real part of a number or an array of numbers.
   * Handles mixed inputs containing both real numbers and complex numbers.
   *
   * @param {number|Object|Array<number|Object>} input - A number, complex number object, or array thereof.
   * @returns {number|Array<number>} The real part(s) of the input.
   * @throws {TypeError} If the input is not a number, complex number object, or array.
   */
  real(input) {
    if(Array.isArray(input)) {
      return input.map((value) => this.real(value));
    } else if(typeof input === 'object' && input !== null &&
        (('real' in input) || ('imag' in input))) {
      return Number(input.real || 0);
    } else if(typeof input === 'object' && input !== null &&
        (('re' in input) || ('im' in input))) {
      return Number(input.re || 0);
    } else if(typeof input === 'number') {
      return input;
    } else {
      this.jsl.inter.env.error('@real: ' + this.jsl.inter.lang.string(192));
    }
  }

  /**
   * Extracts the imaginary part of a number or an array of numbers.
   * Handles mixed inputs containing both real numbers and complex numbers.
   *
   * @param {number|Object|Array<number|Object>} input - A number, complex number object, or array thereof.
   * @returns {number|Array<number>} The imaginary part(s) of the input.
   * @throws {TypeError} If the input is not a number, complex number object, or array.
   */
  imag(input) {
    if(Array.isArray(input)) {
      return input.map((value) => this.imag(value));
    } else if(typeof input === 'object' && input !== null &&
        (('real' in input) || ('imag' in input))) {
      return Number(input.imag || 0);
    } else if(typeof input === 'object' && input !== null &&
        (('re' in input) || ('im' in input))) {
      return Number(input.im || 0);
    } else if(typeof input === 'number') {
      return 0;
    } else {
      this.jsl.inter.env.error('@imag: ' + this.jsl.inter.lang.string(192));
    }
    return false;
  }

  /**
   * Performs cumulative trapezoidal integration on the provided data.
   * @param {...any} args - Arguments required for cumulative trapezoidal integration.
   * @returns {any} The result of the cumulative trapezoidal integration.
   */
  cumtrapz(...args) {
    return this.jsl.inter.env.native_module.cumtrapz(...args);
  }

  /**
   * Performs trapezoidal integration on the provided data.
   * @param {...any} args - Arguments required for trapezoidal integration.
   * @returns {any} The result of the trapezoidal integration.
   */
  trapz(...args) {
    return this.jsl.inter.env.native_module.trapz(...args);
  }

  /**
   * Compute the mean squared error (MSE) between two arrays.
   * @param {Array<number>} A - The first array.
   * @param {Array<number>} B - The second array.
   * @returns {number} - The mean squared error between A and B.
   * @throws {Error} - If A and B have different lengths or are not arrays.
   */
  mse(A, B) {
    if(!Array.isArray(A) || !Array.isArray(B)) {
      throw new Error(this.jsl.inter.lang.string(269));
    }

    if(A.length !== B.length) {
      throw new Error(this.jsl.inter.lang.string(270));
    }

    const n = A.length;
    const mse = A.reduce((sum, a, i) => {
      const diff = a - B[i];
      return sum + diff * diff;
    }, 0) / n;

    return mse;
  }

  /**
   * Calculates the coefficients of the characteristic polynomial of a square matrix.
   * @param {number[][]} matrix - A square matrix (2D array) for which the characteristic polynomial is computed.
   * @returns {number[]} - An array of coefficients of the characteristic polynomial.
   * @throws {Error} - Throws an error if the input is not a square matrix or has less than 2 rows/columns.
   */
  charpoly(matrix) {
    const n = matrix.length;
    if(!n) {
      throw new Error(this.jsl.inter.lang.string(271));
    }
    for(const row of matrix) {
      if(row?.length !== n) {
        throw new Error(this.jsl.inter.lang.string(271));
      }
    }

    if(n == 1) {
      return [1, -matrix[0][0]];
    }

    let p = this.jsl.inter.array.ones(n + 1);
    let a1 = [...matrix];
    for(let k = 2; k <= n; k++) {
      p[k - 1] = -1 * this.jsl.inter.env.math.sum(this.jsl.inter.env.math.diag(a1)) / (k - 1);
      a1 = this.jsl.inter.env.math.multiply(matrix, this.jsl.inter.array.plus(a1,
        this.jsl.inter.env.math.multiply(p[k - 1],
          this.jsl.inter.env.math.diag(this.jsl.inter.array.ones(n)))));
    }

    p[n] = -1 * this.jsl.inter.env.math.sum(this.jsl.inter.env.math.diag(a1)) / n;

    return p;
  }

  /**
   * Reduces mixed real and complex values using the selected ordering direction.
   * @param {Array} arr Input values.
   * @param {string} operation Numerical backend operation.
   * @param {number} direction Comparison direction.
   * @returns {*} Selected extreme value.
   */
  _extreme(arr, operation, direction) {
    if(!Array.isArray(arr)) {
      this.jsl.inter.env.error('@' + operation + ': ' + this.jsl.inter.lang.string(190));
      return;
    }
    const real_numbers = [];
    let extreme = null;
    for(const num of arr) {
      if(num == null) continue;
      if(typeof num === 'object' && num.real !== undefined && num.imag !== undefined) {
        if(!isNaN(num.real) && !isNaN(num.imag) &&
            (extreme === null || this.compareComplex(num, extreme) * direction > 0)) {
          extreme = num;
        }
      } else if(!isNaN(num)) {
        real_numbers.push(num);
      }
    }
    if(extreme === null) {
      return real_numbers.length ? this.jsl.inter.env.math[operation](real_numbers) : null;
    }
    // In a mixed array, real numbers participate in the same magnitude ordering.
    for(const num of real_numbers) {
      if(this.compareComplex(num, extreme) * direction > 0) extreme = num;
    }
    return extreme;
  }

}

exports.PRDC_JSLAB_LIB_MATH = PRDC_JSLAB_LIB_MATH;
