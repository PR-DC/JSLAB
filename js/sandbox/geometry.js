/**
 * @file JSLAB library geometry submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */


var { PRDC_JSLAB_GEOMETRY_SPACE_SEARCH } = require('./geometry-spacesearch');
var { PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D } = require('./geometry-boundaryfollow2d');
var { PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_3D } = require('./geometry-boundaryfollow3d');

const quaternion_operation = {
  conjugate: 0, norm: 1, normalize: 2, inverse: 3, multiply: 4, point: 5, frame: 6, slerp: 7,
  fromEuler: 8, toEuler: 9, fromMatrix: 10, toMatrix: 11, fromAxisAngle: 12, fromRotationVector: 13,
  minus: 14, uminus: 15, rdivide: 16, exp: 17, log: 18, power: 19, rotvec: 20, rotvecd: 21, random: 22
};

/**
 * Class for JSLAB geometry submodule.
 */
class PRDC_JSLAB_LIB_GEOMETRY {

  /**
   * Initializes a new instance of the geometry submodule, providing access to geometry manipulation utilities.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
    this._quaternion_data = new WeakMap();
  }

  /**
   * Constructs scalar-first quaternions from components or from a rotation representation.
   * @param {number|Array} [input=[]] Scalar part, component rows, Euler angles, or rotation data.
   * @param {number|Array|string} [second] Second component or form euler, eulerd, rotvec, rotvecd, rotmat, or axisangle.
   * @param {number|Array|string} [third] Third component, Euler sequence, or rotmat convention.
   * @param {number|Array|string} [fourth] Fourth component or Euler point/frame convention.
   * @returns {Object} Quaternion with compact, norm, and algebra and rotation methods.
   */
  quaternion(input = [], second, third, fourth) {
    if(second === undefined) return this._makeQuaternion(this._quaternionInput(input, 4));
    if(second === 'euler' || second === 'eulerd') {
      this._quaternionConvention(fourth ?? 'frame');
      const data = this._quaternionInput(input, 3, second === 'eulerd' ? Math.PI / 180 : 1);
      return this._makeQuaternion(this._applyQuaternion('fromEuler', data, 4, undefined, undefined,
        this._quaternionSequence(third ?? 'ZYX')));
    }
    if(second === 'rotmat') {
      return this._makeQuaternion(this._quaternionInput(this.rotm2quat(input, third ?? 'frame'), 4));
    }
    if(second === 'rotvec' || second === 'rotvecd') {
      const data = this._quaternionInput(input, 3, second === 'rotvecd' ? Math.PI / 180 : 1);
      return this._makeQuaternion(this._applyQuaternion('fromRotationVector', data, 4));
    }
    if(second === 'axisangle') {
      return this._makeQuaternion(this._applyQuaternion('fromAxisAngle', this._quaternionInput(input, 4), 4));
    }
    const { array, lang } = this.jsl.inter;
    const parts = [input, second, third, fourth];
    if(parts.every(Number.isFinite)) return this._makeQuaternion(this._quaternionInput(parts, 4));
    if(!parts.every(part => array._isNDSequence(part) && part.length === input.length)) {
      throw new RangeError(lang.string(178));
    }
    const rows = Array.from(input, (_, index) => parts.map(part => part[index]));
    return this._makeQuaternion(this._quaternionInput(rows, 4));
  }

  /**
   * Converts intrinsic Euler angles in radians to scalar-first quaternion components.
   * @param {Array|TypedArray} eul Euler angles or rows of angles in the supplied sequence.
   * @param {string} [sequence='ZYX'] Three-axis Euler sequence.
   * @returns {Array} Quaternion component vector or rows.
   */
  eul2quat(eul, sequence = 'ZYX') {
    return this._quaternionResult(this._applyQuaternion('fromEuler', this._quaternionInput(eul, 3), 4,
      undefined, undefined, this._quaternionSequence(sequence)));
  }

  /**
   * Converts quaternions to intrinsic Euler angles in radians.
   * @param {Object|Array|TypedArray} q Quaternion or scalar-first component rows.
   * @param {string} [sequence='ZYX'] Three-axis Euler sequence.
   * @returns {Array} Euler vector or rows. At a singularity the last angle is zero.
   */
  quat2eul(q, sequence = 'ZYX') {
    return this._quaternionResult(this._applyQuaternion('toEuler', this._quaternionComponents(q), 3,
      undefined, undefined, this._quaternionSequence(sequence)));
  }

  /**
   * Converts proper rotation matrices to scalar-first quaternion components.
   * @param {Array} R A 3 by 3 matrix or a 3 by 3 by N array of rotation pages.
   * @param {string} [convention='point'] Point or frame rotation matrices.
   * @returns {Array} Quaternion component vector or rows.
   */
  rotm2quat(R, convention = 'point') {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(R);
    const frame = this._quaternionConvention(convention);
    if(shape.length < 2 || shape.length > 3 || shape[0] !== 3 || shape[1] !== 3) {
      throw new RangeError(lang.string(178));
    }
    const pages = Array.from({ length: shape[2] ?? 1 }, (_, page) => Array.from({ length: 9 }, (_, index) => {
      const row = Math.floor(index / 3), column = index % 3;
      const cell = frame ? R[column][row] : R[row][column];
      return shape.length === 2 ? cell : cell[page];
    }));
    const data = this._quaternionInput(pages, 9);
    data.scalar = shape.length === 2;
    return this._quaternionResult(this._applyQuaternion('fromMatrix', data, 4));
  }

  /**
   * Converts normalized quaternion rotations to matrices.
   * @param {Object|Array|TypedArray} q Quaternion or scalar-first component rows.
   * @param {string} [convention='point'] Point or frame rotation matrices.
   * @returns {Array} A 3 by 3 matrix or a 3 by 3 by N array.
   */
  quat2rotm(q, convention = 'point') {
    const frame = this._quaternionConvention(convention);
    const { rows, scalar } = this._applyQuaternion('toMatrix', this._quaternionComponents(q), 9);
    return Array.from({ length: 3 }, (_, row) => Array.from({ length: 3 }, (_, column) => {
      const index = frame ? column * 3 + row : row * 3 + column;
      return scalar ? rows[0][index] : rows.map(page => page[index]);
    }));
  }

  /**
   * Splits quaternions into scalar-first component arrays.
   * @param {Object} q Quaternion or quaternion array.
   * @returns {Array} Scalar, i, j, and k component arrays in order.
   */
  parts(q) {
    const data = this._quaternionComponents(q);
    return Array.from({ length: 4 }, (_, index) => this._quaternionValues(data, row => row[index]));
  }

  /**
   * Negates each component of a quaternion; supports ordinary numeric inputs.
   * @param {*} q Quaternion or numeric value.
   * @returns {*} Negated quaternion or numeric result.
   */
  uminus(q) {
    if(!this._quaternion_data.has(q)) return this.jsl.inter.env.math.unaryMinus(q);
    return this._quaternionAlgebra('uminus', q);
  }

  /**
   * Divides a quaternion by multiplying it on the right by the inverse divisor.
   * @param {*} q Quaternion or numeric dividend.
   * @param {*} divisor Quaternion or numeric divisor.
   * @returns {*} Element-wise quotient.
   */
  rdivide(q, divisor) {
    if(!this._quaternion_data.has(q) && !this._quaternion_data.has(divisor)) {
      return this.jsl.inter.env.math.dotDivide(q, divisor);
    }
    return this._quaternionAlgebra('rdivide', q, divisor);
  }

  /**
   * Returns the exponential of a quaternion or a Math.js value.
   * @param {*} q Quaternion or Math.js input.
   * @param {...*} args Arguments forwarded for a non-quaternion value.
   * @returns {*} Exponential of the input.
   */
  exp(q, ...args) {
    if(!this._quaternion_data.has(q)) return this.jsl.inter.env.math.exp(q, ...args);
    return this._quaternionAlgebra('exp', q);
  }

  /**
   * Returns the principal logarithm of a quaternion or a Math.js value.
   * @param {*} q Quaternion or Math.js input.
   * @param {...*} args Arguments forwarded for a non-quaternion value.
   * @returns {*} Logarithm of the input.
   */
  log(q, ...args) {
    if(!this._quaternion_data.has(q)) return this.jsl.inter.env.math.log(q, ...args);
    return this._quaternionAlgebra('log', q);
  }

