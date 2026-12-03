/**
 * @file JSLAB library geography map submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for map.
 */
class PRDC_JSLAB_GEOGRAPHY_MAP {

  /**
   * Creates a new map instance.
   * @param {Object} jsl - The JSLAB instance or environment reference.
   * @param {string} [tileset='OpenStreetMap'] - The name of the tileset to use.
   */
  constructor(jsl, tileset = 'OpenStreetMap') {
    this.jsl = jsl;

    // Default map parameters
    this.lat = 44.8768331;
    this.lon = 20.112352;
    this.zoom = 12;
    this.tileset = tileset;
    this.tileset_url;

    this.tilesets = {
      // OpenStreetMap Standard
      'OpenStreetMap': 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',

      // Stamen Design
      'Stamen Toner': 'https://stamen-tiles.a.ssl.fastly.net/toner/{z}/{x}/{y}.png',
      'Stamen Watercolor': 'https://stamen-tiles.a.ssl.fastly.net/watercolor/{z}/{x}/{y}.jpg',
      'Stamen Terrain': 'https://stamen-tiles.a.ssl.fastly.net/terrain/{z}/{x}/{y}.jpg',

      // CartoDB (CARTO)
      'Carto Positron': 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      'Carto DarkMatter': 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',

      // OpenTopoMap
      'OpenTopoMap': 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',

      // Esri
      'Esri WorldStreetMap': 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      'Esri WorldImagery': 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      'Esri DarkGrayCanvas': 'https://server.arcgisonline.com/ArcGIS/rest/services/Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',

      // Wikimedia Maps
      'Wikimedia Standard': 'https://maps.wikimedia.org/osm-intl/{z}/{x}/{y}.png',
      'Wikimedia Cycle Map': 'https://maps.wikimedia.org/osm-intl-cycle/{z}/{x}/{y}.png',
      'Wikimedia Transport Map': 'https://maps.wikimedia.org/osm-intl-transport/{z}/{x}/{y}.png',
    };

    if(this.jsl.inter.format.hasKey(this.tilesets, this.tileset)) {
      this.tileset_url = this.tilesets[this.tileset];
    } else {
      this.tileset_url = this.tileset;
    }

    this.wid;
    this.ready = false;
  }

  /**
   * Opens a window with Leaflet and initializes the map.
   * @returns {Promise<void>}
   */
  async createWindow() {
    if(this._opening) return this._opening;
    if(this.ready) return;
    const opening = this._opening = (async () => {
      try {
        await this._openWindow();
      } catch(error) {
        const windows = this.jsl.inter.windows;
        if(this._opening === opening && windows._isWindowCurrent(this.wid, this.win)) {
          try {
            await windows.closeWindow(this.wid);
          } catch(close_error) {
            throw new AggregateError([error, close_error], 'Map initialization and window cleanup failed.');
          }
        }
        throw error;
      } finally {
        if(this._opening === opening) this._opening = undefined;
      }
    })();
    return opening;
  }

  /**
   * Initializes a new Leaflet view after its window dependencies are ready.
   * @returns {Promise<void>} View initialization.
   */
  async _openWindow() {
    var wid = this.jsl.inter.windows.openWindow('leaflet.html');
    this.wid = wid;
    const windows = this.jsl.inter.windows;
    const win = this.win = windows.open_windows[wid];
    const view_token = this._view_token = Symbol();
    this.ready = false;
    win._closedSignal().addEventListener('abort', () => {
      if(this._view_token !== view_token) return;
      this.ready = false;
      this._opening = undefined;
      this.context = null;
      this.leaflet_obj = null;
      this.win = null;
    }, { once: true });
    await windows._waitForWindowResource(win, () => win.ready);
    windows._requireCurrentWindow(wid, win);
    if(this._view_token !== view_token) return;
    const context = win.context;
    await windows._waitForWindowCondition(wid, () => !!context.L && !!context.map_view);
    windows._requireCurrentWindow(wid, win);
    if(this._view_token !== view_token) return;
    context.imports_ready = true;
    this.context = context;
    context.map_cont = context.document.getElementById('map-cont');
    context.map_cont.style = 'position: absolute;top:0;left:0;right:0;bottom:0;';
    this.leaflet_obj = context.map_view.createLeaflet('map-cont', [this.lat, this.lon], this.zoom, this.tileset_url);
    if(!this.leaflet_obj) throw Error(this.jsl.inter.lang.string(785));
    this.ready = true;
  }

