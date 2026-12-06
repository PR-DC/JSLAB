/**
 * @file JSLAB library geography submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

var { PRDC_JSLAB_GEOGRAPHY_MAP } = require('./geography-map');
var { PRDC_JSLAB_GEOGRAPHY_MAP_3D } = require('./geography-map-3d');

/**
 * Class for JSLAB geography submodule.
 */
class PRDC_JSLAB_LIB_GEOGRAPHY {

  /**
   * Initializes the geography submodule.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;
  }

  /**
   * Looks up civil IANA time-zone identifiers for a GPS position.
   * @param {number} latitude Latitude in degrees.
   * @param {number} longitude Longitude in degrees.
   * @returns {Promise<string[]>} Matching zone identifiers, including overlaps.
   */
  async tzlookup(latitude, longitude) {
    const { env, lang } = this.jsl.inter;
    if(!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      throw new RangeError(lang.string(178));
    }
    if(!env._timezoneAt) {
      throw new Error(/* lang-fixed */ 'GPS time-zone lookup requires the desktop workspace.');
    }
    return await env._timezoneAt(latitude, longitude);
  }

  /**
   * Initializes and returns a new 2D web map instance.
   * @param {...*} args - Arguments for configuring the web map.
   * @returns {Promise<PRDC_JSLAB_GEOGRAPHY_MAP>} The initialized 2D web map instance.
   */
  async webmap(...args) {
    var map = new PRDC_JSLAB_GEOGRAPHY_MAP(this.jsl, ...args);
    await map.createWindow();
    return map;
  }

  /**
   * Initializes and returns a new 3D geoglobe instance.
   * @param {...*} args - Arguments for configuring the 3D geoglobe.
   * @returns {Promise<PRDC_JSLAB_GEOGRAPHY_MAP_3D>} The initialized 3D geoglobe instance.
   */
  async geoglobe(...args) {
    var map_3d = new PRDC_JSLAB_GEOGRAPHY_MAP_3D(this.jsl, ...args);
    await map_3d.createWindow();
    return map_3d;
  }

  /**
   * Reads a GeoTIFF as rows, columns, and optional bands.
   * @param {string} file_path GeoTIFF path.
   * @param {Object} [options] Bands (one-based), OutputType, StandardizeMissing, CoordinateSystemType,
   *   and Window ([left, top, right, bottom], zero-based and half-open).
   * @returns {Promise<Array>} Tuple containing the raster, its spatial reference, and its color map.
   */
  async readgeoraster(file_path, options = {}) {
    return this._withGeoTIFF(file_path, async image => {
      const width = image.getWidth(), height = image.getHeight();
      const band_count = image.getSamplesPerPixel();
      const {
        Bands = 'all', OutputType = 'native', StandardizeMissing = true,
        Window = [0, 0, width, height], CoordinateSystemType = 'auto'
      } = options;
      const bands = Bands === 'all' ? Array.from({ length: band_count }, (_, index) => index + 1) :
        (Array.isArray(Bands) || ArrayBuffer.isView(Bands) ? Array.from(Bands) : [Bands]);
      if(!['native', 'single', 'double'].includes(OutputType) || !bands.length ||
          bands.some(band => !Number.isInteger(band) || band < 1 || band > band_count)) {
        throw new RangeError(/* lang-fixed */ '@readgeoraster: Invalid output type or band selection.');
      }
      const [left, top, right, bottom] = Window;
      if(Window.length !== 4 || Array.from(Window).some(value => !Number.isSafeInteger(value)) ||
          left < 0 || top < 0 || right > width || bottom > height || left >= right || top >= bottom) {
        throw new RangeError(/* lang-fixed */ '@readgeoraster: Invalid raster window.');
      }
      const transform = this._geoTIFFTransform(image);
      const flip_x = transform && transform[0][1] < 0;
      const flip_y = transform && transform[1][2] > 0;
      const rows = bottom - top, cols = right - left;
      const missing = image.getGDALNoData();
      const data = await image.readRasters({ window: Array.from(Window), samples: bands.map(band => band - 1) });
      const valueAt = (band, index) => {
        const value = data[band][index];
        if(OutputType !== 'native' && StandardizeMissing && value === missing) return NaN;
        return OutputType === 'single' ? Math.fround(value) : value;
      };
      const raster = Array.from({ length: rows }, (_, row) => {
        const row_offset = (flip_y ? rows - 1 - row : row) * cols;
        return Array.from({ length: cols }, (_, col) => {
          const index = row_offset + (flip_x ? cols - 1 - col : col);
          return bands.length === 1 ? valueAt(0, index) : bands.map((_, band) => valueAt(band, index));
        });
      });
      const reference = this._geoTIFFReference(image, transform, Window, flip_x, flip_y, CoordinateSystemType);
      const palette = image.getFileDirectory().ColorMap ?? [];
      const count = palette.length / 3;
      const colormap = Array.from({ length: count }, (_, i) => [palette[i], palette[count + i], palette[2 * count + i]]
        .map(value => value / 65535));
      return [raster, reference, colormap];
    });
  }

