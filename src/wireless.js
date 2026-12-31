// Hannto wire format and BLE pacing: https://github.com/eastbaymakersclub/pixcut-s1
// Only a user-selected, positively identified S1 can receive a job.
import { PixCut, MEDIA_4X7, MAX_JPEG_BYTES, ALERTS, describeAlerts, alertCodes } from './protocol.js';

const SPP = '00001101-0000-1000-8000-00805f9b34fb';
const namePrefix = 'Liene PixCut S1';
const enc = new TextEncoder(), dec = new TextDecoder();
export const supported = mode => !!(mode === 'classic' ? globalThis.navigator?.serial : globalThis.navigator?.bluetooth);

export function requestPrinter(mode) {
  return mode === 'classic'
    ? navigator.serial.requestPort({ filters: [{ bluetoothServiceClassId: SPP }] })
    : navigator.bluetooth.requestDevice({ filters: [{ namePrefix }], optionalServices: [0xff00] });
}

let pairedPort;
export async function findGranted(mode) {
  if (!supported(mode)) return null;
  // Web Serial grants don't expose a stable identity across page loads.
  if (mode === 'classic') return pairedPort && (await navigator.serial.getPorts()).includes(pairedPort) ? pairedPort : null;
  const devices = await navigator.bluetooth.getDevices?.() ?? [];
  return devices.find(d => d.name?.startsWith(namePrefix)) ?? null;
}

function checksum(bytes) {
  let sum = 0;
  for (let i = 1; i < bytes.length - 2; ++i) sum += bytes[i];
  return sum & 255;
}

function frame(data, jobId, index = 1, count = 1) {
  const file = jobId !== undefined;
  const length = data.length + (file ? 4 : 0);
  if (length > 896 || count > 65535) throw new Error('Bluetooth message too large');
  const bytes = new Uint8Array(length + 22);
  const fields = new DataView(bytes.buffer);
  bytes.set([0x7e, 100, 0, file ? 2 : 1, 6, file ? 2 : 3]);
  fields.setUint32(10, index, true);
  fields.setUint16(14, count, true);
  fields.setUint16(16, index, true);
  fields.setUint16(18, length | (file ? 0x2000 : 0), true);
  if (file) fields.setUint32(20, jobId, true);
  bytes.set(data, file ? 24 : 20);
  bytes[bytes.length - 2] = checksum(bytes);
  bytes[bytes.length - 1] = 0x7e;
  return bytes;
}

class WirelessPrinter extends PixCut {
  buffer = new Uint8Array();

  fail(error) {
    this.fault ??= error;
    this.waiting?.reject(this.fault);
  }

  receive(bytes) {
    if (this.fault) return;
    const data = new Uint8Array(this.buffer.length + bytes.length);
    data.set(this.buffer);
    data.set(bytes, this.buffer.length);
    let pos = 0;
    while (data.length - pos >= 22) {
      const length = 22 + data[pos + 18] + (data[pos + 19] & 3) * 256;
      if (data.length - pos < length) break;
      const packet = data.subarray(pos, pos + length);
      pos += length;
      if (packet[0] !== 0x7e || packet.at(-1) !== 0x7e || checksum(packet) !== packet.at(-2)) {
        return this.fail(new Error('Corrupt Bluetooth reply. Check the printer before retrying.'));
      }
      if (packet[5] !== 3) continue;
      let reply;
      try { reply = JSON.parse(dec.decode(packet.subarray(20, -2)).replace(/^cmd json\n/, '')); }
      catch { return this.fail(new Error('Unreadable Bluetooth reply')); }
      if (reply?.method === 'event.rpt_err') {
        const p = reply.params;
        const alerts = alertCodes(p?.['error-code'] ?? p?.['printer-state-alerts'] ?? p?.code);
        return this.fail(new Error('Printer error: ' + (describeAlerts(alerts) || 'check the printer')));
      }
      if (Number.isInteger(reply?.id) && reply.id === this.waiting?.id) this.waiting.resolve(reply);
    }
    this.buffer = data.slice(pos);
  }