  /**
   * Raises quaternions or ordinary values to real powers element by element.
   * @param {*} q Quaternion or numeric base.
   * @param {number|Array} exponent Real exponents.
   * @returns {*} Element-wise powers.
   */
  power(q, exponent) {
    if(!this._quaternion_data.has(q)) return this.jsl.inter.env.math.dotPow(q, exponent);
    const { array } = this.jsl.inter;
    const data = this._quaternionInput(array._isNDSequence(exponent) ?
      Array.from(exponent, value => [value]) : [exponent], 1);
    return this._quaternionAlgebra('power', q, undefined, data);
  }

  /**
   * Returns quaternion rotation vectors in radians.
   * @param {Object} q Quaternion or quaternion array.
   * @returns {Array} Rotation vector or array of rotation vectors in radians.
   */
  rotvec(q) {
    return this._quaternionResult(this._applyQuaternion('rotvec', this._quaternionComponents(q), 3));
  }

  /**
   * Returns quaternion rotation vectors in degrees.
   * @param {Object} q Quaternion or quaternion array.
   * @returns {Array} Rotation vector or array of rotation vectors in degrees.
   */
  rotvecd(q) {
    return this._quaternionResult(this._applyQuaternion('rotvecd', this._quaternionComponents(q), 3));
  }

  /**
   * Generates uniformly distributed unit quaternions.
   * @param {...number|Array} dimensions Square size, separate dimensions, or a vector of dimensions.
   * @returns {Object} Quaternion value or batch.
   */
  randrot(...dimensions) {
    const { array, lang } = this.jsl.inter;
    const scalar = dimensions.length === 0;
    const sizes = dimensions.length === 1 ?
      array._isNDSequence(dimensions[0]) ? Array.from(dimensions[0]) : [dimensions[0], dimensions[0]] : dimensions;
    if((!scalar && !sizes.length) || sizes.some(size => !Number.isSafeInteger(size))) {
      throw new RangeError(lang.string(178));
    }
    const shape = !scalar ? sizes.map(size => Math.max(0, size)) : undefined;
    const rows = Array.from({ length: array._countND(shape ?? []) }, () => [Math.random(), Math.random(), Math.random()]);
    return this._makeQuaternion(this._applyQuaternion('random', { rows, scalar, shape }, 4));
  }

  /**
   * Applies quaternion arithmetic and wraps its result in the existing quaternion value.
   * @param {string} operation Kernel operation name.
   * @param {Object} q First quaternion operand.
   * @param {Object|undefined} other Optional second quaternion operand.
   * @param {Array|undefined} arguments_data Additional scalar data supplied to the kernel.
   * @returns {Object} Quaternion with the resulting components and shape.
   */
  _quaternionAlgebra(operation, q, other, arguments_data) {
    const operand = value => typeof value === 'number' ? this._quaternionInput([value, 0, 0, 0], 4) :
      this._quaternionComponents(value);
    return this._makeQuaternion(this._applyQuaternion(operation, operand(q), 4,
      other === undefined ? undefined : operand(other), arguments_data));
  }

  /**
   * Builds the quaternion value object without exposing mutable component rows.
   * @param {Object} data Scalar or batched quaternion components.
   * @returns {Object} Quaternion.
   */
  _makeQuaternion(data) {
    const apply = (operation, width, right, weights) => this._applyQuaternion(operation, data, width, right, weights);
    const from = (operation, right, weights) => this._makeQuaternion(apply(operation, 4, right, weights));
    const rotate = (operation, points) => this._quaternionResult(apply(operation, 3, this._quaternionInput(points, 3)));
    const value = Object.freeze({
      compact: () => this._quaternionResult({ ...data, rows: data.rows.map(row => row.slice()) }),
      conj: () => from('conjugate'),
      norm: () => this._quaternionValues(apply('norm', 1), row => row[0]),
      normalize: () => from('normalize'),
      inv: () => from('inverse'),
      mul: other => from('multiply', this._quaternionComponents(other)),
      parts: () => this.parts(value),
      minus: other => this._quaternionAlgebra('minus', value, other),
      uminus: () => this.uminus(value),
      rdivide: other => this.rdivide(value, other),
      exp: () => this.exp(value),
      log: () => this.log(value),
      power: exponent => this.power(value, exponent),
      rotvec: () => this.rotvec(value),
      rotvecd: () => this.rotvecd(value),
      rotatepoint: points => rotate('point', points),
      rotateframe: vectors => rotate('frame', vectors),
      slerp: (other, t) => {
        const weights = this._quaternionInput(typeof t === 'number' ? [t] : Array.from(t, weight => [weight]), 1);
        if(weights.rows.some(([weight]) => weight < 0 || weight > 1)) {
          throw new RangeError(this.jsl.inter.lang.string(178));
        }
        return from('slerp', this._quaternionComponents(other), weights);
      }
    });
    this._quaternion_data.set(value, data);
    return value;
  }

  /**
   * Normalizes the container shape for fixed-width numeric rows.
   * @param {Array|TypedArray} input Input rows.
   * @param {number} width Row width.
   * @param {number} [factor=1] Conversion factor.
   * @returns {Object} Rows and whether the input was one vector.
   */
  _quaternionInput(input, width, factor = 1) {
    const { array, lang } = this.jsl.inter;
    const shape = array._shapeND(input);
    const scalar = shape.length === 1 && shape[0] === width;
    const values = scalar ? [input] : input;
    if(!scalar && !(shape.length === 1 && shape[0] === 0) && !(shape.length === 2 && shape[1] === width)) {
      throw new RangeError(lang.string(178));
    }
    const rows = Array.from(values, row => Array.from(row, value => {
      if(!Number.isFinite(value)) throw new RangeError(lang.string(178));
      return value * factor;
    }));
    return { rows, scalar };
  }

  /**
   * Reads a quaternion value or a numeric component array.
   * @param {*} input Quaternion input.
   * @returns {Object} Quaternion rows and scalar flag.
   */
  _quaternionComponents(input) {
    return this._quaternion_data.get(input) ?? this._quaternionInput(input, 4);
  }

  /**
   * Restores scalar or row-batch result shape.
   * @param {Object} data Quaternion result.
   * @returns {Array} One component vector or rows.
   */
  _quaternionResult({ rows, scalar }) {
    return scalar ? rows[0] : rows;
  }

  /**
   * Restores quaternion scalar outputs to the shape of a generated batch.
   * @param {Object} data Quaternion rows, scalar flag, and batch shape.
   * @param {Function} read Computes one result from a component row.
   * @returns {*} Scalar or batch of computed values.
   */
  _quaternionValues({ rows, scalar, shape }, read) {
    if(scalar) return read(rows[0]);
    if(!shape) return rows.map(read);
    let index = 0;
    return this.jsl.inter.array._buildND(shape, () => read(rows[index++]));
  }

  /**
   * Encodes a valid intrinsic rotation sequence for Eigen.
   * @param {string} sequence Axis sequence.
   * @returns {number} Encoded sequence.
   */
  _quaternionSequence(sequence) {
    if(typeof sequence !== 'string' || !/^[XYZ]{3}$/.test(sequence) ||
        sequence[0] === sequence[1] || sequence[1] === sequence[2]) {
      throw new RangeError(this.jsl.inter.lang.string(178));
    }
    const [first, second, third] = Array.from(sequence, axis => 'XYZ'.indexOf(axis));
    return 9 * first + 3 * second + third;
  }

  /**
   * Identifies whether a rotation matrix is passive.
   * @param {string} convention Rotation convention.
   * @returns {boolean} True for a frame rotation.
   */
  _quaternionConvention(convention) {
    if(convention !== 'point' && convention !== 'frame') throw new RangeError(this.jsl.inter.lang.string(178));
    return convention === 'frame';
  }