  /**
   * Inspects dimensions, band types, and georeferencing without decoding pixels.
   * @param {string} file_path GeoTIFF path.
   * @returns {Promise<Object>} Raster metadata.
   */
  async georasterinfo(file_path) {
    return this._withGeoTIFF(file_path, image => {
      const width = image.getWidth(), height = image.getHeight();
      const transform = this._geoTIFFTransform(image);
      const reference = this._geoTIFFReference(image, transform, [0, 0, width, height],
        transform && transform[0][1] < 0, transform && transform[1][2] > 0, 'auto');
      const bands = image.getSamplesPerPixel();
      const band_types = Array.from({ length: bands }, (_, band) => {
        const buffer_type = image.getArrayForSample(band, 0).constructor.name;
        return ({ Float32Array: 'single', Float64Array: 'double' })[buffer_type] ??
          buffer_type.replace(/Array$/, '').toLowerCase();
      });
      return { Filename: file_path, RasterSize: [height, width], NumBands: bands, BandTypes: band_types,
        NativeFormat: band_types.every(type => type === band_types[0]) ? band_types[0] : band_types,
        MissingDataIndicator: image.getGDALNoData(), RasterReference: reference,
        CoordinateReferenceSystem: reference?.CoordinateReferenceSystem ?? null,
        Metadata: image.getGeoKeys() ?? {} };
    });
  }

  /**
   * Opens the first raster image and closes its source after the operation.
   * @param {string} file_path GeoTIFF path.
   * @param {Function} read Image operation.
   * @returns {Promise<*>} Operation result.
   */
  async _withGeoTIFF(file_path, read) {
    const source = await this.jsl.inter.env.openGeoTIFF(file_path);
    try {
      return await read(await source.getImage());
    } finally {
      await source.close();
    }
  }

  /**
   * Builds native affine coefficients for x and y from the GeoTIFF tags.
   * @param {Object} image Raster decoder.
   * @returns {number[][]|null} Two rows of origin, column step, and row step.
   */
  _geoTIFFTransform(image) {
    const { ModelTransformation, ModelTiepoint, ModelPixelScale } = image.getFileDirectory();
    if(ModelTransformation?.length === 16) {
      return [[ModelTransformation[3], ModelTransformation[0], ModelTransformation[1]],
        [ModelTransformation[7], ModelTransformation[4], ModelTransformation[5]]];
    }
    if(ModelTiepoint?.length >= 6 && ModelPixelScale?.length >= 2) {
      const [i, j, , x, y] = ModelTiepoint;
      const [dx, dy] = ModelPixelScale;
      return [[x - dx * i, dx, 0], [y + dy * j, 0, -dy]];
    }
    return null;
  }

  /**
   * Describes the returned window, including orientation, extent, and CRS.
   * @param {Object} image Raster decoder.
   * @param {number[][]|null} transform File affine transform.
   * @param {number[]} window Selected raster window.
   * @param {boolean} flip_x Whether columns were reversed.
   * @param {boolean} flip_y Whether rows were reversed.
   * @param {string} type Automatic or explicit coordinate system type.
   * @returns {Object|null} Raster reference, if the file supplies a transform.
   */
  _geoTIFFReference(image, transform, window, flip_x, flip_y, type) {
    if(!transform) return null;
    const [left, top, right, bottom] = window;
    const [rows, cols] = [bottom - top, right - left];
    const keys = image.getGeoKeys() ?? {};
    const projected = keys.ProjectedCSTypeGeoKey ?? keys.ProjectedCRSGeoKey;
    const geographic = keys.GeographicTypeGeoKey ?? keys.GeodeticCRSGeoKey;
    const model = keys.GTModelTypeGeoKey;
    const coordinate_type = type === 'auto' ? (projected || model === 1 ? 'planar' :
      (geographic || model === 2 ? 'geographic' : 'planar')) : type;
    if(!['planar', 'geographic'].includes(coordinate_type)) {
      throw new RangeError(/* lang-fixed */ '@readgeoraster: Invalid coordinate system type.');
    }
    const epsg = coordinate_type === 'planar' ? projected : geographic;
    const postings = keys.GTRasterTypeGeoKey === 2;
    const x0 = flip_x ? right - Number(postings) : left;
    const y0 = flip_y ? bottom - Number(postings) : top;
    const affine = transform.map(([start, x, y]) => [start + x * x0 + y * y0, flip_x ? -x : x, flip_y ? -y : y]);
    const corners = [[0, 0], [cols - Number(postings), 0], [0, rows - Number(postings)],
      [cols - Number(postings), rows - Number(postings)]];
    const [x_limits, y_limits] = affine.map(([start, x, y]) => {
      const values = corners.map(([col, row]) => start + x * col + y * row);
      return [Math.min(...values), Math.max(...values)];
    });
    return { RasterSize: [rows, cols], RasterInterpretation: postings ? 'postings' : 'cells',
      CoordinateSystemType: coordinate_type, Transform: affine,
      CoordinateReferenceSystem: epsg && epsg !== 32767 ? { Authority: 'EPSG', Code: epsg } : null,
      ...(coordinate_type === 'geographic' ? { LongitudeLimits: x_limits, LatitudeLimits: y_limits } :
        { XWorldLimits: x_limits, YWorldLimits: y_limits }) };
  }

