const ASSET = '/_dc_design/public';

export function LocationDiagram({
  address,
  mapsLabel,
  mapsHref,
}: {
  address: string;
  mapsLabel: string;
  mapsHref: string;
}) {
  return (
    <div className="home-loc-map">
      <div className="home-loc-map-canvas">
        <img
          src={`${ASSET}/complex/amadeus11-map.png`}
          alt={address}
          className="home-loc-map-img"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </div>
      <div className="home-loc-map-footer">
        <span className="home-loc-map-address">{address}</span>
        <a className="home-loc-maps-link" href={mapsHref} target="_blank" rel="noopener noreferrer">
          {mapsLabel}
          <svg viewBox="0 0 24 24" className="home-loc-maps-arrow" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M7 17 17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
    </div>
  );
}
