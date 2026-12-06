/**
 * @file JSLAB geography map 3D submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
var tests = new PRDC_JSLAB_TESTS();

if(globalThis.gui_test_app) {
  tests.add('geoglobe retires pending terrain and reopens with the latest camera and new entities', async function(assert, fixtures) {
    await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
      name: 'drive geoglobe through the real window and Cesium viewer',
      timeout_ms: 50000,
      web_ui_workspace: !globalThis.gui_desktop,
      workspace_fixture: fixtures['cesium-terrain'],
      fun: async function(assert, terrainRequests) {
        let nextRequest = 0;
        const terrainRequest = async () => {
          const request = await assert.waitFor(() => terrainRequests[nextRequest], 'Cesium requests terrain', 12000);
          nextRequest++;
          return request;
        };
        const retire = async wid => {
          if(getWindow(wid)) await closeWindow(wid);
          assert.equal(getWindow(wid), false);
        };
        try {
          for(const clear of [false, true]) {
            const expected = clear ? 'JslabInterrupted' : jsl.inter.lang.string(785);
            const abandoned = geoglobe().then(() => 'opened', error => clear ? error.name : error.message);
            const pending = await terrainRequest();
            assert.ok(getWindow(pending.wid));
            if(clear) jsl.inter.execution.clearWorkspaceResources();
            else await retire(pending.wid);
            assert.equal(await abandoned, expected);
            pending.release();
            await new jsl._Promise(resolve => jsl._setTimeout(resolve, 0));
            assert.equal(getWindow(pending.wid), false);
            assert.equal(pending.viewers, 0);
          }

          const opening = geoglobe();
          (await terrainRequest()).release();
          const globe = await opening;
          assert.equal(globe.ready, true);
          assert.ok(globe.viewer instanceof globe.Cesium.Viewer);
          const marker = (id, longitude) => ({ id, position: globe.Cesium.Cartesian3.fromDegrees(longitude, 35),
            point: { pixelSize: 10 } });
          const old = globe.addEntity(marker('initial', 25));
          assert.equal(globe.viewer.entities.getById('initial')?.id, old.entity.id);
          old.flyTo();
          const flight = globe.viewer.cesiumWidget._zoomPromise;
          globe.removeAllEntities();
          assert.equal(await flight, false);
          const replacement = globe.addEntity(marker('replacement', 26));
          globe.flyTo(replacement);
          old.flyTo();
          assert.equal(globe.context.map_view._cesium_flight?.target?.id, replacement.entity.id);
          const oldWindow = globe.wid;
          await retire(oldWindow);
          assert.equal(globe.ready, false);
          assert.equal(globe.viewer, null);
          assert.equal(globe.addEntity({ id: 'while closed' }), null);

          const reopening = globe.createWindow();
          const latest = await terrainRequest();
          assert.ok(latest.wid !== oldWindow);
          const sameOpening = globe.createWindow();
          globe.setView(40, 20, 100);
          globe.setView(42, 22, 200, 30, -40);
          assert.equal(globe.ready, false);
          assert.equal(globe.viewer, null);
          latest.release();
          await Promise.all([reopening, sameOpening]);
          assert.equal(terrainRequests.length, 4);
          assert.equal(latest.viewers, 1);
          assert.equal(globe.ready, true);
          const assertCamera = expected => {
            const { latitude, longitude, height } = globe.viewer.camera.positionCartographic;
            const degrees = globe.Cesium.Math.toDegrees;
            const camera = [degrees(latitude), degrees(longitude), height,
              degrees(globe.viewer.camera.heading), degrees(globe.viewer.camera.pitch)];
            assert.ok(camera.every((value, index) => Math.abs(value - expected[index]) < 0.001), JSON.stringify(camera));
          };
          assertCamera([42, 22, 200, 30, -40]);
          globe.setView(43, 23, 220, 20, -30);
          assertCamera([43, 23, 220, 20, -30]);
          replacement.flyTo();
          assert.equal(globe.context.map_view._cesium_flight, undefined);
          const current = globe.addEntity(marker('current', 28));
          assert.equal(globe.viewer.entities.getById('current')?.id, current.entity.id);
          globe.flyTo({ entity: current.entity });
          assert.equal(globe.context.map_view._cesium_flight?.target?.id, current.entity.id);
          globe.viewer.destroy();
          assert.equal(globe.addEntity({ id: 'after destruction' }), null);
        } finally {
          for(const request of terrainRequests) {
            try {
              await retire(request.wid);
            } finally {
              request.release();
            }
          }
        }
      }
    }, assert);
  }, { tags: ['gui', 'cesium-window-migration'], gui_overrides: ['cesium-terrain'], timeout_ms: 60000 });
}


exports.MODULE_TESTS = tests;