  /**
   * Broadcasts single rows against compatible batches and invokes shared WASM.
   * @param {string} operation Quaternion operation name.
   * @param {Object} left Left operand rows.
   * @param {number} width Output row width.
   * @param {Object} [right] Right operand rows.
   * @param {Object} [weights] Interpolation weights.
   * @param {number} [sequence=0] Encoded Euler sequence.
   * @returns {Object} Result rows and scalar flag.
   */
  _applyQuaternion(operation, left, width, right, weights, sequence = 0) {
    const { env, lang } = this.jsl.inter;
    const operands = [left, right, weights];
    const batches = operands.filter(value => value && value.rows.length !== 1);
    const count = batches.length ? batches[0].rows.length : 1;
    const shape = operands.find(value => value?.shape && (value.rows.length === count))?.shape;
    if(batches.some(value => value.rows.length !== count || (shape && value.shape &&
        (shape.length !== value.shape.length || shape.some((size, axis) => size !== value.shape[axis]))))) {
      throw new RangeError(lang.string(178));
    }
    const inputs = operands.map(value => value ? value.rows.flat() : []);
    const steps = operands.map(value => value && value.rows.length > 1 ? value.rows[0].length : 0);
    const rows = env.native_module.quaternionOperation(quaternion_operation[operation], ...inputs, count, steps, width,
      sequence);
    return { rows, scalar: operands.every(value => !value || value.scalar), shape };
  }

  /**
   * Creates an instance of PRDC_JSLAB_GEOMETRY_SPACE_SEARCH.
   * @param {...*} args
   * @returns {PRDC_JSLAB_GEOMETRY_SPACE_SEARCH}
   */
  spaceSearch(...args) {
    return new PRDC_JSLAB_GEOMETRY_SPACE_SEARCH(this.jsl, ...args);
  }

  /**
   * Creates an instance of PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D.
   * @param {...*} args
   * @returns {PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D}
   */
  boundaryFollow2D(...args) {
    return new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_2D(this.jsl, ...args);
  }

  /**
   * Creates an instance of PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_3D.
   * @param {...*} args
   * @returns {PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_3D}
   */
  boundaryFollow3D(...args) {
    return new PRDC_JSLAB_GEOMETRY_BOUNDARY_FOLLOW_3D(this.jsl, ...args);
  }

  /**
   * Finds the nearest points in points2 for each point in points1.
   * @param {Array[]} points1 - Array of points.
   * @param {Array[]} points2 - Reference points.
   * @returns {number[]} Array of indices for nearest points.
   */
  findNearestPoints(points1, points2) {
    var L;
    var id = this.jsl.inter.array.createFilledArray(points1.length, -1);
    for(var i = 0; i < points1.length; i++) {
      var L_min;
      for(var j = 0; j < points2.length; j++) {
        if(points1[0].length == 3) {
          L = Math.sqrt(Math.pow(points1[i][0] - points2[j][0], 2) +
                        Math.pow(points1[i][1] - points2[j][1], 2) +
                        Math.pow(points1[i][2] - points2[j][2], 2));
        } else {
          L = Math.sqrt(Math.pow(points1[i][0] - points2[j][0], 2) +
                        Math.pow(points1[i][1] - points2[j][1], 2));
        }
        if(j == 0 || L < L_min) {
          L_min = L;
          id[i] = j;
        }
      }
    }
    return id;
  }

  /**
   * Finds the minimum Euclidean distance between two filled disks in 3D.
   * Overlapping disks have zero distance. Normals need not have unit length.
   * Throws for invalid inputs or if the error bound cannot be met.
   * @param {number[]} O1 First center.
   * @param {number[]} n1 First nonzero normal.
   * @param {number} r1 First nonnegative radius.
   * @param {number[]} O2 Second center.
   * @param {number[]} n2 Second nonzero normal.
   * @param {number} r2 Second nonnegative radius.
   * @returns {{L: number, lower_bound: number, P1: number[], P2: number[], iterations: number}} Distance bounds and closest points.
   */
  minDisksDistance3D(O1, n1, r1, O2, n2, r2) {
    return this.jsl.inter.env.native_module.minDisksDistance3D(O1, n1, r1, O2, n2, r2);
  }

  /**
   * Returns the shortest distance from point P to the line defined by (A, i)
   * and the closest point (P1) on that line.
   * @param {number[]} P  - point [Px, Py, Pz]
   * @param {number[]} A  - a point on the line
   * @param {number[]} i  - a unit direction vector of the line
   * @returns {{ d: number, P1: number[] }}
   * d   - shortest distance
   * P1  - point on the line with the smallest distance to P
   */
  pointLineDistance(P, A, i) {
    // P1 = A + dot(P - A, i) * i
    const PA = this.jsl.inter.minus(P, A);
    const distAlongI = this.jsl.inter.dot(PA, i);
    const P1 = this.jsl.inter.plus(A, this.jsl.inter.scale(i, distAlongI));

    // Distance = || P - P1 ||
    const d = this.jsl.inter.norm(this.jsl.inter.minus(P, P1));

    return { d, P1 };
  }

  /**
   * Computes the shortest distance from a point to a line segment in 2D.
   *
   * The point and segment endpoints are expected as objects with numeric
   * properties {x, y}. The result is the Euclidean distance to the closest
   * point on the segment.
   *
   * @param {{x:number, y:number}} p - Query point.
   * @param {{x:number, y:number}} a - Segment start point.
   * @param {{x:number, y:number}} b - Segment end point.
   * @returns {number} The minimal distance from p to the segment a-b.
   */
  pointSegmentDistance(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const apx = p.x - a.x, apy = p.y - a.y;
    const den = abx * abx + aby * aby;
    if(den <= 0) {
      return Math.hypot(apx, apy);
    }
    let t = (apx * abx + apy * aby) / den;
    t = this.jsl.inter.math.clamp(t, 0, 1);
    const cx = a.x + t * abx, cy = a.y + t * aby;
    return Math.hypot(p.x - cx, p.y - cy);
  }

  /**
   * Returns the intersection points of a circle (center O, radius r)
   * in a plane with a line passing through point P with direction i.
   * @param {number[]} P - point on the line
   * @param {number[]} i - direction vector of the line (unit)
   * @param {number[]} O - center of the circle
   * @param {number} r   - circle radius
   * @returns {{ P1: number[]|null, P2: number[]|null, flag: number }}
   * flag = 0 -> intersection (two points)
   * flag = 1 -> tangent (one point)
   * flag = 2 -> no intersection
   */
  lineCircleIntersection(P, i, O, r) {
    let P1 = null;
    let P2 = null;
    let flag = 0;

    // Distance from O to line & the closest point A
    const { d, P1: A } = this.pointLineDistance(O, P, i);

    if(d < r) {
      // Two intersection points
      const h = Math.sqrt(r * r - d * d); // half of the chord length
      P1 = this.jsl.inter.plus(A, this.jsl.inter.scale(i, h));
      P2 = this.jsl.inter.plus(A, this.jsl.inter.scale(i, -h));
      flag = 0; // intersection
    } else if(Math.abs(d - r) <= this.jsl.inter.EPS) {
      // Tangent
      P1 = A;
      flag = 1;
    } else {
      // No intersection
      flag = 2;
    }

    return { P1, P2, flag };
  }

  /**
   * Returns the line (point P, direction i) that is the intersection
   * of two planes, or indicates if they are the same or parallel.
   * @param {number[]} P1 - a point in plane 1
   * @param {number[]} n1 - normal to plane 1
   * @param {number[]} P2 - a point in plane 2
   * @param {number[]} n2 - normal to plane 2
   * @returns {{ P: number[]|null, i: number[]|null, flag: number }}
   * flag = 0 -> planes intersect
   * flag = 1 -> planes are the same
   * flag = 2 -> planes are parallel (no intersection)
   */
  planesIntersection(P1, n1, P2, n2) {
    let P = null;
    let i = null;
    let flag = 0;

    const V = this.jsl.inter.cross3D(n1, n2, 1);

    const V_norm = this.jsl.inter.norm(V);
    if(V_norm > this.jsl.inter.EPS) {
      // planes intersect
      i = this.jsl.inter.scale(V, 1.0 / V_norm); // unit direction

      // Solve for a point on the intersection line:
      // We want to solve the system:
      //   dot(n1, X) = dot(n1, P1)
      //   dot(n2, X) = dot(n2, P2)
      //
      // We'll attempt x=0, y=0, z=0 approach or check sub-determinants.
      const A = [
        [n1[0], n1[1], n1[2]],
        [n2[0], n2[1], n2[2]],
      ];
      const B = [this.jsl.inter.dot(n1, P1), this.jsl.inter.dot(n2, P2)];

      // We try ignoring one coordinate at a time (k=1 to 3):
      let solved = false;
      for(let k = 0; k < 3; k++) {
        // Indices [0,1,2], skip k => j
        const j = [0, 1, 2].filter(idx => idx !== k);

        // Build a 2x2 submatrix from A, using columns j[0], j[1]
        const subA = [
          [A[0][j[0]], A[0][j[1]]],
          [A[1][j[0]], A[1][j[1]]],
        ];
        const detSubA = subA[0][0] * subA[1][1] - subA[0][1] * subA[1][0];

        if(Math.abs(detSubA) > this.jsl.inter.EPS) {
          // We can solve
          // subA * C = B
          // C is 2x1 => we solve by 2x2 inverse
          const invDet = 1.0 / detSubA;
          const C0 = invDet * (B[0] * subA[1][1] - B[1] * subA[0][1]);
          const C1 = invDet * (-B[0] * subA[1][0] + B[1] * subA[0][0]);

          // Build full solution X
          const X = [0, 0, 0];
          X[j[0]] = C0;
          X[j[1]] = C1;
          P = X;
          solved = true;
          break;
        }
      }
      if(!solved) {
        // fallback: planes might be very close, etc.
        P = [0, 0, 0];
      }
    } else {
      // Check if they are the same plane
      // We test if P2 satisfies plane 1 => dot(n1, P1-P2)=0 (within EPS).
      const diff = this.jsl.inter.minus(P1, P2);
      if(Math.abs(this.jsl.inter.dot(n1, diff)) <= this.jsl.inter.EPS) {
        // same plane
        flag = 1;
      } else {
        // parallel planes
        flag = 2;
      }
    }

    return { P, i, flag };
  }

