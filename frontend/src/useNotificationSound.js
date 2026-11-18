import { useEffect, useRef, useState } from "react";

const preferenceKey = "matrix-notification-sound";

export function useNotificationSound({ userId, ringVersion = 0 }) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(preferenceKey) === "on"; } catch { return false; }
  });
  const audio = useRef(null);
  const lastEvent = useRef("");

  async function chime() {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (audio.current?.state === "closed") audio.current = null;
      const context = audio.current ||= new Audio();
      await context.resume();
      if (context.state !== "running") return;
      // Two short, quiet tones. No audio files, network requests, or looping.
      [660, 880].forEach((frequency, index) => {
        const start = context.currentTime + index * .1;
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.type = "sine";
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(.055, start + .015);
        volume.gain.exponentialRampToValueAtTime(.001, start + .22);
        tone.connect(volume);
        volume.connect(context.destination);
        tone.onended = () => { tone.disconnect(); volume.disconnect(); };
        tone.start(start);
        tone.stop(start + .24);
      });
    } catch { /* Browser audio restrictions must never interrupt the inbox. */ }
  }

  useEffect(() => {
    const event = `${userId || ""}:${ringVersion}`;
    if (lastEvent.current === event) return;
    lastEvent.current = event;
    if (enabled && userId && ringVersion > 0) void chime();
  }, [userId, ringVersion, enabled]);

  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    try { localStorage.setItem(preferenceKey, next ? "on" : "off"); } catch { /* Optional preference. */ }
    if (next) void chime(); // A preview also unlocks audio through this user gesture.
  }

  return { enabled, toggle };
}
