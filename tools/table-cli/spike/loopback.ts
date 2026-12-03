// Spike: can Bun run a WebRTC data channel through node-datachannel's browser-style polyfill?
import { RTCPeerConnection } from 'node-datachannel/polyfill';

async function gather(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 3000);
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
    };
  });
}

const ice = [{ urls: 'stun:stun.l.google.com:19302' }];
const host = new RTCPeerConnection({ iceServers: ice });
const player = new RTCPeerConnection({ iceServers: ice });

const got = new Promise<string>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('no message within 10 s')), 10000);
  player.ondatachannel = (ev) => {
    ev.channel.onmessage = (m) => { clearTimeout(t); resolve(String(m.data)); };
  };
});

const dc = host.createDataChannel('dnd-forge');
dc.onopen = () => dc.send('hello from host');

const offer = await host.createOffer();
await host.setLocalDescription(offer);
await gather(host);
await player.setRemoteDescription(host.localDescription!);
const answer = await player.createAnswer();
await player.setLocalDescription(answer);
await gather(player);
await host.setRemoteDescription(player.localDescription!);

try {
  const msg = await got;
  console.log('OK: player received:', msg);
  console.log('CompressionStream in Bun:', typeof CompressionStream);
} catch (e) {
  console.log('FAIL:', (e as Error).message);
}
host.close();
player.close();
process.exit(0);