  /**
   * Sets the center of the map to the specified latitude and longitude.
   * This will update the internal state and move the Leaflet map if it is ready.
   * @param {number} lat - Latitude.
   * @param {number} lon - Longitude.
   * @returns {void}
   */
  setCenter(lat, lon) {
    this.lat = lat;
    this.lon = lon;
    if(this.ready) this.context.map_view.setLeafletView([lat, lon], this.zoom);
  }

  /**
   * Sets the zoom level of the map.
   * This will update the internal state and adjust the Leaflet map if it is ready.
   * @param {number} zoom - The zoom level.
   * @returns {void}
   */
  setZoom(zoom) {
    this.zoom = zoom;
    if(this.ready) this.context.map_view.setLeafletZoom(zoom);
  }

  /**
   * Adds a marker to the map at the specified latitude and longitude.
   * @param {number} lat - Latitude.
   * @param {number} lon - Longitude.
   * @returns {PRDC_JSLAB_GEOGRAPHY_MAP_MARKER|null} - The marker instance or null if map is not ready.
   */
  addMarker(lat, lon) {
    if(!this.ready) return null;
    const marker = this.context.map_view.addLeafletMarker([lat, lon]);
    return marker ? new PRDC_JSLAB_GEOGRAPHY_MAP_MARKER(this.jsl, this, lat, lon, marker) : null;
  }
}

exports.PRDC_JSLAB_GEOGRAPHY_MAP = PRDC_JSLAB_GEOGRAPHY_MAP;

/**
 * Class for geography map marker.
 */
class PRDC_JSLAB_GEOGRAPHY_MAP_MARKER {

  /**
   * Creates a new marker and adds it to the map.
   * @param {Object} jsl - The JSLAB instance or environment reference.
   * @param {PRDC_JSLAB_GEOGRAPHY_MAP} map - The map instance.
   * @param {number} lat - Latitude.
   * @param {number} lon - Longitude.
   * @param {Object} marker Leaflet marker created by the map renderer.
   */
  constructor(jsl, map, lat, lon, marker) {
    this.jsl = jsl;
    this.map = map;
    this._view_token = map._view_token;

    this.leaflet_obj = marker;
    this.lat = lat;
    this.lon = lon;
  }

  /**
   * Sets a custom icon for the marker.
   * @param {Object} iconOptions - Leaflet icon options: { iconUrl: '...', iconSize: [...], iconAnchor: [...], etc. }
   * @returns {void}
   */
  setIcon(iconOptions) {
    if(this.map.ready && this.map._view_token === this._view_token) {
      this.map.context.map_view.setLeafletMarkerIcon(this.leaflet_obj, iconOptions, false);
    }
  }

  /**
   * Sets a custom icon for the marker.
   * @param {Object} iconOptions - Leaflet divIcon options: { iconUrl: '...', iconSize: [...], iconAnchor: [...], etc. }
   * @returns {void}
   */
  setDivIcon(iconOptions) {
    if(this.map.ready && this.map._view_token === this._view_token) {
      this.map.context.map_view.setLeafletMarkerIcon(this.leaflet_obj, iconOptions, true);
    }
  }

  /**
   * Sets the position of the marker.
   * @param {number} lat - New latitude.
   * @param {number} lon - New longitude.
   * @returns {void}
   */
  setPosition(lat, lon) {
    this.lat = lat;
    this.lon = lon;
    if(this.map.ready && this.map._view_token === this._view_token) {
      this.map.context.map_view.setLeafletMarkerPosition(this.leaflet_obj, [lat, lon]);
    }
  }

  /**
   * Sets the rotation (in degrees) of the marker.
   * Leaflet markers can be rotated via CSS transform if using a DivIcon or a custom class.
   * This example uses a simple inline style transform if the marker's icon supports it.
   * @param {number} rotation - Rotation angle in degrees.
   * @returns {void}
   */
  setRotation(rotation) {
    if(this.map.ready && this.map._view_token === this._view_token) {
      this.map.context.map_view.setLeafletMarkerRotation(this.leaflet_obj, rotation);
    }
  }
}
