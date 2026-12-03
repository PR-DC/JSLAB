/**
 * @file Owns the renderer resources of a map window
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Creates and releases the map in the renderer that owns its DOM.
 */
class PRDC_JSLAB_MAP_VIEW {

  /**
   * Registers cleanup for native windows and browser-managed frames.
   */
  constructor() {
    this._closed = false;
    this._dispose = undefined;
    globalThis.addEventListener('beforeunload', () => this._close(), { once: true });
    globalThis.__JSLAB_RENDERER_CLOSE__ = () => this._close();
  }

  /**
   * Creates a Leaflet map and installs its tile layer.
   * @param {string|HTMLElement} container Map container ID or element.
   * @param {number[]} center Initial latitude and longitude.
   * @param {number} zoom Initial zoom level.
   * @param {string} tileset Tile URL template.
   * @returns {Object|false} Leaflet map or false if the window has closed.
   */
  createLeaflet(container, center, zoom, tileset) {
    if(this._closed || this._dispose) return false;
    const map = L.map(container, { attributionControl: false });
    this._leaflet_map = map;
    this._dispose = () => {
      this._leaflet_map = undefined;
      map.remove();
    };
    map.once('unload', () => {
      if(this._leaflet_map !== map) return;
      this._leaflet_map = undefined;
      this._dispose = undefined;
    });
    map.setView(center, zoom);
    L.tileLayer(tileset).addTo(map);
    return map;
  }

  /**
   * Moves the active Leaflet map immediately to a new center and zoom.
   * @param {number[]} center Latitude and longitude.
   * @param {number} zoom Map zoom.
   * @returns {void}
   */
  setLeafletView(center, zoom) {
    const map = this._leaflet_map;
    if(!map) return;
    const current_zoom = map.getZoom();
    if(current_zoom === zoom || current_zoom === map._limitZoom(zoom)) {
      // Leaflet truncates the pan offset to whole pixels.
      const offset = map.latLngToContainerPoint(center).subtract(map.getSize().divideBy(2));
      if(Math.abs(offset.x) < 1 && Math.abs(offset.y) < 1) return;
    }
    map.setView(center, zoom, { animate: false });
  }

  /**
   * Changes the zoom immediately so it cannot overwrite a later center update.
   * @param {number} zoom Map zoom.
   * @returns {void}
   */
  setLeafletZoom(zoom) {
    const map = this._leaflet_map;
    if(!map) return;
    const current_zoom = map.getZoom();
    if(current_zoom !== zoom && current_zoom !== map._limitZoom(zoom)) map.setZoom(zoom, { animate: false });
  }

  /**
   * Creates and attaches a marker while the Leaflet map is live.
   * @param {number[]} position Latitude and longitude.
   * @returns {Object|null} Added marker, if the map is live.
   */
  addLeafletMarker(position) {
    const map = this._leaflet_map;
    return map ? L.marker(position).addTo(map) : null;
  }

  /**
   * Changes a marker's icon while the map is live.
   * @param {Object} marker Leaflet marker.
   * @param {Object} options Icon settings.
   * @param {boolean} markup Whether the icon uses markup.
   * @returns {void}
   */
  setLeafletMarkerIcon(marker, options, markup) {
    if(!this._leaflet_map) return;
    marker.setIcon(markup ? L.divIcon(options) : L.icon(options));
    marker.setRotationOrigin('center center');
  }

  /**
   * Moves a marker when its coordinates change.
   * @param {Object} marker Leaflet marker.
   * @param {number[]} position Latitude and longitude.
   * @returns {void}
   */
  setLeafletMarkerPosition(marker, position) {
    if(!this._leaflet_map) return;
    const current = marker.getLatLng();
    if(current.lat !== position[0] || current.lng !== position[1] || current.alt !== undefined) {
      marker.setLatLng(position);
    }
  }

  /**
   * Rotates a marker when its heading changes.
   * @param {Object} marker Leaflet marker.
   * @param {number} rotation Rotation in degrees.
   * @returns {void}
   */
  setLeafletMarkerRotation(marker, rotation) {
    if(this._leaflet_map && marker.options.rotationAngle !== rotation) marker.setRotationAngle(rotation);
  }