  /**
   * Checks if point P lies on the line segment A-B.
   * Returns 1 if on segment, 0 otherwise.
   * @param {number[]} P
   * @param {number[]} A
   * @param {number[]} B
   * @returns {number} 1 (on segment), 0 (not on segment)
   */
  isPointOnLine(P, A, B) {
    const { dot, minus, norm, scale, EPS } = this.jsl.inter;
    const segment = minus(B, A);
    const length = norm(segment);
    if(length === 0) return Number(norm(minus(P, A)) <= EPS);
    const direction = scale(segment, 1 / length);
    const projection = dot(minus(P, A), direction);
    return Number(projection >= -EPS && projection <= length + EPS &&
      this.pointLineDistance(P, A, direction).d <= EPS);
  }

  /**
   * Returns the overlapping segment (if any) between two segments P1-P2 and P3-P4,
   * or indicates no overlap.
   * @param {number[]} P1
   * @param {number[]} P2
   * @param {number[]} P3
   * @param {number[]} P4
   * @returns {{ A: number[]|null, B: number[]|null, flag: number, id1: number|null, id2: number|null }}
   */
  linesOverlap(P1, P2, P3, P4) {
    const { dot, minus, norm, scale, EPS } = this.jsl.inter;
    const no_overlap = { A: null, B: null, flag: 1, id1: null, id2: null };
    const segment = minus(P2, P1);
    const length = norm(segment);
    if(length === 0) {
      return this.isPointOnLine(P1, P3, P4) ? { A: P1, B: P1, flag: 0, id1: 1, id2: 1 } : no_overlap;
    }
    const direction = scale(segment, 1 / length);
    if(this.pointLineDistance(P3, P1, direction).d > EPS ||
        this.pointLineDistance(P4, P1, direction).d > EPS) return no_overlap;

    const t3 = dot(minus(P3, P1), direction);
    const t4 = dot(minus(P4, P1), direction);
    const lower = Math.min(t3, t4), upper = Math.max(t3, t4);
    if(lower > length || upper < 0) return no_overlap;

    const id1 = lower < 0 ? 1 : (t3 <= t4 ? 3 : 4);
    const id2 = upper >= length ? 2 : (t3 <= t4 ? 4 : 3);
    const points = [P1, P2, P3, P4];
    return { A: points[id1 - 1], B: points[id2 - 1], flag: 0, id1, id2 };
  }

  /**
   * Finds the minimal 3D distance between all pairs of points in two arrays.
   *
   * @param {number[][]} P1i - Array of 3D points (e.g. [[x1, y1, z1], [x2, y2, z2], ...]).
   * @param {number[][]} P2i - Another array of 3D points.
   * @returns {{ L: number, P1: number[], P2: number[] }}
   * L  - The minimal distance found.
   * P1 - The point in P1i corresponding to the minimal distance.
   * P2 - The point in P2i corresponding to the minimal distance.
   */
  minPointsDistance3D(P1i, P2i) {
    var P1ia = P1i.flat();
    var P2ia = P2i.flat();

    let L = Infinity;
    let I = -1;
    let J = -1;

    for(let i = 0; i < P1ia.length; i += 3) {
      for(let j = 0; j < P2ia.length; j += 3) {
        const dx = P1ia[i]   - P2ia[j];
        const dy = P1ia[i + 1] - P2ia[j + 1];
        const dz = P1ia[i + 2] - P2ia[j + 2];

        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if(dist < L) {
          L = dist;
          I = i;
          J = j;
        }
      }
    }

    const closestP1 = [P1ia[I], P1ia[I + 1], P1ia[I + 2]];
    const closestP2 = [P2ia[J], P2ia[J + 1], P2ia[J + 2]];

    return {
      L,
      P1: closestP1,
      P2: closestP2
    };
  }

  /**
   * Creates a new triangle instance.
   * @param {Array} p1 - First vertex.
   * @param {Array} p2 - Second vertex.
   * @param {Array} p3 - Third vertex.
   * @returns {PRDC_JSLAB_TRIANGLE} Triangle instance.
   */
  triangle(p1, p2, p3) {
    return new PRDC_JSLAB_TRIANGLE(this.jsl, p1, p2, p3);
  }

  /**
   * Performs Delaunay triangulation on a set of points.
   * @param {Array[]} points - Array of points.
   * @returns {PRDC_JSLAB_TRIANGLE[]} Array of triangles.
   */
  delaunayTriangulation(points) {
    if(points.length < 3) return [];
    let min_x = Infinity, min_y = Infinity;
    let max_x = -Infinity, max_y = -Infinity;
    for(const [x, y] of points) {
      min_x = Math.min(min_x, x);
      min_y = Math.min(min_y, y);
      max_x = Math.max(max_x, x);
      max_y = Math.max(max_y, y);
    }

    var dx = max_x - min_x, dy = max_y - min_y;
    if(dx === 0 || dy === 0) return [];
    var delta_max = Math.max(dx, dy) * 2;
    var p1 = [min_x - delta_max, min_y - delta_max, 0];
    var p2 = [min_x + delta_max * 2, min_y - delta_max, 0];
    var p3 = [min_x + dx / 2, min_y + delta_max * 2, 0];

    var triangles = [this.triangle(p1, p2, p3)];

    for(const point of points) {
      const edges_by_start = new Map();
      const edges = [];
      let kept = 0;
      for(const triangle of triangles) {
        if(!triangle.circumcircleContains(point)) {
          triangles[kept++] = triangle;
          continue;
        }
        for(const [start, end] of triangle.edges) {
          let ends = edges_by_start.get(start);
          const shared = ends?.get(end) ?? edges_by_start.get(end)?.get(start);
          if(shared) {
            shared.boundary = false;
          } else {
            if(!ends) edges_by_start.set(start, ends = new Map());
            const edge = { start, end, boundary: true };
            ends.set(end, edge);
            edges.push(edge);
          }
        }
      }
      triangles.length = kept;
      for(const { start, end, boundary } of edges) {
        if(boundary) triangles.push(this.triangle(start, end, point));
      }
    }

    const temporary_vertices = new Set([p1, p2, p3]);
    return triangles.filter(({ v1, v2, v3 }) =>
      !temporary_vertices.has(v1) && !temporary_vertices.has(v2) && !temporary_vertices.has(v3));
  }

