/**
 * @file Desktop network telemetry, drawing, and workspace activity regression
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { once } = require('node:events');
const { createSocket } = require('node:dgram');
const { createServer } = require('node:net');
const { PRDC_JSLAB_CLI_SESSION } = require('../../cli/session');
const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();
const gui_tests = new PRDC_JSLAB_TESTS();

gui_tests.add('GUI shows workspace updates from immediate and awaited TCP callbacks', async function(assert, fixtures) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  const { main } = gui_test_app;
  const fixture = fixtures['tcp-loopback'];
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, `
    var gui_tcp_value = 0;
    var gui_tcp_client = tcp('127.0.0.1', ${fixture.port});
    gui_tcp_client.setOnData(async data => {
      if(data.toString() === 'delayed') {
        await new Promise(resolve => setTimeout(resolve, 150));
        gui_tcp_value = true;
      } else {
        gui_tcp_value = 'received';
      }
    });
  `, 'gui-tcp-connected');
  try {
    const peer = await fixture.connection();
    peer.write('sample');
    await main.waitFor(() => document.querySelector('#workspace [variable="gui_tcp_value"]')?.children[1].textContent === 'string',
      'workspace updates after synchronous TCP data');
    peer.write('delayed');
    await main.waitFor(() => document.querySelector('#workspace [variable="gui_tcp_value"]')?.children[1].textContent === 'boolean',
      'workspace updates after awaited TCP data');
    assert.equal(await main.evaluate(() => win_main.evaluating), false);
  } finally {
    await PRDC_JSLAB_GUI_TESTER.runCommand(main,
      'gui_tcp_client.close(); delete globalThis.gui_tcp_client; delete globalThis.gui_tcp_value;',
      'gui-tcp-disconnected');
  }
}, { tags: ['gui', 'networking', 'telemetry'], gui_requires: ['native-tcp'],
  gui_overrides: ['tcp-loopback'], timeout_ms: 30000 });

gui_tests.add('GUI reopened TCP connection delivers data after a retired callback rejects', async function(_assert, fixtures) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  const { main } = gui_test_app;
  await PRDC_JSLAB_GUI_TESTER.runCommand(main, `await (async () => {
    const port = ${fixtures['tcp-loopback'].port};
    let first, replacement, reject_old, received_first, received_second, received_third;
    const deliveries = [];
    const first_data = new Promise(resolve => { received_first = resolve; });
    const second_data = new Promise(resolve => { received_second = resolve; });
    const third_data = new Promise(resolve => { received_third = resolve; });
    try {
      first = tcp('127.0.0.1', port, function() { this.write(Buffer.from([1])); });
      first.setOnData(data => {
        deliveries.push(...data);
        received_first();
        return new jsl._Promise((_resolve, reject) => { reject_old = reject; });
      });
      await first_data;
      first.close();
      replacement = tcp('127.0.0.1', port, function() { this.write(Buffer.from([2])); });
      replacement.setOnData(data => {
        deliveries.push(...data);
        if(data.includes(2)) received_second();
        if(data.includes(3)) received_third();
      });
      await second_data;
      reject_old(Error('Retired TCP receive callback failed'));
      replacement.write(Buffer.from([3]));
      await third_data;
      if(deliveries.join(',') !== '1,2,3' || first.active || !replacement.active) {
        throw Error('Unexpected TCP deliveries: ' + JSON.stringify(deliveries));
      }
    } finally {
      first?.close();
      replacement?.close();
    }
  })();`, 'gui-tcp-reconnected');
}, { tags: ['gui', 'networking', 'telemetry'], gui_requires: ['native-tcp'],
  gui_overrides: ['tcp-loopback'], timeout_ms: 30000 });

for(const transport of ['TCP', 'TCP stream', 'UDP']) {
  tests.add('desktop ' + transport + ' telemetry keeps two windows drawing while workspace activity is sampled', async function(assert) {
    const use_tcp = transport !== 'UDP';
    const use_stream = transport === 'TCP stream';
    const samples = use_stream ? 120 : 20;
    const period = 100;
    const session = new PRDC_JSLAB_CLI_SESSION({ cwd: process.cwd(), headless: true, timeout: 20 });
    let peer, producer, producer_error;
    const sent = [];
    const stopOnError = error => {
      if(error) {
        producer_error = error;
        clearTimeout(producer);
      }
    };
    const sendSamples = send => {
      let sequence = 0;
      const started = performance.now();
      const sendNext = () => {
        const packet = Buffer.alloc(9);
        packet.writeUInt8(++sequence, 0);
        packet.writeDoubleLE(Date.now(), 1);
        sent.push(performance.now());
        send(packet);
        if(sequence < samples) {
          const remaining = started + (sequence + 1) * period - performance.now();
          producer = setTimeout(sendNext, Math.max(0, remaining));
        }
      };
      producer = setTimeout(sendNext, period);
    };
    const server = use_tcp ? createServer(socket => {
      peer = socket;
      socket.setNoDelay(true);
      socket.on('error', stopOnError);
      socket.once('data', () => sendSamples(packet => socket.write(packet)));
    }) : createSocket('udp4');
    try {
      const listening = once(server, 'listening');
      if(use_tcp) {
        server.listen(0, '127.0.0.1');
      } else {
        server.on('error', stopOnError);
        server.once('message', (_data, sender) => {
          sendSamples(packet => server.send(packet, sender.port, sender.address, stopOnError));
        });
        server.bind(0, '127.0.0.1');
      }
      await listening;
      await session.start();
      const result = await session.execute('evaluate_code', { code: `
        const canvas_view = await openCanvas();
        const map = await webmap('data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=');
        const panel_view = map.context;
        const marker = map.addMarker(44.8, 20.1);
        marker.setDivIcon({ html: '0' });
        const label = marker.leaflet_obj.getElement();
        const drawing = canvas_view.canvas.getContext('2d');
        const frames = [[], []];
        const latencies = [[], []];
        let incoming = Buffer.alloc(0);
        let tracked_callbacks = 0;
        let caught_executor_errors = 0;
        let peak_promises = 0;
        let pending_before_receive = 0;
        let retained_before_receive = 0;
        let gamepad_updates = 0;
        const first_gamepad_samples = [];
        let workspace_updates = 0;
        let workspace_publications = 0;
        let activity_updates = 0;
        let repeated_activity_updates = 0;
        let previous_activity;
        const env = jsl.inter.env;
        const setWorkspace = env.setWorkspace;
        const publishWorkspace = jsl._publishWorkspaceSnapshot;
        const setStats = env.setStats;
        const system_navigator = jsl.env.navigator;
        const baseline = jsl.promises_number;
        const retained_baseline = Object.keys(jsl.started_promises).length;
        const started = Date.now();
        let client, stream, deadline, activity_interval, gamepad;
        try {
          env.setWorkspace = function() {
            workspace_updates++;
            return setWorkspace.call(this);
          };
          jsl._publishWorkspaceSnapshot = function(rows, publish) {
            return publishWorkspace.call(this, rows, current => {
              workspace_publications++;
              publish(current);
            });
          };
          jsl.context.telemetry_snapshot_fixture = 0;
          env.setStats = function(stats) {
            activity_updates++;
            if(previous_activity && Object.keys(stats).every(key => stats[key] === previous_activity[key])) {
              repeated_activity_updates++;
            }
            previous_activity = stats;
            return setStats.call(this, stats);
          };
          activity_interval = setInterval(() => {}, 1000);
          if(${use_stream}) {
            let sample = 0, release_first_callback, release_sample;
            jsl.env.navigator = {
              getGamepads: () => {
                if(++sample === release_sample) release_first_callback();
                return [{ id: 'Telemetry test joystick', connected: true, timestamp: sample, axes: [0, 0], buttons: [] }];
              }
            };
            gamepad = getGamepad('Telemetry test joystick', 20);
            gamepad.setOnData(({ timestamp: sample }) => {
              if(++gamepad_updates <= 2) first_gamepad_samples.push(sample);
              if(gamepad_updates === 1) {
                release_sample = sample + 6;
                return new jsl._Promise(resolve => { release_first_callback = resolve; });
              }
            });
          }
          await new jsl._Promise((resolve, reject) => {
            deadline = jsl._setTimeout(() => reject(Error('Timed out waiting for telemetry frames')), ${samples * period + 5500});
            if(${use_tcp}) {
              client = tcp('127.0.0.1', ${server.address().port}, () => client.write('start'));
            } else {
              client = udpServer(0);
              client.com.once('listening', () => {
                client.com.send('start', ${server.address().port}, '127.0.0.1', error => { if(error) reject(error); });
              });
            }
            client.setOnError(reject);
            const drawTelemetry = data => {
              pending_before_receive = Math.max(pending_before_receive, jsl.promises_number - baseline);
              retained_before_receive = Math.max(retained_before_receive, Object.keys(jsl.started_promises).length - retained_baseline);
              incoming = Buffer.concat([incoming, data]);
              while(incoming.length >= 9) {
                const sequence = incoming.readUInt8(0);
                jsl.context.telemetry_snapshot_fixture = sequence;
                const sent_at = incoming.readDoubleLE(1);
                incoming = incoming.subarray(9);
                for(let i = 0; i < 32; i++) Promise.resolve().then(() => tracked_callbacks++);
                for(let i = 0; i < 4; i++) {
                  new Promise(() => { throw Error('telemetry fixture'); }).catch(() => caught_executor_errors++);
                }
                peak_promises = Math.max(peak_promises, jsl.promises_number - baseline);
                canvas_view.requestAnimationFrame(() => {
                  drawing.fillStyle = 'rgb(' + sequence + ', 0, 0)';
                  drawing.fillRect(0, 0, 1, 1);
                  frames[0].push(sequence);
                  latencies[0].push(Date.now() - sent_at);
                  if(frames[0].length === ${samples} && frames[1].length === ${samples}) resolve();
                });
                panel_view.requestAnimationFrame(() => {
                  const lat = 44.8 + sequence / 100000;
                  marker.setPosition(lat, 20.1);
                  marker.setRotation(sequence);
                  map.setCenter(lat, 20.1);
                  label.textContent = String(sequence);
                  frames[1].push(sequence);
                  latencies[1].push(Date.now() - sent_at);
                  if(frames[0].length === ${samples} && frames[1].length === ${samples}) resolve();
                });
              }
            };
            if(${use_stream}) {
              client.setOnData(() => {});
              const { PassThrough } = jsl._require('node:stream');
              stream = client.com.pipe(new PassThrough());
              stream.on('data', drawTelemetry);
            } else {
              client.setOnData(drawTelemetry);
            }
          });
          let gamepad_stopped = true;
          if(gamepad) {
            gamepad.close();
            const last_update = gamepad_updates;
            await new jsl._Promise(resolve => jsl._setTimeout(resolve, 80));
            gamepad_stopped = last_update === gamepad_updates;
          }
          const viewport = map.leaflet_obj;
          const target = viewport.latLngToContainerPoint([44.8 + ${samples} / 100000, 20.1]);
          disp(JSON.stringify({
            frames, latencies, tracked_callbacks, caught_executor_errors, peak_promises, workspace_updates, activity_updates,
            repeated_activity_updates, workspace_publications, pending_before_receive, retained_before_receive,
            gamepad_updates, gamepad_stopped, first_gamepad_samples,
            elapsed: Date.now() - started, pending_promises: jsl.promises_number - baseline,
            retained_promises: Object.keys(jsl.started_promises).length - retained_baseline,
            pixel: drawing.getImageData(0, 0, 1, 1).data[0], label: label.textContent,
            marker_lat: marker.leaflet_obj.getLatLng().lat,
            center_offset: target.distanceTo(viewport.getSize().divideBy(2)),
            rotation: marker.leaflet_obj.options.rotationAngle
          }));
        } finally {
          gamepad?.close();
          jsl.env.navigator = system_navigator;
          clearInterval(activity_interval);
          delete jsl.context.telemetry_snapshot_fixture;
          jsl._publishWorkspaceSnapshot = publishWorkspace;
          jsl._clearTimeout(deadline);
          stream?.destroy();
          client?.close();
          env.setWorkspace = setWorkspace;
          env.setStats = setStats;
          canvas_view.close();
          panel_view.close();
        }
      ` });
      assert.ok(result.success, producer_error?.message || result.error);
      const report = JSON.parse(result.output.find(entry => entry.type === 'disp').text);
      const description = JSON.stringify(report);
      const expected = Array.from({ length: samples }, (_, index) => index + 1);
      assert.equal(sent.length, samples, description);
      assert.approx(sent.at(-1) - sent[0], period * (samples - 1), period, description);
      assert.deepEqual(report.frames, [expected, expected], description);
      assert.equal(report.pixel, samples, description);
      assert.equal(report.label, String(samples), description);
      assert.approx(report.marker_lat, 44.8 + samples / 100000, 1e-9, description);
      assert.ok(report.center_offset <= 1, description);
      assert.equal(report.rotation, samples, description);
      assert.equal(report.tracked_callbacks, samples * 32, description);
      assert.equal(report.caught_executor_errors, samples * 4, description);
      assert.ok(report.peak_promises >= 32, description);
      assert.ok(report.pending_before_receive <= 2, description);
      assert.ok(report.pending_promises <= 2, description);
      assert.ok(report.retained_before_receive <= 2, description);
      assert.ok(report.retained_promises <= 2, description);
      if(use_stream) {
        assert.ok(report.gamepad_updates >= samples * period / 40, description);
        assert.equal(report.first_gamepad_samples.length, 2, description);
        assert.equal(report.first_gamepad_samples[1] - report.first_gamepad_samples[0], 6, description);
        assert.equal(report.gamepad_stopped, true, description);
      }
      assert.ok(report.workspace_updates >= 1 && report.workspace_updates <= Math.ceil(report.elapsed / 500) + 1, description);
      assert.equal(report.workspace_publications, 1, description);
      assert.ok(report.activity_updates >= 1 && report.activity_updates <= Math.ceil(report.elapsed / 100) + 1, description);
      assert.equal(report.repeated_activity_updates, 0, description);
      for(const frames of report.latencies) {
        assert.ok(frames.filter(delay => delay < period * 2).length >= samples - 3, description);
      }
    } finally {
      clearTimeout(producer);
      peer?.destroy();
      try {
        if(!use_tcp || server.listening) await new Promise(resolve => server.close(resolve));
      } finally {
        await session.close();
      }
    }
  }, { tags: ['integration', 'networking', 'windows'], timeout_ms: 60000 });
}

gui_tests.add('GUI rebound UDP port discards queued datagrams from the old receiver', async function() {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  await PRDC_JSLAB_GUI_TESTER.runCommand(gui_test_app.main, `await (async () => {
      const { once } = require('node:events');
      const deliveries = [];
      let first, replacement, sender, reject_old;
      try {
        first = udpServer(0);
        await once(first.com, 'listening');
        const port = first.com.address().port;
        sender = udp('127.0.0.1', port);
        await once(sender.com, 'connect');
        first.setOnData(data => {
          deliveries.push(...data);
          return new jsl._Promise((_resolve, reject) => { reject_old = reject; });
        });
        const send = async (receiver, value) => {
          const message = once(receiver.com, 'message');
          sender.write(Buffer.from([value]));
          await message;
        };
        await send(first, 1);
        await send(first, 2);
        const closed = once(first.com, 'close');
        first.close();
        await closed;
        replacement = udpServer(port);
        await once(replacement.com, 'listening');
        replacement.setOnData(data => { deliveries.push(...data); });
        await send(replacement, 3);
        reject_old(Error('Retired UDP receive callback failed'));
        reject_old = undefined;
        await send(replacement, 4);
        if(deliveries.join(',') !== '1,3,4' || first.active || !replacement.active) {
          throw Error('Unexpected UDP deliveries: ' + JSON.stringify(deliveries));
        }
      } finally {
        first?.close();
        reject_old?.(Error('Retiring UDP test callback'));
        replacement?.close();
        sender?.close();
      }
  })();`, 'gui-udp-rebound');
}, { tags: ['gui', 'networking', 'udp', 'telemetry'], gui_requires: ['native-udp'], timeout_ms: 30000 });

gui_tests.add('Visible preview windows can close repeatedly while real TCP and UDP callbacks keep delivering', async function(assert, fixtures) {
  const { PRDC_JSLAB_GUI_TESTER } = require('../../../tester/gui/gui-test-lifecycle');
  await PRDC_JSLAB_GUI_TESTER.runWorkspaceTest({
    name: 'Keep local TCP and UDP traffic running as previews close',
    timeout_ms: 25000,
    fun: async function(assert, port) {
      const { once } = require('node:events');
      const { windows } = jsl.inter;
      const original = Object.keys(windows.open_windows);
      const previews = [], tcp_data = [], udp_data = [], sent = [];
      let stream, sender, receiver, timer, failure;
      const onError = error => { failure = error; };
      try {
        stream = tcp('127.0.0.1', port);
        stream.setOnError(onError);
        stream.setOnData(data => { tcp_data.push(...data); });
        await once(stream.com, 'connect');
        receiver = udpServer(0);
        receiver.setOnError(onError);
        receiver.setOnData(data => { udp_data.push(...data); });
        await once(receiver.com, 'listening');
        sender = udp('127.0.0.1', receiver.com.address().port);
        sender.setOnError(onError);
        await once(sender.com, 'connect');

        timer = jsl._setInterval(() => {
          const value = sent.length & 255;
          sent.push(value);
          stream.write(Buffer.of(value));
          sender.write(Buffer.of(value));
        }, 12);
        for(let round = 0; round < 4; round++) {
          const pair = [openWindow('blank.html'), openWindow('blank.html')];
          previews.push(...pair);
          await jsl._Promise.all(pair.map(id => getWindow(id).ready));
          const delivered = Math.min(tcp_data.length, udp_data.length);
          assert.deepEqual(await jsl._Promise.all(pair.map(id => closeWindow(id))), [true, true]);
          await assert.waitFor(() => failure || Math.min(tcp_data.length, udp_data.length) > delivered,
            'both transports deliver beyond the preview close');
          if(failure) throw failure;
        }
        jsl._clearInterval(timer);
        await assert.waitFor(() => failure || (tcp_data.length >= sent.length && udp_data.length >= sent.length),
          'all sent TCP and UDP samples arrive');
        if(failure) throw failure;
        assert.deepEqual(tcp_data, sent);
        assert.deepEqual(udp_data, sent);
        assert.deepEqual(Object.keys(windows.open_windows), original);
      } finally {
        jsl._clearInterval(timer);
        stream?.close();
        sender?.close();
        receiver?.close();
        await jsl._Promise.all(previews.map(id => closeWindow(id)));
      }
    }
  }, assert, fixtures['tcp-loopback'].port);
}, { tags: ['gui', 'networking', 'telemetry'], gui_requires: ['native-tcp', 'native-udp'],
  gui_overrides: ['tcp-loopback'], timeout_ms: 30000 });

exports.MODULE_TESTS = globalThis.gui_test_app ? gui_tests : tests;
