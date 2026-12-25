'use client';

/** Move the map until the cross sits on the sampling point. Works with a mouse, touch or the arrow keys. */
import { useEffect, useRef, useState } from 'react';
import '@arcgis/core/assets/esri/themes/light/main.css';

const IMAGERY = 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer';
const PLACES = 'https://services.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer';
type Place = { latitude: number; longitude: number };

export function PositionMap({ start, onChoose, onClose }: { start: Place; onChoose: (place: Place) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const zoom = useRef<(step: number) => void>(() => undefined);
  const [first] = useState(start);
  const [place, setPlace] = useState<Place | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    let cancelled = false;
    let destroy = () => {};
    (async () => {
      const [{ default: ArcgisMap }, { default: MapView }, { default: Basemap }, { default: TileLayer }, { default: Graphic }, { default: Point }] = await Promise.all([
        import('@arcgis/core/Map.js'),
        import('@arcgis/core/views/MapView.js'),
        import('@arcgis/core/Basemap.js'),
        import('@arcgis/core/layers/TileLayer.js'),
        import('@arcgis/core/Graphic.js'),
        import('@arcgis/core/geometry/Point.js'),
      ]);
      if (cancelled || !host.current) return;
      const center = new Point(first);
      const view = new MapView({
        container: host.current,
        map: new ArcgisMap({ basemap: new Basemap({ baseLayers: [new TileLayer({ url: IMAGERY })], referenceLayers: [new TileLayer({ url: PLACES, opacity: 0.85 })] }) }),
        center,
        zoom: 17,
        constraints: { maxZoom: 20, minZoom: 7, rotationEnabled: false },
        popupEnabled: false,
        ui: { components: [] },
      });
      destroy = () => view.destroy();
      view.graphics.add(new Graphic({ geometry: center, symbol: { type: 'simple-marker', style: 'diamond', size: 16, color: [0, 0, 0, 0], outline: { color: [255, 255, 255, 1], width: 2 } } }));
      view.on('click', (event) => { void view.goTo(event.mapPoint).catch(() => undefined); });
      zoom.current = (step) => { void view.goTo({ zoom: view.zoom + step }).catch(() => undefined); };
      const read = () => {
        const { latitude, longitude } = view.center;
        if (latitude != null && longitude != null) setPlace({ latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) });
      };
      await view.when();
      if (cancelled) return;
      read();
      view.watch('center', read);
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; destroy(); };
  }, [first]);

  return (
    <dialog ref={dialog} className="cw-position-map" aria-labelledby="position-map-title" onClose={onClose}>
      <h2 id="position-map-title">Place the sampling point</h2>
      <p>Move the map until the cross is on the spot. The diamond is where the map opened.</p>
      {failed ? (
        <p role="alert">The map couldn’t load. Check your connection, or type the coordinates instead.</p>
      ) : (
        <div className="cw-position-frame">
          <div ref={host} role="region" aria-label="Map. Use the arrow keys to move it." />
          <span className="cw-position-cross" aria-hidden="true" />
          <div className="cw-position-zoom" role="group" aria-label="Zoom">
            <button type="button" aria-label="Zoom in" onClick={() => zoom.current(1)}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => zoom.current(-1)}>−</button>
          </div>
        </div>
      )}
      <div className="cw-position-foot">
        <output>{place ? `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}` : failed ? '' : 'Loading the map'}</output>
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!place} onClick={() => { if (place) { onChoose(place); dialog.current?.close(); } }}>Use this point</button>
      </div>
    </dialog>
  );
}