  /**
   * Calculates the apparent direction of the Sun from an observer on WGS84.
   * @param {Date|string|number} date UTC instant or milliseconds since the Unix epoch.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees east.
   * @param {Object} [options] Observer Height in meters and Refraction option.
   * @returns {Promise<Object>} Azimuth and altitude in degrees and distance in kilometers.
   */
  async sunPosition(date, lat, lon, options = {}) {
    const cesium = await this._astronomyCesium();
    const instant = this._astronomyDate(date);
    await this._preloadAstronomyRotation(cesium, instant, instant);
    return this._sunObservation(cesium, instant, lat, lon, options).position;
  }

  /**
   * Calculates the solar direction using an initialized Cesium API.
   * @param {Object} cesium Cesium API.
   * @param {Date|string|number} date UTC instant.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees.
   * @param {Object} options Observer options.
   * @returns {Object} Observer-relative position and local components.
   */
  _sunObservation(cesium, date, lat, lon, options) {
    const time = cesium.JulianDate.fromDate(this._astronomyDate(date));
    const sun = cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time);
    return this._observerAstronomy(cesium, time, sun, lat, lon, options);
  }

  /**
   * Calculates the apparent direction and parallactic angle of the Moon.
   * @param {Date|string|number} date UTC instant or milliseconds since the Unix epoch.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees east.
   * @param {Object} [options] Observer Height in meters and Refraction option.
   * @returns {Promise<Object>} Position, distance in kilometers, and parallactic angle in degrees.
   */
  async moonPosition(date, lat, lon, options = {}) {
    const cesium = await this._astronomyCesium();
    const instant = this._astronomyDate(date);
    await this._preloadAstronomyRotation(cesium, instant, instant);
    return this._moonPosition(cesium, instant, lat, lon, options);
  }

  /**
   * Calculates the lunar direction using an initialized Cesium API.
   * @param {Object} cesium Cesium API.
   * @param {Date|string|number} date UTC instant.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees.
   * @param {Object} options Observer options.
   * @returns {Object} Observer-relative lunar position.
   */
  _moonPosition(cesium, date, lat, lon, options) {
    const time = cesium.JulianDate.fromDate(this._astronomyDate(date));
    const moon = cesium.Simon1994PlanetaryPositions.computeMoonPositionInEarthInertialFrame(time);
    const { position, east, north, up } = this._observerAstronomy(cesium, time, moon, lat, lon, options);
    const latitude = cesium.Math.toRadians(lat);
    const horizontal = Math.hypot(east, north);
    const magnitude = Math.hypot(horizontal, up);
    const declination = Math.asin(cesium.Math.clamp((north * Math.cos(latitude) + up * Math.sin(latitude)) / magnitude, -1, 1));
    const hour_angle = Math.atan2(-east, up * Math.cos(latitude) - north * Math.sin(latitude));
    const angle = Math.atan2(Math.sin(hour_angle) * Math.cos(latitude),
      Math.sin(latitude) * Math.cos(declination) -
      Math.cos(latitude) * Math.sin(declination) * Math.cos(hour_angle));
    return { ...position, parallacticAngle: cesium.Math.toDegrees(angle) };
  }

  /**
   * Calculates lunar phase and bright-limb orientation from Cesium inertial vectors.
   * @param {Date|string|number} date UTC instant or milliseconds since the Unix epoch.
   * @returns {Promise<Object>} Illuminated fraction, phase in [0,1), and bright-limb angle in degrees.
   */
  async moonIllumination(date) {
    const cesium = await this._astronomyCesium();
    const { Cartesian3, JulianDate, Simon1994PlanetaryPositions: positions, Math: angles } = cesium;
    const time = JulianDate.fromDate(this._astronomyDate(date));
    const sun = positions.computeSunPositionInEarthInertialFrame(time);
    const moon = positions.computeMoonPositionInEarthInertialFrame(time);
    const moon_to_sun = Cartesian3.subtract(sun, moon, new Cartesian3());
    const moon_to_observer = Cartesian3.negate(moon, new Cartesian3());
    const fraction = (1 + Math.cos(Cartesian3.angleBetween(moon_to_sun, moon_to_observer))) / 2;
    // J2000 mean obliquity because the two inertial vectors share the J2000 axes.
    const obliquity = angles.toRadians(23.4392911);
    const longitude = body => Math.atan2(body.y * Math.cos(obliquity) + body.z * Math.sin(obliquity), body.x);
    const phase = ((longitude(moon) - longitude(sun)) / (2 * Math.PI) + 1) % 1;
    const moon_declination = Math.atan2(moon.z, Math.hypot(moon.x, moon.y));
    const sun_declination = Math.atan2(sun.z, Math.hypot(sun.x, sun.y));
    const ascension_difference = Math.atan2(sun.y, sun.x) - Math.atan2(moon.y, moon.x);
    const angle = Math.atan2(Math.cos(sun_declination) * Math.sin(ascension_difference),
      Math.sin(sun_declination) * Math.cos(moon_declination) -
      Math.cos(sun_declination) * Math.sin(moon_declination) * Math.cos(ascension_difference));
    return { fraction, phase, angle: angles.toDegrees(angle) };
  }

  /**
   * Finds solar events during the selected civil day using Cesium positions.
   * @param {Date|string|number} date Any UTC instant within the selected day.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees east.
   * @param {Object} [options] Height in meters and UtcOffsetMinutes (default UTC).
   * @returns {Promise<Object>} UTC Date values, with null for absent crossings.
   */
  async sunTimes(date, lat, lon, options = {}) {
    const cesium = await this._astronomyCesium();
    const day = this._astronomyDay(date, options);
    const end = day + 86400000;
    await this._preloadAstronomyRotation(cesium, new Date(day - 600000), new Date(end + 600000));
    const geometric = { ...options, Refraction: false };
    const observations = new Map();
    const observe = time => {
      if(!observations.has(time)) observations.set(time, this._sunObservation(cesium, time, lat, lon, geometric));
      return observations.get(time);
    };
    const { points, at } = this._sampleAstronomyDay(day, time => observe(time).position.altitude);
    const east = time => observe(time).east;
    const meridian = this._astronomyCrossings(points.map(({ time }) => ({ time, value: east(time) })), east, 0, day, end);
    const dip = 1.76 * Math.sqrt(Math.max(0, options.Height ?? 0)) / 60;
    const events = { solarNoon: meridian.set, nadir: meridian.rise };
    for(const [angle, rise_name, set_name] of [
      [-0.833 - dip, 'sunrise', 'sunset'], [-0.3 - dip, 'sunriseEnd', 'sunsetStart'],
      [-6, 'dawn', 'dusk'], [-12, 'nauticalDawn', 'nauticalDusk'], [-18, 'nightEnd', 'night'],
      [6, 'goldenHourEnd', 'goldenHour']
    ]) {
      const { rise, set } = this._astronomyCrossings(points, at, angle, day, end);
      events[rise_name] = rise;
      events[set_name] = set;
    }
    return events;
  }

  /**
   * Finds Moon rise and set during the selected civil day.
   * @param {Date|string|number} date Any UTC instant within the selected day.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees east.
   * @param {Object} [options] Height in meters and UtcOffsetMinutes (default UTC).
   * @returns {Promise<Object>} UTC rise/set times and flags for a day wholly above or below the horizon.
   */
  async moonTimes(date, lat, lon, options = {}) {
    const cesium = await this._astronomyCesium();
    const day = this._astronomyDay(date, options);
    const end = day + 86400000;
    await this._preloadAstronomyRotation(cesium, new Date(day - 600000), new Date(end + 600000));
    const dip = 1.76 * Math.sqrt(Math.max(0, options.Height ?? 0)) / 60;
    const geometric = { ...options, Refraction: false };
    const visible = timestamp => {
      const { altitude, distance } = this._moonPosition(cesium, timestamp, lat, lon, geometric);
      const radius = Math.asin(1737.4 / distance) * 180 / Math.PI;
      return altitude + radius + 34 / 60 + dip;
    };
    const { points, maximum, minimum, at } = this._sampleAstronomyDay(day, visible);
    const { rise, set } = this._astronomyCrossings(points, at, 0, day, end);
    return { rise, set, alwaysUp: !rise && !set && minimum.value > 0, alwaysDown: !rise && !set && maximum.value < 0 };
  }

  /**
   * Finds the UTC timestamp of civil midnight at the requested fixed offset.
   * @param {Date|string|number} date Any instant on that civil day.
   * @param {Object} options Civil time options.
   * @returns {number} UTC milliseconds at the start of the day.
   */
  _astronomyDay(date, options) {
    const offset = options.UtcOffsetMinutes ?? 0;
    if(!Number.isFinite(offset) || Math.abs(offset) > 24 * 60) {
      throw new RangeError(/* lang-fixed */ 'UtcOffsetMinutes must be a finite offset within one day.');
    }
    const shift = offset * 60000;
    const day = this._astronomyDate(date).getTime() + shift;
    return Math.floor(day / 86400000) * 86400000 - shift;
  }

  /**
   * Samples a day and refines each local extremum, including near-horizon grazes.
   * @param {number} day UTC milliseconds at civil midnight.
   * @param {Function} evaluate Altitude function.
   * @returns {Object} Cached sampler, samples, and extrema.
   */
  _sampleAstronomyDay(day, evaluate) {
    const values = new Map();
    const at = time => {
      if(!values.has(time)) values.set(time, evaluate(time));
      return values.get(time);
    };
    const points = Array.from({ length: 147 }, (_, index) => {
      const time = day + (index - 1) * 600000;
      return { time, value: at(time) };
    });
    const refined = [];
    for(let index = 1; index < points.length - 1; index++) {
      const [left, center, right] = points.slice(index - 1, index + 2);
      const peak = center.value >= left.value && center.value >= right.value;
      const trough = center.value <= left.value && center.value <= right.value;
      if(peak === trough) continue;
      const scale = peak ? -1 : 1;
      const result = this.jsl.inter.optim.fminbnd(time => scale * at(time), left.time, right.time, 1000);
      refined.push({ time: result.x, value: result.fx * scale });
    }
    points.push(...refined);
    points.sort((a, b) => a.time - b.time);
    const inside = points.filter(point => point.time >= day && point.time <= day + 86400000);
    const maximum = inside.reduce((a, b) => b.value > a.value ? b : a);
    const minimum = inside.reduce((a, b) => b.value < a.value ? b : a);
    return { points, maximum, minimum, at };
  }

  /**
   * Refines the first ascending and descending crossings of a threshold.
   * @param {Object[]} points Ordered time/altitude samples.
   * @param {Function} at Altitude sampler.
   * @param {number} threshold Threshold in degrees.
   * @param {number} start Inclusive first instant of the civil day.
   * @param {number} end Exclusive last instant of the civil day.
   * @returns {{rise: Date|null, set: Date|null}} Crossings in UTC.
   */
  _astronomyCrossings(points, at, threshold, start, end) {
    let rise = null, set = null;
    for(let index = 1; index < points.length && (!rise || !set); index++) {
      const a = points[index - 1], b = points[index];
      if(b.time < start || a.time >= end) continue;
      const rising = a.value < threshold && b.value >= threshold;
      const setting = a.value >= threshold && b.value < threshold;
      if(!(rising && !rise) && !(setting && !set)) continue;
      const root = this.jsl.inter.optim.optimBisect(time => at(time) - threshold, a.time, b.time, { tolerance: 250 });
      if(root < start || root >= end) continue;
      const crossing = new Date(Math.max(start, Math.min(end - 1, Math.round(root / 1000) * 1000)));
      if(rising) rise = crossing;
      else set = crossing;
    }
    return { rise, set };
  }

  /**
   * Returns the installed Cesium ephemeris implementation.
   * @returns {Promise<Object>} Cesium API.
   */
  async _astronomyCesium() {
    const { env } = this.jsl.inter;
    const cesium = typeof env.getAstronomyCesium === 'function' ? await env.getAstronomyCesium() : env.Cesium;
    if(!cesium?.Simon1994PlanetaryPositions) {
      throw new Error(/* lang-fixed */ 'Cesium planetary positions are unavailable in this workspace.');
    }
    return cesium;
  }

  /**
   * Preloads the bundled IAU 2006 precession-nutation samples for the requested UTC interval.
   * @param {Object} cesium Cesium API.
   * @param {Date} start First instant.
   * @param {Date} stop Last instant.
   * @returns {Promise<void>} Completion of the requested Earth orientation data preload.
   */
  async _preloadAstronomyRotation(cesium, start, stop) {
    const { Transforms, JulianDate, TimeInterval } = cesium;
    await Transforms.preloadIcrfFixed(new TimeInterval({ start: JulianDate.fromDate(start), stop: JulianDate.fromDate(stop) }));
  }

  /**
   * Normalizes an instant. ISO strings without offsets are interpreted as UTC.
   * @param {Date|string|number} value Instant.
   * @returns {Date} UTC instant.
   */
  _astronomyDate(value) {
    if(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value)) value += 'Z';
    const date = new Date(value);
    if(!Number.isFinite(date.getTime())) throw new RangeError(/* lang-fixed */ 'Expected a valid UTC instant.');
    return date;
  }

  /**
   * Transforms an inertial position to observer-local east, north, and up.
   * @param {Object} cesium Cesium API.
   * @param {Object} time Julian date.
   * @param {Object} body Inertial Cartesian position.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees east.
   * @param {Object} options Height and Refraction options.
   * @returns {Object} Local components and angular coordinates.
   */
  _observerAstronomy(cesium, time, body, lat, lon, options) {
    const { Cartesian3, Matrix3, Matrix4, Transforms, Math: angles } = cesium;
    const height = options.Height ?? 0;
    if(!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || !Number.isFinite(height)) {
      throw new RangeError(/* lang-fixed */ 'Expected finite observer coordinates and latitude between -90 and 90.');
    }
    const observer = Cartesian3.fromDegrees(lon, lat, height);
    // Retain the approximate transform for dates outside the bundled IAU 2006 sample range.
    const rotation = Transforms.computeIcrfToFixedMatrix(time) ?? Transforms.computeTemeToPseudoFixedMatrix(time);
    const fixed = Matrix3.multiplyByVector(rotation, body, new Cartesian3());
    const delta = Cartesian3.subtract(fixed, observer, new Cartesian3());
    const enu = Transforms.eastNorthUpToFixedFrame(observer);
    const local = Matrix4.getMatrix3(enu, new Matrix3());
    Matrix3.transpose(local, local);
    const { x: east, y: north, z: up } = Matrix3.multiplyByVector(local, delta, new Cartesian3());
    const azimuth = (angles.toDegrees(Math.atan2(east, north)) + 360) % 360;
    let altitude = angles.toDegrees(Math.atan2(up, Math.hypot(east, north)));
    if(options.Refraction !== false && altitude > -1 && altitude < 89.9) {
      // Standard approximate optical refraction, arcminutes at sea-level pressure.
      altitude += 1.02 / Math.tan(angles.toRadians(altitude + 10.3 / (altitude + 5.11))) / 60;
    }
    return { east, north, up, position: { azimuth, altitude, distance: Cartesian3.magnitude(delta) / 1000 } };
  }

  /**
   * Calculates the bounding box and center from an array of tile coordinates.
   * @param {Array<Object>} tile_coordinates - An array of objects with tile coordinates, each having properties `x`, `y`, and `z` for tile X and Y coordinates and zoom level, respectively.
   * @returns {Object} An object containing the bounds as an array of `[min_lat, min_lng]` and `[max_lat, max_lng]`, and the center as `[latitude, longitude]`.
   */
  calculateTilesBoundingBox(tile_coordinates) {
    var min_lat = Number.MAX_VALUE,
      max_lat = -Number.MAX_VALUE,
      min_lng = Number.MAX_VALUE,
      max_lng = -Number.MAX_VALUE;

    tile_coordinates.forEach(function(coord) {
      var n = Math.pow(2, coord.z);
      var tileBounds = {
        min_lat: (2 * Math.atan(Math.exp(Math.PI - (2 * Math.PI * (coord.y + 1)) / n)) - Math.PI / 2) * (180 / Math.PI),
        max_lat: (2 * Math.atan(Math.exp(Math.PI - (2 * Math.PI * coord.y) / n)) - Math.PI / 2) * (180 / Math.PI),
        min_lng: ((coord.x) / n) * 360 - 180,
        max_lng: ((coord.x + 1) / n) * 360 - 180
      };

      min_lat = Math.min(min_lat, tileBounds.min_lat);
      max_lat = Math.max(max_lat, tileBounds.max_lat);
      min_lng = Math.min(min_lng, tileBounds.min_lng);
      max_lng = Math.max(max_lng, tileBounds.max_lng);
    });

    var center = [(min_lat + max_lat) / 2, (min_lng + max_lng) / 2];
    var bounds = [[min_lat, min_lng], [max_lat, max_lng]];

    return { bounds, center };
  }

  /**
   * Calculates a new latitude and longitude based on east and north offsets.
   * @param {number} lat - The latitude of the starting point.
   * @param {number} lon - The longitude of the starting point.
   * @param {number} east - The east offset in meters.
   * @param {number} north - The north offset in meters.
   * @returns {Array<number>} An array containing the latitude and longitude of the calculated point.
   */
  offsetLatLonEastNorth(lat, lon, east, north) {
    var distance = Math.sqrt(Math.pow(east, 2) + Math.pow(north, 2)); // [m]
    var bearing = Math.atan2(east, north) * 180 / Math.PI; // [deg]
    return this.offsetLatLon(lat, lon, distance, bearing);
  };

  /**
   * Calculates a new latitude and longitude based on a starting point, distance, and bearing using the Haversine formula.
   * @param {number} lat - The latitude of the starting point.
   * @param {number} lon - The longitude of the starting point.
   * @param {number} distance - The distance from the starting point in meters.
   * @param {number} bearing - The bearing in degrees from north.
   * @returns {Array<number>} An array containing the latitude and longitude of the calculated point.
   */
  offsetLatLon(lat, lon, distance, bearing) {
    var dist_rad = distance / 6371000;
    var bearing_rad = (bearing * Math.PI) / 180;
    var lat_rad = (lat * Math.PI) / 180;
    var lng_rad = (lon * Math.PI) / 180;
    const sin_lat = Math.sin(lat_rad) * Math.cos(dist_rad) +
      Math.cos(lat_rad) * Math.sin(dist_rad) * Math.cos(bearing_rad);
    const new_lat_rad = Math.asin(Math.max(-1, Math.min(1, sin_lat)));
    var new_lng_rad = lng_rad + Math.atan2(Math.sin(bearing_rad) * Math.sin(dist_rad) * Math.cos(lat_rad),
      Math.cos(dist_rad) - Math.sin(lat_rad) * Math.sin(new_lat_rad));
    return [(new_lat_rad * 180) / Math.PI, (new_lng_rad * 180) / Math.PI];
  }

  /**
   * Calculates the distance between two points on Earth using the Haversine formula.
   * @param {number} lat1 - The latitude of the first point.
   * @param {number} lon1 - The longitude of the first point.
   * @param {number} lat2 - The latitude of the second point.
   * @param {number} lon2 - The longitude of the second point.
   * @returns {number} The distance between the two points in meters.
   */
  latLonDistance(lat1, lon1, lat2, lon2) {
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    const haversine = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
  }

  /**
   * Calculates the distance between two points on Earth including altitude difference using the Haversine formula.
   * @param {number} lat1 - The latitude of the first point.
   * @param {number} lon1 - The longitude of the first point.
   * @param {number} alt1 - The altitude of the first point in meters.
   * @param {number} lat2 - The latitude of the second point.
   * @param {number} lon2 - The longitude of the second point.
   * @param {number} alt2 - The altitude of the second point in meters.
   * @returns {number} The 3D distance between the two points in meters.
   */
  latLonAltDistance(lat1, lon1, alt1, lat2, lon2, alt2) {
    var L = this.latLonDistance(lat1, lon1, lat2, lon2);
    return Math.sqrt(Math.pow(L, 2) + Math.pow(alt1 - alt2, 2));
  }

  /**
   * Checks for changed coordinates, treating repeated NaN values as unchanged.
   * @param {Object} latlon - An object containing the current and last values of latitude and longitude.
   * @returns {boolean} True if the latitude and/or longitude values have been updated; false otherwise.
   */
  checkNewLatLon(latlon) {
    const value = latlon.value;
    if(value === undefined) return false;
    const last_value = latlon.last_value;
    if(last_value === undefined) return true;
    for(let index = 0; index < 2; index++) {
      const current = value[index];
      const previous = last_value[index];
      if(current != previous && !Object.is(current, previous)) return true;
    }
    return false;
  }

  /**
   * Converts latitude, longitude, and altitude to Cartesian coordinates.
   * @param {number|number[]} lat - Latitude in degrees or array of latitudes.
   * @param {number|number[]} lon - Longitude in degrees or array of longitudes.
   * @param {number|number[]} alt - Altitude in meters or array of altitudes.
   * @returns {Cesium.Cartesian3|Cesium.Cartesian3[]} Cartesian coordinate(s).
   */
  latLonAlt2cartesian(lat, lon, alt) {
    return this._mapPositions(lat, lon, alt, (latitude, longitude, height) =>
      this.jsl.inter.env.Cesium.Cartesian3.fromDegrees(longitude, latitude, height));
  }

  /**
   * Transforms a local offset (dx, dy, dz) relative to a specified latitude, longitude, and altitude to a new latitude, longitude, and altitude.
   * @param {number} lat - Latitude in degrees.
   * @param {number} lon - Longitude in degrees.
   * @param {number} alt - Altitude in meters.
   * @param {number} dx - Local x offset in meters.
   * @param {number} dy - Local y offset in meters.
   * @param {number} dz - Local z offset in meters.
   * @returns {Object} Object containing the transformed latitude, longitude, and altitude.
   */
  latLonAltTransform(lat, lon, alt, dx, dy, dz) {
    var center = this.jsl.inter.env.Cesium.Cartesian3.fromDegrees(lon, lat, alt);
    return this.eastNorthUpTransform(center, dx, dy, dz);
  };

  /**
   * Transforms a local offset (dx, dy, dz) relative to a specified East, North, Up position to a new latitude, longitude, and altitude.
   * @param {Cesium.Cartesian3} position - East, North, Up position.
   * @param {number} dx - Local x offset in meters.
   * @param {number} dy - Local y offset in meters.
   * @param {number} dz - Local z offset in meters.
   * @param {*} pos
   * @returns {Object} Object containing the transformed latitude, longitude, and altitude.
   */
  eastNorthUpTransform(pos, dx, dy, dz) {
    var transform = this.jsl.inter.env.Cesium.Transforms.eastNorthUpToFixedFrame(pos);
    var point = this.jsl.inter.env.Cesium.Matrix4.multiplyByPoint(transform,
      new this.jsl.inter.env.Cesium.Cartesian3(dx, dy, dz), new this.jsl.inter.env.Cesium.Cartesian3());
    var carto = this.jsl.inter.env.Cesium.Ellipsoid.WGS84.cartesianToCartographic(point);

    return {lat: this.jsl.inter.env.Cesium.Math.toDegrees(carto.latitude), lon: this.jsl.inter.env.Cesium.Math.toDegrees(carto.longitude), height: carto.height};
  };

  /**
   * Calculates the heading (yaw) and pitch angles from a starting Cartesian point to a target Cartesian point.
   * The angles are calculated in the local East-North-Up (ENU) frame of the starting point.
   * @param {Cesium.Cartesian3} from_cartesian - The Cartesian coordinates of the starting point.
   * @param {Cesium.Cartesian3} to_cartesian - The Cartesian coordinates of the target point.
   * @returns {{heading: number, pitch: number}} Heading in radians from North and pitch in radians above the horizontal. Both are NaN for coincident points.
   */
  computeHeadingPitchFromTo(from_cartesian, to_cartesian) {
    const { Cartesian3, Matrix3, Matrix4, Transforms } = this.jsl.inter.env.Cesium;
    if(Cartesian3.equals(from_cartesian, to_cartesian)) return { heading: NaN, pitch: NaN };
    // Subtract the positions before rotating to avoid canceling large translated coordinates.
    const displacement = Cartesian3.subtract(to_cartesian, from_cartesian, new Cartesian3());
    const enu = Transforms.eastNorthUpToFixedFrame(from_cartesian);
    const rotation = Matrix4.getMatrix3(enu, new Matrix3());
    Matrix3.transpose(rotation, rotation);
    const { x: east, y: north, z: up } = Matrix3.multiplyByVector(rotation, displacement, displacement);
    return { heading: Math.atan2(east, north), pitch: Math.atan2(up, Math.hypot(east, north)) };
  }

  /**
   * Converts altitude from Mean Sea Level (MSL) height to Ellipsoid height using the EGM96 geoid model.
   * The conversion can handle single values or arrays of values.
   * @param {number|number[]} lat_deg - Latitude(s) in degrees.
   * @param {number|number[]} lon_deg - Longitude(s) in degrees.
   * @param {number|number[]} h_msl_meters - Altitude(s) in meters above MSL.
   * @returns {number|number[]} Ellipsoid altitude(s) in meters.
   */
  mslToEllipsoidAlt(lat_deg, lon_deg, h_msl_meters) {
    return this._mapPositions(lat_deg, lon_deg, h_msl_meters,
      (lat, lon, height) => this._convertAltitude(lat, lon, height, 'egm96ToEllipsoid'));
  }

  /**
   * Converts altitude from Ellipsoid height to Mean Sea Level (MSL) height using the EGM96 geoid model.
   * The conversion can handle single values or arrays of values.
   * @param {number|number[]} lat_deg - Latitude(s) in degrees.
   * @param {number|number[]} lon_deg - Longitude(s) in degrees.
   * @param {number|number[]} h_ellipsoid_meters - Altitude(s) in meters above the Ellipsoid.
   * @returns {number|number[]} MSL altitude(s) in meters.
   */
  ellipsoidToMslAlt(lat_deg, lon_deg, h_ellipsoid_meters) {
    return this._mapPositions(lat_deg, lon_deg, h_ellipsoid_meters,
      (lat, lon, height) => this._convertAltitude(lat, lon, height, 'ellipsoidToEgm96'));
  }

  /**
   * Converts a position (latitude, longitude, and MSL altitude) into a Cesium Cartesian3 coordinate using Ellipsoid height.
   * The MSL altitude is first converted to Ellipsoid altitude using the EGM96 geoid model.
   * @param {number|number[]} lat_deg - Latitude(s) in degrees.
   * @param {number|number[]} lon_deg - Longitude(s) in degrees.
   * @param {number|number[]} h_msl_meters - Altitude(s) in meters above MSL.
   * @returns {Cesium.Cartesian3|Cesium.Cartesian3[]} Cartesian coordinate(s) in the WGS84 system.
   */
  positionToEllipsoid(lat_deg, lon_deg, h_msl_meters) {
    return this._mapPositions(lat_deg, lon_deg, h_msl_meters, (lat, lon, height) => {
      const altitude = this._convertAltitude(lat, lon, height, 'egm96ToEllipsoid');
      return this.jsl.inter.env.Cesium.Cartesian3.fromDegrees(lon, lat, altitude);
    });
  }

  /**
   * Applies a conversion to one position or to each position in a batch, reusing scalar inputs.
   * @param {number|number[]} lat Latitude in degrees.
   * @param {number|number[]} lon Longitude in degrees.
   * @param {number|number[]} height Altitude in meters.
   * @param {Function} convert Conversion for one position.
   * @returns {*} One conversion result or an array of results.
   */
  _mapPositions(lat, lon, height, convert) {
    const arrays = [lat, lon, height].filter(Array.isArray);
    if(!arrays.length) return convert(lat, lon, height);
    const first = arrays[0];
    if(arrays.some(array => array.length !== first.length)) {
      throw new RangeError(this.jsl.inter.lang.currentString(270));
    }
    return first.map((_, i) => convert(
      Array.isArray(lat) ? lat[i] : lat,
      Array.isArray(lon) ? lon[i] : lon,
      Array.isArray(height) ? height[i] : height));
  }

  /**
   * Converts the altitude of one position using the selected EGM96 conversion.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees.
   * @param {number} height Altitude in meters.
   * @param {string} method EGM96 conversion method.
   * @returns {number} Converted altitude in meters.
   */
  _convertAltitude(lat, lon, height, method) {
    if(!Number.isFinite(height)) {
      throw new TypeError(this.jsl.inter.lang.currentString(358));
    }
    return this.jsl.inter.env.egm96[method](lat, this.jsl.inter.format.normalizeAngle(lon), height);
  }
}

exports.PRDC_JSLAB_LIB_GEOGRAPHY = PRDC_JSLAB_LIB_GEOGRAPHY;