  /**
   * Generates a rotation matrix to rotate from vector a to vector b.
   * @param {number[]} a - The initial unit vector.
   * @param {number[]} b - The target unit vector.
   * @returns {number[]} The rotation matrix in column-major order.
   */
  getRotationMatrix(a, b) {
    // a and b are unit vectors
    var v = this.jsl.inter.array.cross3D(a, b, 1);
    var s = this.jsl.inter.env.math.norm(v);
    var c = this.jsl.inter.array.dotVector(a, b);

    if(c <= -1 || (s === 0 && c < 0)) { // Vectors are opposite
      // Find a vector orthogonal to 'a'
      var orthogonal = [0, 0, 0];
      if(this.jsl.inter.env.math.abs(a[0]) < this.jsl.inter.env.math.abs(a[1]) &&
          this.jsl.inter.env.math.abs(a[0]) < this.jsl.inter.env.math.abs(a[2])) {
        orthogonal = [0, -a[2], a[1]];
      } else if(this.jsl.inter.env.math.abs(a[1]) < this.jsl.inter.env.math.abs(a[2])) {
        orthogonal = [-a[2], 0, a[0]];
      } else {
        orthogonal = [-a[1], a[0], 0];
      }
      orthogonal = this.jsl.inter.array.normalizeVector(orthogonal);

      // Compute rotation matrix using Householder reflection
      var o = orthogonal;
      return [
        -1 + 2 * o[0] * o[0],      2 * o[0] * o[1],      2 * o[0] * o[2],
        2 * o[1] * o[0],      -1 + 2 * o[1] * o[1],      2 * o[1] * o[2],
        2 * o[2] * o[0],           2 * o[2] * o[1], -1 + 2 * o[2] * o[2]
      ];
    } else if(s === 0) { // Vectors are the same
      // Return identity matrix
      return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    } else {
      // Compute skew-symmetric cross-product matrix of v
      var vx = this.jsl.inter.array.skewVector(v);

      // Compute R = I + vx + vx * vx * ((1 - c) / (s * s))
      var I = [1, 0, 0, 0, 1, 0, 0, 0, 1];

      var vx2 = this.jsl.inter.array.multiply(vx, vx, 3, 3, 3);

      var factor = (1 - c) / (s * s);

      var R = this.jsl.inter.array.plus(this.jsl.inter.array.plus(I, vx), this.jsl.inter.array.scale(vx2, factor));

      return R;
    }
  }

  /**
   * Transforms coordinates by scaling, rotating, and translating them.
   * @param {number[][]} coordinates - Array of coordinate points.
   * @param {number} scale_factor - Factor by which to scale the coordinates.
   * @param {number[][]} rotation_matrix - Matrix used to rotate the coordinates.
   * @param {number[]} translation - Vector used to translate the coordinates.
   * @returns {number[][]} - The transformed coordinates.
   */
  transform(coordinates, scale_factor, rotation_matrix, translation) {
    var obj = this;
    return coordinates.map(function(coordinate) {
      var transformed = obj.jsl.inter.array.plus(translation, obj.jsl.inter.array.multiply(rotation_matrix, obj.jsl.inter.array.scale(coordinate, scale_factor), 3, 3, 1));
      return transformed;
    });
  }

  /**
   * Creates 3D vectors for plotting based on provided parameters.
   * @param {number[]} xi - X coordinates of vector origins.
   * @param {number[]} yi - Y coordinates of vector origins.
   * @param {number[]} zi - Z coordinates of vector origins.
   * @param {number[]} ui - X components of vectors.
   * @param {number[]} vi - Y components of vectors.
   * @param {number[]} wi - Z components of vectors.
   * @param {number} scale - Scale factor for the vectors.
   * @param {number} angle_factor - Angle factor for arrowheads.
   * @param {Object} opts - Additional plotting options.
   * @returns {Object} - An object containing line and head trace data for plotting.
   */
  createVectors3D(xi, yi, zi, ui, vi, wi, scale = 0.3, angle_factor = 0.4, opts) {
    if(!Array.isArray(xi)) {
      xi = [xi];
    }
    if(!Array.isArray(yi)) {
      yi = [yi];
    }
    if(!Array.isArray(zi)) {
      zi = [zi];
    }
    if(!Array.isArray(ui)) {
      ui = [ui];
    }
    if(!Array.isArray(vi)) {
      vi = [vi];
    }
    if(!Array.isArray(wi)) {
      wi = [wi];
    }

    // Define the unit arrow once
    var arrowhead_length = scale * 1;
    var arrowhead_width = arrowhead_length * this.jsl.inter.env.math.tan(angle_factor);

    // Shaft points (unit arrow along x-axis)
    var shaft_start = [0, 0, 0];
    var shaft_end = [1 - arrowhead_length, 0, 0];

    // Arrowhead base points
    var arrow_tip = [1, 0, 0];  // Tip at the end of the shaft
    var arrow_left = [1 - arrowhead_length, arrowhead_width, 0];
    var arrow_right = [1 - arrowhead_length, -arrowhead_width, 0];

    // All points of the unit arrow
    var unit_arrow_points = [shaft_start, shaft_end, arrow_tip, arrow_left, arrow_right];

    var vectors = {
      line: {
        x: [],
        y: [],
        z: [],
        type: 'scatter3d', color: '#00f', mode: 'lines', showLegend: false
      },
      head: {
        x: [],
        y: [],
        z: [],
        i: [],
        j: [],
        k: [],
        type: 'mesh3d', color: '#00f', opacity: 1, flatShading: true,
        showScale: false, showLegend: false, lighting: {ambient: 1}
      }
    };

    if(typeof opts == 'object') {
      Object.assign(vectors.line, opts);
      Object.assign(vectors.head, opts);
      if(opts.hasOwnProperty('id')) {
        vectors.line.id = opts.id + '-line';
        vectors.head.id = opts.id + '-head';
      }
    }

    var vertex_index = 0;
    var x_axis = [1, 0, 0];

    for(var i = 0; i < xi.length; i++) {
      var x0 = xi[i];
      var y0 = yi[i];
      var z0 = zi[i];
      var u = ui[i];
      var v = vi[i];
      var w = wi[i];

      var vector = [u, v, w];

      // Calculate the length of the vector
      var length = this.jsl.inter.env.math.norm(vector);
      if(length === 0) {
        continue;
      } // Skip zero-length vectors

      // Normalize the direction vector
      var dir = this.jsl.inter.array.normalizeVector(vector);

      // Compute rotation matrix to rotate from x-axis to dir
      var R = this.getRotationMatrix(x_axis, dir);

      // Scale factor is the length of the vector
      var scale_factor = length;

      // Translation vector is the starting point (x0, y0, z0)
      var translation = [x0, y0, z0];

      // Transform the unit arrow points
      var transformed_points = this.transform(unit_arrow_points, scale_factor, R, translation);

      // Extract points
      var shaft_start_rot = transformed_points[0];
      var shaft_end_rot = transformed_points[1];
      var arrow_tip_rot = transformed_points[2];
      var arrow_left_rot = transformed_points[3];
      var arrow_right_rot = transformed_points[4];

      // Add shaft line to lines arrays
      vectors.line.x.push(shaft_start_rot[0], shaft_end_rot[0], null);
      vectors.line.y.push(shaft_start_rot[1], shaft_end_rot[1], null);
      vectors.line.z.push(shaft_start_rot[2], shaft_end_rot[2], null);

      // Add arrowhead edges to lines arrays
      vectors.line.x.push(
        arrow_tip_rot[0], arrow_left_rot[0], null,
        arrow_left_rot[0], arrow_right_rot[0], null,
        arrow_right_rot[0], arrow_tip_rot[0], null
      );
      vectors.line.y.push(
        arrow_tip_rot[1], arrow_left_rot[1], null,
        arrow_left_rot[1], arrow_right_rot[1], null,
        arrow_right_rot[1], arrow_tip_rot[1], null
      );
      vectors.line.z.push(
        arrow_tip_rot[2], arrow_left_rot[2], null,
        arrow_left_rot[2], arrow_right_rot[2], null,
        arrow_right_rot[2], arrow_tip_rot[2], null
      );

      // Add arrowhead vertices to mesh arrays
      vectors.head.x.push(arrow_tip_rot[0], arrow_left_rot[0], arrow_right_rot[0]);
      vectors.head.y.push(arrow_tip_rot[1], arrow_left_rot[1], arrow_right_rot[1]);
      vectors.head.z.push(arrow_tip_rot[2], arrow_left_rot[2], arrow_right_rot[2]);

      // Define the face for the current arrowhead
      vectors.head.i.push(vertex_index);
      vectors.head.j.push(vertex_index + 1);
      vectors.head.k.push(vertex_index + 2);

      // Update vertex index for the next arrow
      vertex_index += 3;
    }
    return vectors;
  }

