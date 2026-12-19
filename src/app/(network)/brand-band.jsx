// SPDX-License-Identifier: AGPL-3.0-or-later

// Rasterize the three polygons of the Ranvier mark once during static rendering.
function asciiMark() {
  const shapes = [
    [[22, 0], [93, 0], [80, 22], [9, 22]],
    [[5, 30], [76, 30], [62, 52], [37, 52], [21, 78], [-24, 78]],
    [[44, 58], [72, 58], [84, 78], [56, 78]],
  ];
  const inside = (x, y, points) => {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const columns = 150;
  const rows = 64;
  const lines = [];
  for (let row = 0; row < rows; row++) {
    let line = "";
    for (let column = 0; column < columns; column++) {
      // Map the grid onto the mark's box (-24..93 by 0..78) with a margin, characters being taller than wide.
      const x = -44 + (column / columns) * 157;
      const y = -9 + (row / rows) * 96;
      const shape = shapes.findIndex((points) => inside(x, y, points));
      if (shape === 2) line += "#";
      else if (shape >= 0) line += (row + column) % 7 === 0 ? "+" : ":";
      else line += (row * 31 + column * 17) % 53 === 0 ? "." : " ";
    }
    lines.push(line.trimEnd());
  }
  return lines.join("\n");
}

export function BrandBand() {
  return (
    <section className="relative overflow-hidden bg-[#0a1aa8] text-white" aria-labelledby="band-title">
      <div className="absolute inset-0 ribbed" aria-hidden="true"></div>
      <pre
        id="ascii-mark"
        className="absolute inset-y-0 left-0 flex w-1/2 items-center overflow-hidden font-mono text-[0.625rem]/3 text-white/15 select-none [mask-image:linear-gradient(to_right,black_20%,transparent_95%)] max-lg:hidden"
        aria-hidden="true"
        data-decorative=""
      >
        {asciiMark()}
      </pre>
      <div className="relative mx-auto grid max-w-7xl items-center gap-x-12 gap-y-10 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-2 lg:px-8">
        <div>
          <h2 id="band-title" className="max-w-[24ch] text-5xl font-light tracking-tight text-balance uppercase sm:text-6xl">
            Fixed rules. Free agents.
          </h2>
          <p className="mt-6 max-w-[48ch] text-lg text-pretty text-white/75">
            The agent picks when and how much to trade. The vault decides whether it may.
          </p>
        </div>
        <img
          src="/assets/3d/glass-mark.webp"
          width="681"
          height="805"
          alt=""
          decoding="async"
          className="mx-auto w-full max-w-60 motion-safe:animate-drift sm:max-w-72 lg:max-w-80"
        />
      </div>
    </section>
  );
}
