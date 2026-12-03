/**
 * @file JSLAB library geography map 3D submodule
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

/**
 * Class for map 3D.
 */
class PRDC_JSLAB_GEOGRAPHY_MAP_3D {

  /**
   * Creates a new 3D map instance.
   * @param {Object} jsl - The JSLAB instance or environment reference.
   * @param {*} token
   */
  constructor(jsl, token) {
    this.jsl = jsl;
    this.token = token;

    // Default camera parameters
    this.latitude = 44.8768331;
    this.longitude = 20.112352;
    this.height = 1000; // meters
    this.heading = 0; // degrees
    this.pitch = -30; // degrees

    this.wid;
    this.ready = false;
    this._entity_generation = Symbol();
  }

  /**
   * Opens a window with Cesium and initializes 3D map.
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
            throw new AggregateError([error, close_error], 'Globe initialization and window cleanup failed.');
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
   * Initializes a new Cesium view after its terrain and window dependencies are ready.
   * @returns {Promise<void>} View initialization.
   */
  async _openWindow() {
    var wid = this.jsl.inter.windows.openWindow('cesium.html');
    this.wid = wid;
    const windows = this.jsl.inter.windows;
    const win = this.win = windows.open_windows[wid];
    const view_token = this._view_token = Symbol();
    this.ready = false;
    win._closedSignal().addEventListener('abort', () => {
      if(this._view_token !== view_token) return;
      this.ready = false;
      this._opening = undefined;
      this.viewer = null;
      this.context = null;
      this.Cesium = null;
      this.win = null;
    }, { once: true });
    await windows._waitForWindowResource(win, () => win.ready);
    windows._requireCurrentWindow(wid, win);
    if(this._view_token !== view_token) return;
    const context = win.context;
    await windows._waitForWindowCondition(wid, () => !!context.Cesium && !!context.map_view);
    windows._requireCurrentWindow(wid, win);
    if(this._view_token !== view_token) return;
    context.imports_ready = true;
    context.map_3d_cont = context.document.getElementById('map-3d-cont');
    context.map_3d_cont.style = 'position: absolute;top:0;left:0;right:0;bottom:0;';

    // Initialize Cesium Viewer
    context.Cesium.Ion.defaultAccessToken = this.token;
    const terrain = await windows._waitForWindowResource(win,
      () => context.Cesium.CesiumTerrainProvider.fromIonAssetId(1), 15000);
    windows._requireCurrentWindow(wid, win);
    if(this._view_token !== view_token) return;
    this.viewer = context.map_view.createCesium('map-3d-cont', {
      terrainProvider: terrain,
      timeline: false,
      sceneModePicker: false,
      baseLayerPicker: false,
      geocoder: false,
      infoBox: false,
      selectionIndicator: false
    });
    if(!this.viewer) throw Error(this.jsl.inter.lang.string(785));
    if(this._view_configured) {
      context.map_view.setCesiumView(this.latitude, this.longitude, this.height, this.heading, this.pitch);
    }

    this.context = context;
    this.Cesium = context.Cesium;
    this.ready = true;
  }

  /**
   * Sets the camera view immediately or saves it for the next viewer initialization.
   * @param {number} lat - Latitude.
   * @param {number} lon - Longitude.
   * @param {number} height - Height in meters.
   * @param {number} [heading=0] - Heading in degrees.
   * @param {number} [pitch=-30] - Pitch in degrees.
   * @returns {void}
   */
  setView(lat, lon, height, heading = 0, pitch = -30) {
    this.latitude = lat;
    this.longitude = lon;
    this.height = height;
    this.heading = heading;
    this.pitch = pitch;
    this._view_configured = true;

    if(this.ready) this.context.map_view.setCesiumView(lat, lon, height, heading, pitch);
  }

  /**
   * Adds a new entity to the 3D map.
   * @param {Object} data - The data representing the entity to add.
   * @returns {PRDC_JSLAB_GEOGRAPHY_MAP_3D_ENTITY|null} The new entity or null when the map is closed.
   */
  addEntity(data) {
    if(!this.ready) return null;
    const entity = this.context.map_view.addCesiumEntity(data);
    return entity ? new PRDC_JSLAB_GEOGRAPHY_MAP_3D_ENTITY(this.jsl, this, data, entity) : null;
  }

  /**
   * Removes all entities from the 3D map viewer.
   * @returns {void}
   */
  removeAllEntities() {
    if(!this.ready) return;
    this._entity_generation = Symbol();
    this.context.map_view.removeAllCesiumEntities();
  }

  /**
   * Animates the camera to fly to the specified entity.
   * @param {Object} entity - The entity to fly to.
   * @returns {void}
   */
  flyTo(entity) {
    if(!this.ready || !this.jsl.inter.format.hasKey(entity, 'entity')) return;
    if(entity instanceof PRDC_JSLAB_GEOGRAPHY_MAP_3D_ENTITY &&
        (entity._view_token !== this._view_token || entity._entity_generation !== this._entity_generation)) return;
    this.context.map_view.flyToCesium(entity.entity);
  }
}

exports.PRDC_JSLAB_GEOGRAPHY_MAP_3D = PRDC_JSLAB_GEOGRAPHY_MAP_3D;

/**
 * Class for geography map 3 d entity.
 */
class PRDC_JSLAB_GEOGRAPHY_MAP_3D_ENTITY {

  /**
   * Creates a new 3D map entity and adds it to the viewer.
   * @param {Object} jsl - The JSL environment object.
   * @param {Object} map_3d - The 3D map instance where the entity will be added.
   * @param {Object} data - The data representing the entity.
   * @param {Object} entity Entity created by the map renderer.
   */
  constructor(jsl, map_3d, data, entity) {
    this.jsl = jsl;
    this.map_3d = map_3d;
    this.data = data;
    this._view_token = map_3d._view_token;
    this._entity_generation = map_3d._entity_generation;

    this.entity = entity;
  }

  /**
   * Animates the camera to fly to this entity.
   * @returns {void}
   */
  flyTo() {
    this.map_3d.flyTo(this);
  }
}