  /**
   * Creates 3D disks for plotting based on provided parameters.
   * @param {number[]} xi - X coordinates of disk centers.
   * @param {number[]} yi - Y coordinates of disk centers.
   * @param {number[]} zi - Z coordinates of disk centers.
   * @param {number[]} ri - Radii of the disks.
   * @param {number[]} ui - X components of normal vectors (for disk orientation).
   * @param {number[]} vi - Y components of normal vectors (for disk orientation).
   * @param {number[]} wi - Z components of normal vectors (for disk orientation).
   * @param {Object} opts - Additional plotting options.
   * @returns {Object} - An object containing line and area trace data for plotting.
   */
  createDisks3D(xi, yi, zi, ri, ui, vi, wi, opts = {}) {
    if(!Array.isArray(xi)) {
      xi = [xi];
    }
    if(!Array.isArray(yi)) {
      yi = [yi];
    }
    if(!Array.isArray(zi)) {
      zi = [zi];
    }
    if(!Array.isArray(ri)) {
      ri = [ri];
    }
    if(!Array.isArray(ui)) {
      ui = [ui];
    }
    if(!Array.isArray(vi)) {
      vi = [vi];
    }
    if(!Array.isArray(wi)) {
      wi = [wi];
    }
    if(ri.length === 1 && xi.length > 1) {
      ri = new Array(xi.length).fill(ri[0]);
    }

    const { segments, ...trace_options } = opts;
    var disks = this._surfaceTraces(trace_options);

    var vertex_index = 0;
    var z_axis = [0, 0, 1];

    // Create a unit circle in the XY plane for the disk
    var points = this.circle(1, segments || 32);

    for(var i = 0; i < xi.length; i++) {
      var x0 = xi[i];
      var y0 = yi[i];
      var z0 = zi[i];
      var radius = ri[i];
      var normal = [ui[i], vi[i], wi[i]];

      if(radius === 0) {
        continue;
      } // Skip zero-radius disks

      // Normalize the normal vector to ensure it's a unit vector
      var dir = this.jsl.inter.array.normalizeVector(normal);

      // Compute rotation matrix to rotate from z-axis to the normal vector
      var R = this.getRotationMatrix(z_axis, dir);

      // Translation vector is the disk center point
      var translation = [x0, y0, z0];

      // Transform the circle points to the correct position and orientation
      var transformed_points = this.transform(points, radius, R, translation);

      // Add circle outline to line data for edges
      for(var j = 0; j < transformed_points.length; j++) {
        var point = transformed_points[j];
        disks.line.x.push(point[0]);
        disks.line.y.push(point[1]);
        disks.line.z.push(point[2]);
        if(j === transformed_points.length - 1) {
          disks.line.x.push(transformed_points[0][0], null); // Connect last to first point
          disks.line.y.push(transformed_points[0][1], null);
          disks.line.z.push(transformed_points[0][2], null);
        }
      }
      disks.line.x.push(null);
      disks.line.y.push(null);
      disks.line.z.push(null);

      // Add all points for mesh (area) data
      for(var j = 0; j < transformed_points.length; j++) {
        var point = transformed_points[j];
        disks.area.x.push(point[0]);
        disks.area.y.push(point[1]);
        disks.area.z.push(point[2]);
      }

      // Triangulation for mesh
      for(var j = 1; j < transformed_points.length - 1; j++) {
        disks.area.i.push(vertex_index);
        disks.area.j.push(vertex_index + j);
        disks.area.k.push(vertex_index + j + 1);
      }

      vertex_index += transformed_points.length;
    }
    return disks;
  }

  /**
   * Creates a rectangular planes in 3D space, oriented by a normal vector [u, v, w].
   * @param {number[]} xi - X coordinates of planes centers.
   * @param {number[]} yi - Y coordinates of planes centers.
   * @param {number[]} zi - Z coordinates of planes centers.
   * @param {number[]} width_i    - Width of the rectangle.
   * @param {number[]} height_i   - Height of the rectangle.
   * @param {number[]} ui        - X component of the plane's normal vector.
   * @param {number[]} vi        - Y component of the plane's normal vector.
   * @param {number[]} wi        - Z component of the plane's normal vector.
   * @param {Object} opts     - Additional plotting options (color, opacity, etc.).
   * @returns {Object}        - An object containing line and area trace data for plotting.
   */
  createPlanes3D(xi, yi, zi, width_i, height_i, ui, vi, wi, opts) {
    if(!Array.isArray(xi)) {
      xi = [xi];
    }
    if(!Array.isArray(yi)) {
      yi = [yi];
    }
    if(!Array.isArray(zi)) {
      zi = [zi];
    }
    if(!Array.isArray(width_i)) {
      width_i = [width_i];
    }
    if(!Array.isArray(height_i)) {
      height_i = [height_i];
    }
    if(!Array.isArray(ui)) {
      ui = [ui];
    }
    if(!Array.isArray(vi)) {
      vi = [vi];
    }
    if(!Array.isArray(wi)) {
      wi = [wi];
    }
    if(width_i.length === 1 && xi.length > 1) {
      width_i = new Array(xi.length).fill(width_i[0]);
    }
    if(height_i.length === 1 && xi.length > 1) {
      height_i = new Array(xi.length).fill(height_i[0]);
    }

    const planes = this._surfaceTraces(opts);

    // Reference axis (z-axis) that our rectangle initially lies in (XY-plane).
    // We will rotate from z-axis to our normal.
    const z_axis = [0, 0, 1];

    for(var i = 0; i < ui.length; i++) {
      // Create a symmetrical rectangle in the XY-plane, centered at (0,0,0)
      const rect_coords = this.symRectangle(width_i[i], height_i[i], 0);

      // Convert that flat array into point-triplets:
      var rectangle_points = [];
      for(let i = 0; i < rect_coords.length; i += 3) {
        rectangle_points.push([rect_coords[i], rect_coords[i + 1], rect_coords[i + 2]]);
      }

      // Normal vector
      const normal = [ui[i], vi[i], wi[i]];

      // Normalize the plane normal
      const dir = this.jsl.inter.array.normalizeVector(normal);

      // Compute rotation matrix to rotate a plane (lying in XY-plane) so its normal aligns with 'dir'
      const R = this.getRotationMatrix(z_axis, dir);

      // Rotate these points according to R
      // No scaling or translation is applied here. If you want to shift it to [x0,y0,z0], just add that translation.
      rectangle_points = this.transform(rectangle_points, 1.0, R, [xi[i], yi[i], zi[i]]);

      // Build the line trace: push each consecutive segment plus a null to break the stroke
      for(let j = 0; j < rectangle_points.length; j++) {
        var [x, y, z] = rectangle_points[j];
        planes.line.x.push(x);
        planes.line.y.push(y);
        planes.line.z.push(z);
      }
      // Insert null to break the line
      planes.line.x.push(null);
      planes.line.y.push(null);
      planes.line.z.push(null);

      // Build the mesh: we only need the first 4 unique corners for a rectangle
      // (the 5th is a repeat of the 1st).
      // Triangulate the rectangle as two triangles: (0,1,2) and (0,2,3)
      const n = 4; // We only take indices 0..3
      const base_index = planes.area.x.length;

      for(let j = 0; j < n; j++) {
        planes.area.x.push(rectangle_points[j][0]);
        planes.area.y.push(rectangle_points[j][1]);
        planes.area.z.push(rectangle_points[j][2]);
      }
      // Two triangles to form the quad
      planes.area.i.push(base_index, base_index);
      planes.area.j.push(base_index + 1, base_index + 2);
      planes.area.k.push(base_index + 2, base_index + 3);
    }
    return planes;
  }

  /**
   * Creates a lines in 3D space.
   * @param {number[]} x1i - X1 coordinates of lines.
   * @param {number[]} y1i - Y1 coordinates of lines.
   * @param {number[]} z1i - Z1 coordinates of lines.
   * @param {number[]} x2i - X2 coordinates of lines.
   * @param {number[]} y2i - Y2 coordinates of lines.
   * @param {number[]} z2i - Z2 coordinates of lines.
   * @param {Object} opts Options for the operation.
   * @returns {Object} - lines object.
   */
  createLines3D(x1i, y1i, z1i, x2i, y2i, z2i, opts) {
    if(!Array.isArray(x1i)) {
      x1i = [x1i];
    }
    if(!Array.isArray(y1i)) {
      y1i = [y1i];
    }
    if(!Array.isArray(z1i)) {
      z1i = [z1i];
    }
    if(!Array.isArray(x2i)) {
      x2i = [x2i];
    }
    if(!Array.isArray(y2i)) {
      y2i = [y2i];
    }
    if(!Array.isArray(z2i)) {
      z2i = [z2i];
    }

    const lines = {
      x: [],
      y: [],
      z: [],
      type: 'scatter3d',
      color: '#00f',
      mode: 'lines',
      showLegend: false
    };

    // Merge any provided opts into our line & area objects
    if(typeof opts === 'object') {
      Object.assign(lines, opts);
    }

    for(var i = 0; i < x1i.length; i++) {
      lines.x.push(x1i[i], x2i[i], null);
      lines.y.push(y1i[i], y2i[i], null);
      lines.z.push(z1i[i], z2i[i], null);
    }
    return lines;
  }

