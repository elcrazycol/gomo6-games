import { RocketIcon } from "./Rocket";

/** Static hero composition: real 3D rocket asset, orbit rings, no animation. */
export function CrashHero() {
  return (
    <div className="crash-hero-art" aria-hidden="true">
      <span className="hero-orbit is-one" />
      <span className="hero-orbit is-two" />
      <span className="hero-orbit is-three" />
      <span className="hero-star is-a" />
      <span className="hero-star is-b" />
      <span className="hero-star is-c" />
      <span className="hero-star is-d" />
      <span className="hero-star is-e" />
      <span className="hero-star is-f" />
      <div className="hero-rocket-stage">
        <span className="hero-rocket-glow" />
        <RocketIcon className="hero-rocket-static" />
      </div>
      <div className="hero-float-card">
        <span>множитель</span>
        <strong>×2.47</strong>
      </div>
    </div>
  );
}
