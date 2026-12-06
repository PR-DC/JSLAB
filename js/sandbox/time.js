/**
 * @file JSLAB library time submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for JSLAB time submodule.
 */
class PRDC_JSLAB_LIB_TIME {

  /**
   * Initializes the time submodule, setting up properties for time tracking and exposing time measurement utilities.
   * @param {Object} jsl Reference to the main JSLAB object.
   */
  constructor(jsl) {
    var obj = this;
    this.jsl = jsl;

    /**
     * Current timezone string.
     * @type {string}
     */
    this._timezone = 'Europe/Belgrade';

    /**
     * Last tic timestamp.
     * @type {number}
     */
    this.last_tic = 0;

    /**
     * Starts a timer for measuring elapsed time. To be used with `toc` to measure time intervals.
     * @name tic
     * @kind function
     * @memberof PRDC_JSLAB_LIB_TIME
     */
    Object.defineProperty(this.jsl.context, 'tic', {configurable: true, get: this._tic.bind(this) });
  }

  /**
   * Records the current monotonic time to measure elapsed time.
   * @returns {number} The monotonic timestamp in seconds.
   */
  _tic() {
    this.jsl.context.last_tic = performance.now() / 1000; // [s]
    return this.jsl.context.last_tic;
  }

  /**
   * Calculates elapsed time since a specified timestamp or the last read of `tic`.
   * @param {number} [tic] Start timestamp in seconds.
   * @returns {number} The elapsed time in seconds.
   */
  toc(tic) {
    var dt = performance.now() / 1000;
    if(typeof tic === 'undefined') {
      return dt - this.jsl.context.last_tic;
    } else {
      return dt - tic;
    }
  }

  /**
   * Calculates elapsed time since a specified timestamp or the last read of `tic`.
   * @param {number} [tic] Start timestamp in seconds.
   * @returns {number} The elapsed time in milliseconds.
   */
  tocms(tic) {
    if(typeof tic === 'undefined') {
      tic = this.jsl.context.last_tic;
    }
    return (performance.now() - tic * 1000);
  }

  /**
   * Gets the current Unix timestamp in milliseconds.
   * @returns {number} The current Unix timestamp as an integer.
   */
  getTimestamp() {
    return this.jsl.inter.luxon.DateTime.now().toMillis();
  }