  /**
   * Creates a points in 3D space.
   * @param {number[]} xi - X coordinates of points.
   * @param {number[]} yi - Y coordinates of points.
   * @param {number[]} zi - Z coordinates of points.
   * @param {Object} opts Options for the operation.
   * @returns {Object} - points object.
   */
  createPoints3D(xi, yi, zi, opts) {
    if(!Array.isArray(xi)) {
      xi = [xi];
    }
    if(!Array.isArray(yi)) {
      yi = [yi];
    }
    if(!Array.isArray(zi)) {
      zi = [zi];
    }

    const points = {
      x: [],
      y: [],
      z: [],
      type: 'scatter3d',
      color: '#00f',
      mode: 'markers',
      showLegend: false
    };

    // Merge any provided opts into our line & area objects
    if(typeof opts === 'object') {
      Object.assign(points, opts);
    }

    for(var i = 0; i < xi.length; i++) {
      points.x.push(xi[i], null);
      points.y.push(yi[i], null);
      points.z.push(zi[i], null);
    }
    return points;
  }

  /**
   * Creates a points in 3D space.
   * @param {number[]} xi - X coordinates of points.
   * @param {number[]} yi - Y coordinates of points.
   * @param {number[]} zi - Z coordinates of points.
   * @param {*} texti
   * @param {*} dxi
   * @param {*} dyi
   * @param {*} dzi
   * @param {Object} opts Options for the operation.
   * @returns {Object} - points object.
   */
  createText3D(xi, yi, zi, texti, dxi, dyi, dzi, opts) {
    if(!Array.isArray(xi)) {
      xi = [xi];
    }
    if(!Array.isArray(yi)) {
      yi = [yi];
    }
    if(!Array.isArray(zi)) {
      zi = [zi];
    }
    if(!Array.isArray(texti)) {
      texti = [texti];
    }
    if(!Array.isArray(dxi)) {
      dxi = [dxi];
    }
    if(!Array.isArray(dyi)) {
      dyi = [dyi];
    }
    if(!Array.isArray(dzi)) {
      dzi = [dzi];
    }
    if(dxi.length === 1 && xi.length > 1) {
      dxi = new Array(xi.length).fill(dxi[0]);
    }
    if(dyi.length === 1 && yi.length > 1) {
      dyi = new Array(yi.length).fill(dyi[0]);
    }
    if(dzi.length === 1 && zi.length > 1) {
      dzi = new Array(zi.length).fill(dzi[0]);
    }

    const texts = {
      x: [],
      y: [],
      z: [],
      text: [],
      type: 'scatter3d',
      textposition: 'center middle',
      textfont: {
        size: 18,
        color: '#f00'
      },
      mode: 'text',
      showLegend: false
    };

    // Merge any provided opts into our line & area objects
    if(typeof opts === 'object') {
      Object.assign(texts, opts);
    }

    for(var i = 0; i < xi.length; i++) {
      texts.x.push(this.jsl.inter.plus(xi[i], dxi[i]));
      texts.y.push(this.jsl.inter.plus(yi[i], dyi[i]));
      texts.z.push(this.jsl.inter.plus(zi[i], dzi[i]));
      texts.text.push(texti[i]);
    }
    return texts;
  }

  /**
   * Creates a symmetrical rectangle in 3D space.
   * @param {number} W - Width of the rectangle.
   * @param {number} H - Height of the rectangle.
   * @param {number} [Z=0] - Z-coordinate for the rectangle plane.
   * @returns {number[]} - Array of vertex coordinates for the rectangle.
   */
  symRectangle(W, H, Z = 0) {
    return [W / 2, H / 2, Z,
      -W / 2, H / 2, Z,
      -W / 2, -H / 2, Z,
      W / 2, -H / 2, Z,
      W / 2, H / 2, Z];
  }

  /**
   * Helper method to generate points for a circle in the XY plane.
   * @param {number} radius - Radius of the circle.
   * @param {number} segments - Number of segments for the circle.
   * @returns {number[][]} - Array of points forming the circle.
   */
  circle(radius, segments) {
    if(!Number.isFinite(segments) || segments > 0xffffffff) {
      throw new RangeError('Segment counts must be finite and fit in an array.');
    }
    var points = [];
    for(var i = 0; i < segments; i++) {
      var angle = 2 * Math.PI * i / segments;
      points.push([radius * Math.cos(angle), radius * Math.sin(angle), 0]);
    }
    return points;
  }

  /**
   * Helper method to generate points for a disk in the XY plane.
   * @param {number} radius - Radius of the disk.
   * @param {number} segments_a - Number of angular segments for the disk.
   * @param {number} segments_r - Number of radial segments for the disk.
   * @returns {number[][]} - Array of points forming the disk.
   */
  disk(radius, segments_a, segments_r) {
    if(!Number.isFinite(segments_a) || !Number.isFinite(segments_r) ||
        Math.floor(segments_a) * Math.floor(segments_r) >= 0xffffffff) {
      throw new RangeError('Segment counts must be finite and fit in an array.');
    }
    var points = [[0, 0, 0]];
    if(segments_a < 1 || segments_r < 1) return points;
    for(var j = 1; j <= segments_r; j++) {
      var r = radius * j / segments_r;
      for(var i = 1; i <= segments_a; i++) {
        var angle = 2 * Math.PI * i / segments_a;
        points.push([r * Math.cos(angle), r * Math.sin(angle), 0]);
      }
    }
    return points;
  }

  /**
   * Generates the boundary of a 3D shape based on points and a shrink factor.
   * @param {number[][]} points - Array of points defining the shape.
   * @param {number} [shrink=0.5] - Factor by which to shrink the boundary.
   * @returns {Array} - An array containing boundary facets and the volume.
   */
  boundary3D(points, shrink = 0.5) {
    var shp = new this.jsl.inter.env.AlphaShape3D();
    try {
      shp.newShape(points);

      var Acrit = shp.getCriticalAlpha('one-region');
      var spec = shp.getAlphaSpectrum();

      var idx = spec.indexOf(Acrit);
      var subspec = spec.slice(idx);

      var idx = Math.max(Math.ceil((1 - shrink) * subspec.length) - 1, 0);
      var alphaval = subspec[idx];

      shp.setAlpha(alphaval);
      var V = shp.getVolume();
      var bf = shp.getBoundaryFacets();
      return [bf, V];
    } finally {
      shp.dispose();
    }
  }

  /**
   * Writes geometry data to an OFF file.
   * @param {string} filename - The path to the OFF file.
   * @param {number[][]} vertices - Array of vertex coordinates.
   * @param {number[][]} faces - Array of face indices.
   * @returns {void}
   */
  writeOff(filename, vertices, faces) {
    var shp = new this.jsl.inter.env.AlphaShape3D();
    try {
      shp.writeOff(filename, vertices, faces);
    } finally {
      shp.dispose();
    }
  }