  /**
   * Creates a Cesium viewer.
   * @param {string|HTMLElement} container Globe container ID or element.
   * @param {Object} options Viewer options including its terrain provider.
   * @returns {Object|false} Cesium viewer or false if the window has closed.
   */
  createCesium(container, options) {
    if(this._closed || this._dispose) return false;
    const viewer = new Cesium.Viewer(container, options);
    this._cesium_viewer = viewer;
    this._dispose = () => {
      this._cesium_viewer = undefined;
      try {
        if(this._cesium_flight && !viewer.isDestroyed()) this._cancelCesiumFlight(viewer);
      } finally {
        this._cesium_flight = undefined;
        if(!viewer.isDestroyed()) viewer.destroy();
      }
    };
    return viewer;
  }

  /**
   * Applies the camera position immediately while its renderer owns a live viewer.
   * @param {number} lat Latitude in degrees.
   * @param {number} lon Longitude in degrees.
   * @param {number} height Height in meters.
   * @param {number} heading Heading in degrees.
   * @param {number} pitch Pitch in degrees.
   * @returns {void}
   */
  setCesiumView(lat, lon, height, heading, pitch) {
    const viewer = this._cesium_viewer;
    if(!viewer || viewer.isDestroyed()) return;
    this._cancelCesiumFlight(viewer);
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
      orientation: {
        heading: Cesium.Math.toRadians(heading),
        pitch: Cesium.Math.toRadians(pitch),
        roll: 0.0
      }
    });
  }

  /**
   * Cancels active camera motion and releases any queued flight owned by this renderer.
   * @param {Object} viewer Live Cesium viewer.
   * @returns {void}
   */
  _cancelCesiumFlight(viewer) {
    viewer.camera.cancelFlight();
    if(this._cesium_flight) {
      this._cesium_flight = undefined;
      // An empty zoom supersedes Cesium's queued flight without moving the camera.
      void viewer.zoomTo([]);
    }
  }

  /**
   * Adds an entity to the renderer's live viewer.
   * @param {Object} data Entity settings.
   * @returns {Object|null} The entity if a live viewer exists.
   */
  addCesiumEntity(data) {
    const viewer = this._cesium_viewer;
    if(!viewer || viewer.isDestroyed()) return null;
    return viewer.entities.add(data);
  }

  /**
   * Removes entities from the live viewer and cancels a flight to a removed entity.
   * @returns {void}
   */
  removeAllCesiumEntities() {
    const viewer = this._cesium_viewer;
    if(!viewer || viewer.isDestroyed()) return;
    const flight = this._cesium_flight;
    const removes_target = flight && viewer.entities.contains(flight.target);
    viewer.entities.removeAll();
    if(removes_target && this._cesium_flight === flight && !viewer.isDestroyed()) {
      this._cancelCesiumFlight(viewer);
    }
  }

  /**
   * Replaces the current entity flight and keeps its Promise inside the renderer.
   * @param {Object} target Entity or collection to fly to.
   * @returns {void}
   */
  flyToCesium(target) {
    const viewer = this._cesium_viewer;
    if(!viewer || viewer.isDestroyed() || target == null) return;
    // Cancel a running tween before Cesium registers the next flight's completion callback.
    if(this._cesium_flight) viewer.camera.cancelFlight();
    const completion = viewer.flyTo(target);
    const flight = this._cesium_flight = { target };
    const settled = () => {
      if(this._cesium_flight === flight) this._cesium_flight = undefined;
    };
    void completion.then(settled, error => {
      if(this._cesium_flight !== flight) return;
      settled();
      if(this._cesium_viewer === viewer && !viewer.isDestroyed()) console.error(error);
    });
  }

  /**
   * Disposes the map before its frame and graphics context are removed.
   * @returns {void}
   */
  _close() {
    this._closed = true;
    const dispose = this._dispose;
    this._dispose = undefined;
    dispose?.();
  }
}

var map_view = new PRDC_JSLAB_MAP_VIEW();
