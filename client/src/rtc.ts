/** Peer-to-peer WebRTC voice chat relayed over Colyseus room signaling. */
import type { Room } from 'colyseus.js';

const ICE: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

type Peer = {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  makingOffer: boolean;
  ignoreOffer: boolean;
  polite: boolean;
};

export class VoiceChat {
  private peers = new Map<string, Peer>();
  private stream: MediaStream | null = null;
  private micOn = false;
  private offMsg: (() => void) | null = null;

  constructor(private room: Room, private onError: (msg: string) => void) {
    this.offMsg = room.onMessage('rtc', (m: { from: string; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) => {
      void this.onSignal(m);
    });
  }

  get active() {
    return this.micOn;
  }

  async setMic(on: boolean): Promise<boolean> {
    if (!on) {
      this.micOn = false;
      this.stopStream();
      for (const p of this.peers.values()) {
        for (const sender of p.pc.getSenders()) {
          if (sender.track?.kind === 'audio') p.pc.removeTrack(sender);
        }
      }
      this.room.send('mic', false);
      return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.onError('Microphone requires HTTPS or localhost.');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.micOn = true;
      const track = this.stream.getAudioTracks()[0];
      for (const p of this.peers.values()) {
        p.pc.addTrack(track, this.stream);
      }
      this.room.send('mic', true);
      return true;
    } catch {
      this.micOn = false;
      this.stopStream();
      this.onError('Microphone permission denied or unavailable.');
      return false;
    }
  }

  syncPeers(humanIds: string[]) {
    const myId = this.room.sessionId;
    const want = new Set(humanIds.filter(id => id !== myId));

    for (const id of [...this.peers.keys()]) {
      if (!want.has(id)) this.dropPeer(id);
    }
    for (const id of want) {
      if (!this.peers.has(id)) this.addPeer(id);
    }
  }

  private addPeer(id: string): Peer {
    const pc = new RTCPeerConnection(ICE);
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', '');
    document.body.appendChild(audio);

    const peer: Peer = {
      pc,
      audio,
      makingOffer: false,
      ignoreOffer: false,
      polite: this.room.sessionId < id,
    };
    this.peers.set(id, peer);

    if (this.stream && this.micOn) {
      for (const track of this.stream.getAudioTracks()) {
        pc.addTrack(track, this.stream);
      }
    }

    pc.onicecandidate = e => {
      if (e.candidate) this.room.send('rtc', { to: id, ice: e.candidate.toJSON() });
    };

    pc.ontrack = e => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void audio.play().catch(() => { /* autoplay unlocked on next tap */ });
    };

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.room.send('rtc', { to: id, sdp: pc.localDescription.toJSON() });
      } catch { /* ignore */ } finally {
        peer.makingOffer = false;
      }
    };

    // If we have no local track yet, open a recvonly transceiver so we can hear peers whose mic is on.
    if (!this.micOn && !peer.polite) {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }
    return peer;
  }

  private async onSignal(m: { from: string; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) {
    if (!m?.from || m.from === this.room.sessionId) return;
    const peer = this.peers.get(m.from) ?? this.addPeer(m.from);
    const { pc } = peer;

    try {
      if (m.sdp) {
        const offerCollision = m.sdp.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        peer.ignoreOffer = !peer.polite && offerCollision;
        if (peer.ignoreOffer) return;

        await pc.setRemoteDescription(m.sdp);
        if (m.sdp.type === 'offer') {
          await pc.setLocalDescription();
          if (pc.localDescription) this.room.send('rtc', { to: m.from, sdp: pc.localDescription.toJSON() });
        }
      } else if (m.ice) {
        try {
          await pc.addIceCandidate(m.ice);
        } catch {
          if (!peer.ignoreOffer) { /* ignore stale ICE */ }
        }
      }
    } catch { /* ignore transient negotiation error */ }
  }

  private dropPeer(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    p.audio.remove();
    this.peers.delete(id);
  }

  private stopStream() {
    if (!this.stream) return;
    this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
  }

  dispose() {
    this.offMsg?.();
    this.offMsg = null;
    this.stopStream();
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
  }
}