  /**
   * Reads an OFF file and returns the vertices and faces.
   * @param {string} filename - The path to the OFF file.
   * @returns {{ vertices: number[][], faces: number[][] }} - An object containing vertices and faces arrays.
   * @throws Will throw an error if the file cannot be read or is not a valid OFF file.
   */
  readOff(filename) {
    const { env, lang } = this.jsl.inter;
    const data = env.readFileSync(filename, 'utf8');
    const tokens = data.matchAll(/#[^\r\n]*|[^\s#]+/g);
    const next = () => {
      for(let token = tokens.next(); !token.done; token = tokens.next()) {
        if(token.value[0][0] !== '#') return token.value[0];
      }
    };
    const fail = id => env.error('@readOff: ' + lang.string(id));
    const validCount = value => Number.isSafeInteger(value) && value >= 0;

    if(next() !== 'OFF') return fail(193);
    const vertex_count = Number(next());
    const face_count = Number(next());
    const edge_count = Number(next());
    if(!validCount(vertex_count) || !validCount(face_count) || !Number.isSafeInteger(edge_count)) return fail(194);

    const vertices = [];
    for(let i = 0; i < vertex_count; i++) {
      const vertex = [Number(next()), Number(next()), Number(next())];
      if(!vertex.every(Number.isFinite)) return fail(195);
      vertices.push(vertex);
    }

    const faces = [];
    for(let i = 0; i < face_count; i++) {
      const count = Number(next());
      if(!validCount(count)) return fail(196);
      const face = [];
      for(let j = 0; j < count; j++) {
        const index = Number(next());
        if(!validCount(index) || index >= vertex_count) return fail(196);
        face.push(index);
      }
      faces.push(face);
    }
    return [vertices, faces];
  }

  /**
   * Creates independent line and filled surface traces with common plot options.
   * @param {Object} opts Plot options.
   * @returns {Object} Line and area traces.
   */
  _surfaceTraces(opts) {
    var traces = {
      line: {
        x: [],
        y: [],
        z: [],
        type: 'scatter3d', color: '#00f', mode: 'lines', showLegend: false
      },
      area: {
        x: [],
        y: [],
        z: [],
        i: [],
        j: [],
        k: [],
        type: 'mesh3d', color: '#00f', opacity: 1, flatShading: true,
        showScale: false, showLegend: false, lighting: {ambient: 1}
      }
    };

    if(typeof opts == 'object') {
      Object.assign(traces.line, opts);
      Object.assign(traces.area, opts);
      if(opts.hasOwnProperty('id')) {
        traces.line.id = opts.id + '-line';
        traces.area.id = opts.id + '-area';
      }
    }

    return traces;
  }

}

exports.PRDC_JSLAB_LIB_GEOMETRY = PRDC_JSLAB_LIB_GEOMETRY;

/**
 * Class for JSLAB triangle.
 */
class PRDC_JSLAB_TRIANGLE {

  #jsl;
  static #coordinate_bits = new DataView(new ArrayBuffer(8));

  /**
   * Creates a new triangle instance.
   * @constructor
   * @param {Object} jsl - Reference to the main JSLAB object.
   * @param {Array} p1 - First vertex.
   * @param {Array} p2 - Second vertex.
   * @param {Array} p3 - Third vertex.
   * @param {*} v1
   * @param {*} v2
   * @param {*} v3
   */
  constructor(jsl, v1, v2, v3) {
    this.#jsl = jsl;
    this._set(v1, v2, v3);
  }

  /**
   * Sets the triangle vertices and edges.
   * @param {Array} v1 - First vertex.
   * @param {Array} v2 - Second vertex.
   * @param {Array} v3 - Third vertex.
   * @returns {void}
   */
  _set(v1, v2, v3) {
    if(Array.isArray(v1[0])) {
      v3 = v1[2];
      v2 = v1[1];
      v1 = v1[0];
    }

    this.v1 = v1 || [];
    this.v2 = v2 || [];
    this.v3 = v3 || [];
    this.edges = [
      [v1, v2], [v2, v3], [v3, v1]
    ];
  }

  /**
   * Checks if the triangle's circumcircle contains a point.
   * @param {Array} point - The point to test.
   * @returns {boolean} True if inside the circumcircle.
   */
  circumcircleContains(point) {
    var ax = this.v1[0], ay = this.v1[1];
    var bx = this.v2[0], by = this.v2[1];
    var cx = this.v3[0], cy = this.v3[1];
    var dx = point[0], dy = point[1];

    var ax_ = ax - dx, ay_ = ay - dy;
    var bx_ = bx - dx, by_ = by - dy;
    var cx_ = cx - dx, cy_ = cy - dy;

    const a_lift = ax_ * ax_ + ay_ * ay_;
    const b_lift = bx_ * bx_ + by_ * by_;
    const c_lift = cx_ * cx_ + cy_ * cy_;
    const bc1 = bx_ * cy_, bc2 = cx_ * by_;
    const ca1 = cx_ * ay_, ca2 = ax_ * cy_;
    const ab1 = ax_ * by_, ab2 = bx_ * ay_;
    const det = a_lift * (bc1 - bc2) + b_lift * (ca1 - ca2) + c_lift * (ab1 - ab2);
    // Each sum of absolute cross products is bounded by the mean of its two squared lengths.
    const roundoff = 8 * Number.EPSILON * (a_lift * (b_lift + c_lift) + b_lift * c_lift);
    const turn1 = (bx - ax) * (cy - ay), turn2 = (by - ay) * (cx - ax);
    const orientation = turn1 - turn2;
    if(Math.abs(det) > roundoff && Math.abs(orientation) >
        8 * Number.EPSILON * (Math.abs(turn1) + Math.abs(turn2))) {
      return (det > 0) === (orientation > 0);
    }
    return PRDC_JSLAB_TRIANGLE.#exactCircumcircle([ax, ay, bx, by, cx, cy, dx, dy]);
  }

  /**
   * Computes the determinant signs exactly for coordinates near the circle or a collinear triangle.
   * @param {number[]} coordinates Triangle vertices followed by the query point, in XY order.
   * @returns {boolean} Whether the point is strictly inside a nondegenerate triangle's circumcircle.
   */
  static #exactCircumcircle(coordinates) {
    if(!coordinates.every(Number.isFinite)) return false;
    const bits = PRDC_JSLAB_TRIANGLE.#coordinate_bits;
    let exponent = Infinity;
    const parts = coordinates.map(value => {
      if(value === 0) return [0n, 0];
      bits.setFloat64(0, value);
      const high = bits.getUint32(0);
      const encoded = (high >>> 20) & 0x7ff;
      const power = Math.max(1, encoded) - 1075;
      const mantissa = BigInt(((high & 0xfffff) + (encoded ? 0x100000 : 0)) * 0x100000000 + bits.getUint32(4));
      exponent = Math.min(exponent, power);
      return [value < 0 ? -mantissa : mantissa, power];
    });
    // Scale the original binary coordinates to integers with a common exponent.
    const [ax, ay, bx, by, cx, cy, dx, dy] = parts.map(([mantissa, power]) =>
      mantissa === 0n ? 0n : mantissa << BigInt(power - exponent));
    const a_x = ax - dx, a_y = ay - dy;
    const b_x = bx - dx, b_y = by - dy;
    const c_x = cx - dx, c_y = cy - dy;
    const ab = a_x * b_y - b_x * a_y;
    const bc = b_x * c_y - c_x * b_y;
    const ca = c_x * a_y - a_x * c_y;
    const orientation = ab + bc + ca;
    const det = (a_x * a_x + a_y * a_y) * bc + (b_x * b_x + b_y * b_y) * ca +
      (c_x * c_x + c_y * c_y) * ab;
    return (det > 0n && orientation > 0n) || (det < 0n && orientation < 0n);
  }

  /**
   * Determines if a point is inside the triangle.
   * @param {Array} point - The point to check.
   * @returns {boolean} True if the point is inside.
   */
  contains(point) {
    var sign = (v1, v2, v3) =>
      (v1[0] - v3[0]) * (v2[1] - v3[1]) - (v2[0] - v3[0]) * (v1[1] - v3[1]);

    var d1 = sign(point, this.v1, this.v2);
    var d2 = sign(point, this.v2, this.v3);
    var d3 = sign(point, this.v3, this.v1);

    return (d1 >= 0 && d2 >= 0 && d3 >= 0)
      || (d1 <= 0 && d2 <= 0 && d3 <= 0);
  }

  /**
   * Computes the interpolated value at a point using barycentric coordinates.
   * @param {Array} point - The query point.
   * @returns {number} Interpolated value.
   */
  valueAt(point) {
    const denom = ((this.v2[1] - this.v3[1]) * (this.v1[0] - this.v3[0]) +
                   (this.v3[0] - this.v2[0]) * (this.v1[1] - this.v3[1]));

    // Compute barycentric coordinates
    const alpha = ((this.v2[1] - this.v3[1]) * (point[0] - this.v3[0]) +
                   (this.v3[0] - this.v2[0]) * (point[1] - this.v3[1])) / denom;
    const beta = ((this.v3[1] - this.v1[1]) * (point[0] - this.v3[0]) +
                  (this.v1[0] - this.v3[0]) * (point[1] - this.v3[1])) / denom;
    const gamma = 1 - alpha - beta;

    return alpha * this.v1[2] + beta * this.v2[2] + gamma * this.v3[2];
  }
}
