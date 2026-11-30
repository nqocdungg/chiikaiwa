import { useState } from 'react';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import './island-waterfront.css';

/** @param {{page: number|null, scope: string, artwork: {boatId: string, dockId: string, anglerId: string, catchId: string}}} props */
export function IslandWaterfront({ page, scope, artwork }) {
  const [turn, setTurn] = useState({ page, scope, number: 0 });
  if (turn.page !== page || turn.scope !== scope) {
    setTurn({
      page,
      scope,
      number:
        turn.scope !== scope || turn.page === null || page === null
          ? 0
          : turn.number + 1,
    });
  }
  const reacting = turn.number > 0;

  return (
    <div className="ck-waterfront" aria-hidden="true">
      <span className="ck-waterfront__wave ck-waterfront__wave--left" />
      <span className="ck-waterfront__wave ck-waterfront__wave--middle" />
      <span className="ck-waterfront__wave ck-waterfront__wave--right" />
      <div className="ck-waterfront__boat">
        <div className="ck-waterfront__float">
          <div
            key={turn.number}
            className="ck-waterfront__stroke"
            data-rowing={reacting || undefined}
          >
            {reacting && <span className="ck-waterfront__wake" />}
            <span className="ck-waterfront__oar ck-waterfront__oar--left" />
            <span className="ck-waterfront__oar ck-waterfront__oar--right" />
            <AssetImage assetId={artwork.boatId} width="360" height="285" />
          </div>
        </div>
      </div>
      <div className="ck-waterfront__pier">
        <AssetImage
          className="ck-waterfront__dock"
          assetId={artwork.dockId}
          alt=""
          width="340"
          height="243"
        />
        <div
          key={turn.number}
          className="ck-waterfront__fishing"
          data-reeling={reacting || undefined}
        >
          <AssetImage
            className="ck-waterfront__angler"
            assetId={artwork.anglerId}
            alt=""
          />
          <div className="ck-waterfront__rod">
            <span className="ck-waterfront__line">
              {!reacting ? null : (
                <AssetImage
                  className="ck-waterfront__catch"
                  data-testid="island-catch"
                  assetId={artwork.catchId}
                  alt=""
                  width="100"
                  height="56"
                />
              )}
            </span>
          </div>
          <span className="ck-waterfront__ripples" />
        </div>
      </div>
    </div>
  );
}
