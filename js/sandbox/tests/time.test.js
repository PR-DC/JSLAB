/**
 * @file JSLAB time submodule tests
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

const { PRDC_JSLAB_TESTS } = require('../../other-shared/tester');
const tests = new PRDC_JSLAB_TESTS();

tests.add('Workspace timers measure elapsed time and bind tic to the active workspace', function(assert) {
  const started = tic;
  assert.equal(typeof started, 'number');
  assert.equal(jsl.context.last_tic, started);
  assert.ok(toc(started) >= 0);
  // Converting tic seconds back to milliseconds can round just below zero.
  assert.ok(tocms(started) >= -1e-9);

  const timer = Object.getOwnPropertyDescriptor(jsl.context, 'tic').get;
  const receiver = {};
  const detachedStart = timer.call(receiver);
  assert.equal(jsl.context.last_tic, detachedStart);
  assert.equal(Object.hasOwn(receiver, 'last_tic'), false);
  assert.ok(toc() >= 0);
  assert.ok(tocms() >= -1e-9);
}, { tags: ['time', 'command-window', 'runtime-workspace-data'] });

tests.add('timezone-aware date and time use the documented formats and UTC date', function(assert) {
  const original = jsl.inter.time._timezone;
  const before = Date.now();
  let values;
  try {
    setTimezone('UTC');
    values = [getTime(), getFullTime(), getDate(), getDateTime(), getDateTimeFull(), getDateTimeStr()];
  } finally {
    setTimezone(original);
  }
  const after = Date.now();
  const formats = [/^\d\d:\d\d:\d\d$/, /^\d\d:\d\d:\d\d\.\d{3}$/, /^\d\d\.\d\d\.\d{4}\.$/,
    /^\d\d\.\d\d\.\d{4}\. \d\d:\d\d:\d\d$/, /^\d\d\.\d\d\.\d{4}\. \d\d:\d\d:\d\d\.\d{3}$/,
    /^\d{8}_\d{6}$/];
  for(let index = 0; index < values.length; index++) {
    assert.ok(formats[index].test(values[index]), values[index]);
  }
  const fields = /^(\d\d)(\d\d)(\d{4})_(\d\d)(\d\d)(\d\d)$/.exec(values[5]).slice(1).map(Number);
  const [day, month, year, hours, minutes, seconds] = fields;
  const timestamp = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  assert.ok(timestamp >= Math.floor(before / 1000) * 1000 && timestamp <= after, values[5]);
}, { tags: ['time', 'command-window', 'runtime-workspace-data'] });

tests.add('getTimestamp returns Unix milliseconds even when the display timezone is invalid', function(assert) {
  const original = jsl.inter.time._timezone;
  for(const zone of ['Europe/Belgrade', 'Missing/Zone']) {
    const before = Date.now();
    let timestamp;
    try {
      setTimezone(zone);
      timestamp = getTimestamp();
    } finally {
      setTimezone(original);
    }
    assert.ok(Number.isInteger(timestamp) && timestamp >= before && timestamp <= Date.now());
  }
}, { tags: ['time', 'command-window', 'runtime-workspace-data'] });

tests.add('The workspace and its worker agree on nautical and civil time zones', async function(assert) {
  const zoneRules = () => {
    const [zones, letters] = timezone([[0, 15, -15], [180, -180, 375]], { ReturnDetails: true });
    const australia = timezones('Australia');
    const lord_howe = australia.getVariable('Name').indexOf('Australia/Lord_Howe');
    return {
      zones,
      letters,
      radians: timezone(Math.PI / 6, 'radians'),
      new_york: tzoffset(['2024-01-15T12:00:00', '2024-07-15T12:00:00'],
        { TimeZone: 'America/New_York', ReturnDST: true }),
      fixed: tzoffset('2024-07-01T12:00:00+05:45'),
      lord_howe: [australia.getVariable('UTCOffset')[lord_howe], australia.getVariable('DSTOffset')[lord_howe]]
    };
  };
  const expected = {
    zones: [[0, -1, 1], [-12, 12, -1]],
    letters: [['Z', 'A', 'N'], ['M', 'Y', 'A']],
    radians: -2,
    new_york: [[-5, -4], [0, 1]],
    fixed: 5.75,
    lord_howe: [10.5, 0.5]
  };
  assert.deepEqual(zoneRules(), expected);
  try {
    parallel.init(1);
    assert.deepEqual(await parallel.run({}, null, [], zoneRules), expected);
  } finally {
    parallel.terminate();
  }
}, { tags: ['matlab-timezones', 'matlab-web-timezones', 'time', 'command-window'], timeout_ms: 30000 });

exports.MODULE_TESTS = tests;