  // Exactly one outstanding BLE write. Arm the waiter before the OS can deliver a notification.
  async transmit(bytes, id) {
    if (this.fault) throw this.fault;
    let timer;
    const response = new Promise((resolve, reject) => { this.waiting = { id, resolve, reject }; });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Bluetooth timed out. Check the printer before retrying.')), 10000);
    });
    try {
      const write = Promise.resolve().then(() => this.io.write(bytes));
      if (id == null && this.io.classic) this.waiting.resolve();
      const [reply] = await Promise.race([Promise.all([response, write]), timeout]);
      if (this.fault) throw this.fault;
      return reply;
    } finally {
      clearTimeout(timer);
      this.waiting = null;
    }
  }

  enqueue(operation) {
    const result = this.busy.then(operation);
    this.busy = result.catch(() => {});
    return result;
  }

  request(method, params) {
    return this.enqueue(async () => {
      const id = this.nextId++;
      const reply = await this.transmit(frame(enc.encode(JSON.stringify({ id, method, params }))), id);
      const rows = Array.isArray(reply.result) ? reply.result : [reply.result];
      if (reply.error || rows.some(r => Number(r?.['error-code'] ?? 0) !== 0)) throw new Error('Printer rejected ' + method);
      return reply;
    });
  }

  async identify() {
    // Keep each response small enough for a single BLE notification.
    const info = await this.getProps(['model', 'serial-number']);
    if (info.model !== 'DHP700') throw new Error('Select a Liene PixCut S1 or try USB.');
    return { ...info, ...await this.getProps(['sku', 'firmware-revision', 'media-size']) };
  }

  async printAndCut(jpeg, plt, { onStatus = () => {}, signal } = {}) {
    signal?.throwIfAborted();
    if (jpeg.length > MAX_JPEG_BYTES) throw new Error('Print image exceeds 1 MiB');
    const payload = new Uint8Array(plt.length + jpeg.length);
    payload.set(plt);
    payload.set(jpeg, plt.length);
    const chunk = this.io.classic ? 892 : 156;
    const count = Math.ceil(payload.length / chunk);
    if (!jpeg.length || !plt.length || count > 65535) throw new Error('Invalid Bluetooth print size');
    const status = await this.status();
    if (![20, 30].includes(status.state) || status.alerts.length) throw new Error('Printer not ready: ' + (describeAlerts(status.alerts) || status.label));
    onStatus({ phase: 'declare', text: 'Declaring Bluetooth job' });
    signal?.throwIfAborted();
    const { result } = await this.request('combo-job', [
      { method: 'print-job', params: { channel: 2, copies: 1, 'file-size': jpeg.length, 'media-size': MEDIA_4X7, 'media-type': 2030, 'job-type': 600 } },
      { method: 'cut-job', params: { 'file-size': plt.length, 'job-type': 600 } },
    ]);
    const jobId = [result].flat().find(r => r?.['job-id'])?.['job-id'];
    if (!Number.isInteger(jobId) || jobId < 1 || jobId > 0xffffffff) throw new Error('Printer returned no valid job id');
    let uploaded = false;
    try {
      await this.enqueue(async () => {
        for (let i = 0; i < count; i++) {
          signal?.throwIfAborted();
          const data = payload.subarray(i * chunk, (i + 1) * chunk);
          await this.transmit(frame(data, jobId, i + 1, count));
          onStatus({ phase: 'upload', jobId, progress: (i + 1) / count, text: 'Sending sheet over Bluetooth' });
        }
      });
      uploaded = true;
      return await this.monitor(jobId, onStatus, signal);
    } catch (e) {
      if (!uploaded || signal?.aborted) await this.cancel(jobId).catch(() => {});
      throw e;
    }
  }

  async monitor(jobId, onStatus, signal) {
    // Full job info can truncate on BLE. Require an active cycle followed by an actual idle reply.
    let active = false, cut = false, missed = 0;
    const deadline = Date.now() + 360000;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      await new Promise(resolve => setTimeout(resolve, 2000));
      signal?.throwIfAborted();
      let state;
      try { state = await this.status(); missed = 0; }
      catch (e) { if (this.fault || ++missed >= 3) throw e; continue; }
      signal?.throwIfAborted();
      const alert = describeAlerts(state.alerts);
      onStatus({ phase: 'run', jobId, text: alert || state.subLabel, alerts: state.alerts });
      if (state.state === 60 && (!state.alerts.length || state.alerts.some(c => !(c in ALERTS)))) throw new Error(alert || 'Printer fault');
      if ([3006, 7000, 8000].includes(state.sub)) throw new Error('Printer stopped the job');
      if (state.state === 40 && (state.sub === 3001 || state.sub === 3005 || state.sub >= 3014 && state.sub <= 3031)) active = true;
      if (state.sub >= 3028 && state.sub <= 3031) cut = true;
      if (active && state.state === 20 && !state.alerts.length) return { jobId, cut };
    }
    throw new Error('Bluetooth job status unknown. Check your sheet before retrying.');
  }
}

async function setupBle(device, px) {
  const gatt = await device.gatt.connect();
  const service = await gatt.getPrimaryService(0xff00);
  const writer = await service.getCharacteristic(0xff02);
  const status = await service.getCharacteristic(0xff03);
  const data = await service.getCharacteristic(0xff01);
  const ack = () => {
    if (status.value.byteLength === 2 && status.value.getUint16(0) === 0x0101 && px.waiting?.id == null) px.waiting?.resolve();
  };
  const receive = () => px.receive(new Uint8Array(data.value.buffer, data.value.byteOffset, data.value.byteLength));
  await status.startNotifications();
  await data.startNotifications();
  status.addEventListener('characteristicvaluechanged', ack);
  data.addEventListener('characteristicvaluechanged', receive);
  px.io.write = bytes => writer.writeValueWithoutResponse(bytes);
  return () => {
    status.removeEventListener('characteristicvaluechanged', ack);
    data.removeEventListener('characteristicvaluechanged', receive);
  };
}

async function setupClassic(port, px) {
  if (port.getInfo().bluetoothServiceClassId !== SPP) throw new Error('Choose the paired PixCut S1 Bluetooth port.');
  await port.open({ baudRate: 115200 });
  if (!port.readable || !port.writable) {
    await port.close().catch(() => {});
    throw new Error('Bluetooth serial port is unavailable.');
  }
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  px.io.write = bytes => writer.write(bytes);
  const read = async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error('Bluetooth disconnected');
      px.receive(value);
    }
  };
  read().catch(e => px.fail(e));
  return async () => {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    writer.releaseLock();
    await port.close().catch(() => {});
  };
}

export async function openPrinter(device) {
  const classic = !device.gatt;
  const px = new WirelessPrinter({ classic });
  const event = classic ? 'disconnect' : 'gattserverdisconnected';
  let cleanup, closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    device.removeEventListener(event, close);
    px.fail(new Error('Bluetooth connection closed'));
    await cleanup?.();
    if (device.gatt?.connected) device.gatt.disconnect();
  };
  try {
    cleanup = await (classic ? setupClassic(device, px) : setupBle(device, px));
    device.addEventListener(event, close);
    const info = await px.identify();
    if (classic) pairedPort = device;
    return { px, printer: px, device, info, close };
  } catch (e) {
    await close().catch(() => {});
    throw e;
  }
}
