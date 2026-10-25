import { BoundElement } from "../../bridge/UIBindings";
export function WorldIndicators() {
  return (
    <>
      <BoundElement as="div" id="underground-status" hidden />
      <BoundElement as="div" id="weather-cell-debug" hidden>
        <BoundElement as="span" id="weather-cell-label" />
        <canvas width={180} height={180} aria-label="Nearby weather cells" />
      </BoundElement>
      <BoundElement as="div" id="water-status" role="status" hidden />
      <BoundElement as="div" id="water-veil" aria-hidden="true" />
      <BoundElement as="div" id="water-crossing" aria-hidden="true" />
      <BoundElement as="div" id="fishing-status" role="status" hidden />
      <BoundElement as="div" id="animal-target" hidden>
        <div>
          <BoundElement as="strong" id="animal-name" />
          <BoundElement as="span" id="animal-health-text" />
        </div>
        <div className="animal-health">
          <BoundElement as="i" id="animal-health-fill" />
        </div>
        <BoundElement as="small" id="animal-action" />
      </BoundElement>
      <BoundElement as="div" id="combat-feedback">
        <BoundElement as="div" id="damage-direction" hidden>
          ▲
        </BoundElement>
        <BoundElement as="div" id="combat-action" hidden>
          <BoundElement as="span" id="combat-action-text" />
          <BoundElement as="progress" id="combat-progress" max={1} />
        </BoundElement>
        <BoundElement as="div" id="combat-notice" role="status" />
        {Array.from({ length: 12 }, (_, i) => (
          <BoundElement
            key={i}
            as="span"
            id={`combat-number-${i}`}
            className="combat-number"
            hidden
          />
        ))}
      </BoundElement>
    </>
  );
}
