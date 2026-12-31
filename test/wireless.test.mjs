import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openPrinter, findGranted, requestPrinter } from '../src/wireless.js';

const spp = '00001101-0000-1000-8000-00805f9b34fb';
function reply(value) {
  const body = Buffer.from(JSON.stringify(value));
  const packet = Buffer.alloc(body.length + 22);
  packet.set([126, 100, 0, 1, 7, 3]);
  packet.writeUInt16LE(body.length, 18);
  packet.set(body, 20);
  packet[packet.length - 2] = packet.subarray(1).reduce((a, b) => a + b);
  packet[packet.length - 1] = 126;
  return packet;
}

function fakeDevice({ classic = false, model = 'DHP700', onData = ack => ack() } = {}) {
  const device = new EventTarget(), writes = [];
  let notify, ack, statusIndex = 0;
  const status = [[20, 2000, '::0'], [40, 3030, '::0'], [20, 2000, '::0']];
  const write = async data => {
    const p = Buffer.from(data);
    assert.equal(p.at(-2), p.subarray(1, -2).reduce((a, b) => a + b) & 255);
    if (p[3] === 2) {
      writes.push(p);
      return onData(ack, event => notify(reply(event)));
    }
    const { id, method, params } = JSON.parse(p.subarray(20, -2));
    writes.push({ method, params });
    const result = method === 'combo-job' ? [{ 'job-id': 259 }]
      : params[0] === 'model' ? [model, 'printer1']
      : params[0] === 'printer-state' ? status[statusIndex++] : ['SKU', '1.0.15', 5013];
    const packet = reply({ id, result });
    notify(packet.subarray(0, 19));
    notify(packet.subarray(19));
  };
  if (classic) {
    device.getInfo = () => ({ bluetoothServiceClassId: spp });
    device.open = async () => {
      device.readable = new ReadableStream({ start(controller) { notify = bytes => controller.enqueue(bytes); } });
      device.writable = new WritableStream({ write });
    };
    device.close = async () => { device.closed = true; };
  } else {
    const characteristics = {};
    for (const number of [0xff01, 0xff02, 0xff03]) {
      const ch = characteristics[number] = new EventTarget();
      ch.startNotifications = async () => {};
      ch.emit = bytes => {
        ch.value = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
        ch.dispatchEvent(new Event('characteristicvaluechanged'));
      };
    }
    notify = characteristics[0xff01].emit;
    ack = () => characteristics[0xff03].emit(Uint8Array.of(1, 1));
    characteristics[0xff02].writeValueWithoutResponse = write;
    device.gatt = {
      connected: true,
      disconnect() { this.connected = false; },
      connect: async () => ({ getPrimaryService: async id => {
        assert.equal(id, 0xff00);
        return { getCharacteristic: async number => characteristics[number] };
      } }),
    };
  }
  return { device, writes };
}

const plt = Uint8Array.of(127, 128);
const jpeg = new Uint8Array(160).fill(255);
test('Bluetooth device selection only exposes named S1 or paired SPP devices', async t => {
  const ble = { name: 'Liene PixCut S1-1234' }, other = { name: 'Other printer' };
  t.after(() => { delete navigator.bluetooth; delete navigator.serial; });
  navigator.bluetooth = {
    requestDevice: o => o.filters, getDevices: async () => [other, ble],
  };
  navigator.serial = { requestPort: o => o.filters, getPorts: async () => [other] };
  assert.deepEqual(await requestPrinter(), [{ namePrefix: 'Liene PixCut S1' }]);
  assert.deepEqual(await requestPrinter('classic'), [{ bluetoothServiceClassId: spp }]);
  assert.equal(await findGranted(), ble);
  assert.equal(await findGranted('classic'), null);
});

test('wrong model closes both links before any job', async () => {
  for (const classic of [false, true]) {
    const { device, writes } = fakeDevice({ classic, model: 'other' });
    await assert.rejects(openPrinter(device), /PixCut S1/);
    assert.deepEqual(writes.map(w => w.method), ['get-prop']);
    assert.ok(classic ? device.closed : !device.gatt.connected);
  }
});

for (const classic of [false, true]) {
  test((classic ? 'Classic' : 'BLE') + ' sends one ordered PLT + JPEG stream and waits for active then idle', async t => {
    const schedule = setTimeout;
    t.mock.method(globalThis, 'setTimeout', (fn, ms) => schedule(fn, ms === 2000 ? 0 : ms));
    const { device, writes } = fakeDevice({ classic, onData: ack => ack?.() });
    const c = await openPrinter(device);
    assert.equal(c.info['serial-number'], 'printer1');
    const result = await c.px.printAndCut(jpeg, plt);
    assert.deepEqual(result, { jobId: 259, cut: true });
    const data = writes.filter(Buffer.isBuffer);
    assert.equal(data.length, classic ? 1 : 2);
    assert.equal(data[0].length, classic ? 188 : 182);
    assert.equal(data[0].readUInt16LE(14), data.length);
    assert.equal(data.at(-1).readUInt16LE(16), data.length);
    assert.ok(data.every(p => p.readUInt32LE(20) === 259 && p[19] & 32));
    assert.deepEqual(Buffer.concat(data.map(p => p.subarray(24, -2))), Buffer.concat([plt, jpeg]));
    await c.close();
  });
}

test('BLE waits for ACK and stops after a printer error, disconnect, or cancel', async () => {
  for (const reason of ['error', 'disconnect', 'cancel']) {
    let resume;
    const abort = new AbortController();
    const { device, writes } = fakeDevice({ onData(ack, emit) {
      resume = () => {
        if (reason === 'error') emit({ method: 'event.rpt_err', params: { 'error-code': -8013 } });
        if (reason === 'disconnect') device.dispatchEvent(new Event('gattserverdisconnected'));
        if (reason === 'cancel') { abort.abort(); ack(); }
      };
    } });
    const c = await openPrinter(device);
    const job = c.px.printAndCut(jpeg, plt, { signal: abort.signal });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.filter(Buffer.isBuffer).length, 1);
    resume();
    await assert.rejects(job, /8013|connection closed|aborted/i);
    assert.equal(writes.filter(Buffer.isBuffer).length, 1);
    if (reason === 'cancel') assert.equal(writes.at(-1).method, 'cancel-job');
    await c.close();
  }
});

test('abort after upload sends only one cancellation', async () => {
  const abort = new AbortController();
  const { device, writes } = fakeDevice();
  const c = await openPrinter(device);
  await assert.rejects(c.px.printAndCut(jpeg, plt, {
    signal: abort.signal, onStatus: status => { if (status.progress === 1) abort.abort(); },
  }), { name: 'AbortError' });
  assert.equal(writes.filter(w => w.method === 'cancel-job').length, 1);
  await c.close();
});
