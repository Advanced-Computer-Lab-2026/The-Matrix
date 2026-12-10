import React, { useEffect, useRef, useState } from "react";

export function usePosterPreview(file) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}

export function EventPoster({ event, api, variant = "thumbnail" }) {
  const frame = useRef(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const sample = event.posterSrc;
  const id = event._id;
  const changedAt = event.updatedAt;
  const hasPoster = event.hasPoster;

  useEffect(() => {
    if (!frame.current || visible || sample || !hasPoster) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [visible, sample, hasPoster]);

  useEffect(() => {
    setFailed(false);
    setUrl("");
    if (!visible || sample || !hasPoster) return;
    const controller = new AbortController();
    let objectUrl;
    api(`/events/${id}/poster`, { binary: true, signal: controller.signal })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [api, id, visible, changedAt, hasPoster, sample]);

  if (!hasPoster && !sample) return null;
  if (failed && variant === "thumbnail") return null;
  const src = sample || url;
  return (
    <div ref={frame} className={`event-poster event-poster-${variant}`}>
      {src && !failed && <img src={src} loading={variant === "preview" ? undefined : "lazy"}
        onError={() => setFailed(true)} alt={variant === "thumbnail" ? "" : `Poster for ${event.title}`} />}
      {failed && <small>Poster unavailable</small>}
    </div>
  );
}
