// SPDX-License-Identifier: AGPL-3.0-or-later
// The traces travel on two isometric axes underneath the rendered vault.
function traces() {
  let out =
    '<defs><pattern id="dot" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="#ffdbc8" fill-opacity=".23"/></pattern><linearGradient id="fade"><stop stop-color="white" stop-opacity="0"/><stop offset=".36" stop-color="white"/></linearGradient><mask id="leftfade"><rect x="-350" y="-300" width="720" height="610" fill="url(#fade)"/></mask></defs><g mask="url(#leftfade)"><rect x="-300" y="-225" width="600" height="450" fill="url(#dot)" opacity=".55"/>';
  for (const d of [-1, 1])
    for (const t of [-1, 1]) {
      for (let j = -5; j < 6; j++) {
        const start = 35 + j * 6,
          x = 124 + (j % 3) * 12 + j * 2;
        const sy = t * (j * 12 + start * 0.51),
          mid = t * (j * 12 + x * 0.51),
          end = mid + t * (86 + j * 5) * 0.51;
        const path =
          "M" +
          start * d +
          " " +
          sy +
          " L" +
          x * d +
          " " +
          mid +
          " h" +
          d * (j > 0 ? 38 : 50) +
          " l" +
          (86 + j * 5) * d +
          " " +
          (end - mid);
        const hot = j === 2 || j === -4;
        out +=
          '<path d="' +
          path +
          '" fill="none" stroke="' +
          (hot ? "#eb6a36" : "#db9678") +
          '" stroke-width=".9" opacity="' +
          (hot ? 0.53 : 0.23) +
          '"/>';
        if ((j + d) % 3 === 0 || j === 2)
          out +=
            '<circle cx="' +
            x * d +
            '" cy="' +
            mid +
            '" r="' +
            (hot ? 2.45 : 1.7) +
            '" fill="' +
            (hot ? "#ff8854" : "#d69a7c") +
            '" opacity="' +
            (hot ? 0.99 : 0.65) +
            '"/>';
        if (hot)
          out +=
            '<path d="' +
            path +
            '" stroke-linecap="round" fill="none" stroke="#ff7d3b" stroke-width="1.65" stroke-dasharray="24 436" stroke-dashoffset="' +
            (j * 14 + t * d * 53) +
            '" style="animation:signal ' +
            (5 + d + j / 4) +
            's linear infinite"/>';
      }
    }
  document.getElementById("wires").innerHTML = out + "</g>";
}

traces();