  /**
   * Gets the current time as a string adjusted for a specified timezone.
   * @returns {string} The current time in 'HH:mm:ss' format.
   */
  getTime() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('HH:mm:ss');
  }

  /**
   * Gets the current time with milliseconds as a string adjusted for a specified timezone.
   * @returns {string} The current time in 'HH:mm:ss.SSS' format.
   */
  getFullTime() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('HH:mm:ss.SSS');
  }

  /**
   * Gets the current date as a string adjusted for a specified timezone.
   * @returns {string} The current date in 'dd.MM.yyyy.' format.
   */
  getDate() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('dd.MM.yyyy.');
  }

  /**
   * Gets the current date and time as a string adjusted for a specified timezone.
   * @returns {string} The current date and time in 'dd.MM.yyyy. HH:mm:ss' format.
   */
  getDateTime() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('dd.MM.yyyy. HH:mm:ss');
  }

  /**
   * Gets the current date and time with milliseconds as a string adjusted for a specified timezone.
   * @returns {string} The current date and time in 'dd.MM.yyyy. HH:mm:ss.SSS' format.
   */
  getDateTimeFull() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('dd.MM.yyyy. HH:mm:ss.SSS');
  }

  /**
   * Gets the current date and time as a string suitable for filenames, adjusted for a specified timezone.
   * @returns {string} The current date and time in 'ddMMyyyy_HHmmss' format for use in filenames.
   */
  getDateTimeStr() {
    return this.jsl.inter.luxon.DateTime.now().setZone(this._timezone).toFormat('ddMMyyyy_HHmmss');
  }

  /**
   * Sets the timezone to be used for time calculations and formatting. This method allows the application to adjust displayed times according to a specific timezone.
   * @param {String} tz The timezone identifier (e.g., "America/New_York", "Europe/Paris") to be set for all time-related operations.
   * @returns {void}
   */
  setTimezone(tz) {
    this._timezone = tz;
  }

  /**
   * Returns nautical time-zone descriptions from longitude, with negative offsets east of Greenwich.
   * @param {number|Array} longitude Longitude in degrees or radians.
   * @param {string} [units='degrees'] Angle units.
   * @param {Object} [options] Set ReturnDetails for the zone letters and formatted descriptions.
   * @returns {*} Zone numbers, or [numbers, letters, descriptions] with preserved input shape.
   */
  timezone(longitude, units = 'degrees', options = {}) {
    const { array, lang } = this.jsl.inter;
    if(units && typeof units === 'object') [options, units] = [units, 'degrees'];
    if(!['degrees', 'radians'].includes(units)) throw new RangeError(lang.string(178));
    const { ReturnDetails = false } = options;
    const shape = array._shapeND(longitude);
    const zones = array._buildND(shape, index => {
      const value = array._readND(longitude, index, shape.length);
      if(!Number.isFinite(value)) throw new RangeError(lang.string(178));
      const raw = units === 'radians' ? (value % (2 * Math.PI)) * 180 / Math.PI : value % 360;
      const degrees = raw > 180 ? raw - 360 : raw < -180 ? raw + 360 : raw;
      return Math.sign(-degrees) * Math.floor((Math.abs(degrees) + 7.5) / 15) || 0;
    });
    if(!ReturnDetails) return zones;
    const letter = zone => zone > 0 ? 'NOPQRSTUVWXY'[zone - 1] : 'ZABCDEFGHIKLM'[-zone];
    const map = convert => array._buildND(shape, index => convert(array._readND(zones, index, shape.length)));
    return [zones, map(letter), map(zone => `${zone.toString().padStart(3, ' ')} ${letter(zone)}`)];
  }

  /**
   * Lists the host's IANA time zones and current-year offset ranges.
   * @param {string} [area='All'] Geographic region prefix.
   * @returns {Object} Table with Name, Area, UTCOffset and DSTOffset columns. Offsets are in hours.
   */
  timezones(area = 'All') {
    const { table, lang, luxon } = this.jsl.inter;
    const areas = ['Africa', 'America', 'Antarctica', 'Arctic', 'Asia', 'Atlantic', 'Australia', 'Europe',
      'Indian', 'Pacific', 'Etc'];
    if(typeof area !== 'string' || !['All', ...areas].some(name => name.toLowerCase() === area.toLowerCase())) {
      throw new RangeError(lang.string(178));
    }
    const fixed = Array.from({ length: 27 }, (_, i) => i - 14).map(offset =>
      offset === 0 ? 'Etc/UTC' : 'Etc/GMT' + (offset > 0 ? '+' : '') + offset);
    const names = [...Intl.supportedValuesOf('timeZone'), 'UTC', 'Etc/GMT', ...fixed];
    const year = luxon.DateTime.now().year;
    const columns = { Name: [], Area: [], UTCOffset: [], DSTOffset: [] };
    for(const name of [...new Set(names)].sort()) {
      const region = name.includes('/') ? name.split('/')[0] : 'Etc';
      if(!['all', region.toLowerCase()].includes(area.toLowerCase())) continue;
      const [standard, daylight] = this._zoneOffsetRange(name, year);
      columns.Name.push(name);
      columns.Area.push(region);
      columns.UTCOffset.push(standard / 60);
      columns.DSTOffset.push((daylight - standard) / 60);
    }
    return table.table(columns);
  }

  /**
   * Returns the UTC offset of each zoned datetime in hours.
   * @param {*} input Luxon DateTime values, or Date values, epoch milliseconds or ISO strings with TimeZone.
   * @param {Object} [options] TimeZone and ReturnDST.
   * @returns {*} Offsets or [offsets, estimated seasonal shifts] with preserved input shape.
   */
  tzoffset(input, { TimeZone, ReturnDST = false } = {}) {
    const { array, luxon, lang } = this.jsl.inter;
    const { DateTime } = luxon;
    const shape = array._shapeND(input);
    const cache = new Map();
    const offsets = array._buildND(shape, index => {
      const value = array._readND(input, index, shape.length);
      let date;
      if(DateTime.isDateTime(value)) date = TimeZone === undefined ? value : value.setZone(TimeZone);
      else if(typeof value === 'string' && (TimeZone !== undefined || /[Tt].*(?:[Zz]|[+-]\d\d(?::?\d\d)?)$/.test(value))) {
        date = DateTime.fromISO(value, TimeZone === undefined ? { setZone: true } : { zone: TimeZone });
      } else if(TimeZone !== undefined && typeof value === 'number') date = DateTime.fromMillis(value, { zone: TimeZone });
      else if(TimeZone !== undefined && Object.prototype.toString.call(value) === '[object Date]') {
        date = DateTime.fromJSDate(value, { zone: TimeZone });
      }
      if(!date?.isValid) throw new RangeError(lang.string(178));
      if(!ReturnDST || date.isOffsetFixed) return [date.offset / 60, 0];
      const key = date.zoneName + ':' + date.year;
      if(!cache.has(key)) cache.set(key, this._zoneOffsetRange(date.zoneName, date.year)[0]);
      return [date.offset / 60, (date.offset - cache.get(key)) / 60];
    });
    const take = column => array._buildND(shape, index => array._readND(offsets, index, shape.length)[column]);
    return ReturnDST ? [take(0), take(1)] : take(0);
  }

  /**
   * Samples the host time-zone rules through a calendar year.
   * @param {string} zone IANA zone name.
   * @param {number} year Calendar year.
   * @returns {number[]} Minimum and maximum observed offsets in minutes.
   */
  _zoneOffsetRange(zone, year) {
    const { DateTime } = this.jsl.inter.luxon;
    const offsets = Array.from({ length: 12 }, (_, i) =>
      DateTime.fromObject({ year, month: i + 1, day: 15 }, { zone }).offset);
    return [Math.min(...offsets), Math.max(...offsets)];
  }
}

exports.PRDC_JSLAB_LIB_TIME = PRDC_JSLAB_LIB_TIME;
